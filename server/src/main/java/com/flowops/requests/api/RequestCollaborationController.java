package com.flowops.requests.api;

import com.flowops.identity.domain.RoleCode;
import com.flowops.operations.application.CommandReceipts;
import com.flowops.organization.application.ContextualAuthorizationPolicy;
import com.flowops.requests.application.RequestService;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.shared.infrastructure.SecurityUtils;
import com.flowops.workflowconfig.application.WorkflowPermissions;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/requests")
public class RequestCollaborationController {
    public record Comment(String id, String authorName, String body, Instant createdAt) {}
    public record Follower(String userId, String name) {}
    public record Collaboration(List<Comment> comments, List<Follower> followers, boolean canComment, boolean canManageFollowers) {}
    public record WriteComment(String body) {}
    public record FollowedRequest(String id, String title, String status) {}

    private final JdbcTemplate jdbc;
    private final RequestService requests;
    private final SpringDataRequestRepository repository;
    private final ContextualAuthorizationPolicy authorization;
    private final CommandReceipts receipts;
    private final WorkflowPermissions permissions;

    public RequestCollaborationController(JdbcTemplate jdbc, RequestService requests, SpringDataRequestRepository repository,
                                         ContextualAuthorizationPolicy authorization, CommandReceipts receipts,
                                         WorkflowPermissions permissions) {
        this.jdbc = jdbc;
        this.requests = requests;
        this.repository = repository;
        this.authorization = authorization;
        this.receipts = receipts;
        this.permissions = permissions;
    }

    @GetMapping("/following")
    @Transactional(readOnly = true)
    public List<FollowedRequest> following(@RequestParam(defaultValue = "0") int page) {
        long caller = SecurityUtils.getRequiredCurrentUserId();
        authorization.currentActor(caller);
        return jdbc.query("""
                SELECT r.id, r.title, r.status FROM requests r JOIN request_followers f ON f.request_id = r.id
                WHERE f.user_id = ? AND r.first_submitted_at IS NOT NULL ORDER BY r.id DESC LIMIT 30 OFFSET ?
                """, (rs, row) -> new FollowedRequest(rs.getString(1), rs.getString(2), rs.getString(3)),
                caller, (long) Math.max(0, page) * 30);
    }

    @GetMapping("/{id}/collaboration")
    @Transactional(readOnly = true)
    public Collaboration get(@PathVariable long id, @RequestParam(defaultValue = "0") int page) {
        long caller = SecurityUtils.getRequiredCurrentUserId();
        var actor = authorization.currentActor(caller);
        var request = requests.getReadableRequest(id, caller);
        boolean manage = canManage(request, actor);
        var comments = jdbc.query("""
                SELECT c.id, u.full_name, c.body, c.created_at FROM request_comments c
                JOIN users u ON u.id = c.author_id WHERE c.request_id = ?
                ORDER BY c.id DESC LIMIT 30 OFFSET ?
                """, (rs, row) -> new Comment(rs.getString(1), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant()),
                id, (long) Math.max(0, page) * 30);
        var followers = manage ? jdbc.query("""
                SELECT u.id, u.full_name FROM request_followers f JOIN users u ON u.id = f.user_id
                WHERE f.request_id = ? ORDER BY u.id
                """, (rs, row) -> new Follower(rs.getString(1), rs.getString(2)), id) : List.<Follower>of();
        return new Collaboration(comments, followers, canComment(request, actor), manage);
    }

    @PostMapping("/{id}/comments")
    @Transactional
    public Comment comment(@PathVariable long id, @RequestBody WriteComment command,
                           @RequestHeader("Idempotency-Key") UUID key) {
        long caller = SecurityUtils.getRequiredCurrentUserId();
        var actor = authorization.lockForCommand(caller);
        String body = command.body() == null ? "" : command.body().strip();
        if (body.isEmpty() || body.length() > 2000)
            throw new BusinessRuleException("INVALID_COMMENT", "Bình luận phải có từ 1 đến 2000 ký tự");
        var receipt = receipts.begin(caller, "COMMENT", key, id, body);
        repository.lockById(id).orElseThrow(() -> new EntityNotFoundException("Request", id));
        var request = requests.getReadableRequest(id, caller);
        if (!canComment(request, actor)) throw new ForbiddenActionException("ACCESS_DENIED", "Bạn chỉ có quyền đọc hồ sơ");
        if (receipt.replay()) return receipts.response(receipt, Comment.class);
        var rows = jdbc.query("""
                WITH inserted AS (
                    INSERT INTO request_comments(request_id, author_id, body) VALUES (?, ?, ?) RETURNING *
                )
                SELECT c.id, u.full_name, c.body, c.created_at FROM inserted c JOIN users u ON u.id = c.author_id
                """, (rs, row) -> new Comment(rs.getString(1), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant()),
                id, caller, body);
        var result = rows.getFirst();
        UUID event = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO audit_logs(event_key, actor_id, request_id, action, entity_type, entity_id)
                VALUES(?, ?, ?, 'REQUEST_COMMENTED', 'COMMENT', ?)
                """, event, caller, id, result.id());
        jdbc.update("""
                INSERT INTO notifications(event_key, user_id, notification_type, request_id, title)
                SELECT ?, u.id, 'REQUEST_COMMENT', ?, 'Hồ sơ có bình luận mới' FROM users u
                WHERE u.id <> ? AND u.is_active AND (u.id = ? OR EXISTS
                    (SELECT 1 FROM request_followers f WHERE f.user_id = u.id AND f.request_id = ?))
                """, event, id, caller, request.getRequester().getId(), id);
        receipts.complete(receipt, request, null, 200, result);
        return result;
    }

    @PutMapping("/{id}/followers/{userId}")
    @Transactional
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void follow(@PathVariable long id, @PathVariable long userId, @RequestParam boolean enabled) {
        long caller = SecurityUtils.getRequiredCurrentUserId();
        var actor = authorization.lockForCommand(caller);
        repository.lockById(id).orElseThrow(() -> new EntityNotFoundException("Request", id));
        var request = requests.getReadableRequest(id, caller);
        if (!canManage(request, actor)) throw new ForbiddenActionException("ACCESS_DENIED", "Bạn không có quyền quản lý người theo dõi");
        if (enabled && !Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM users WHERE id = ? AND is_active)", Boolean.class, userId)))
            throw new EntityNotFoundException("User", userId);
        int changed = enabled
                ? jdbc.update("INSERT INTO request_followers(request_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING", id, userId)
                : jdbc.update("DELETE FROM request_followers WHERE request_id = ? AND user_id = ?", id, userId);
        if (changed == 0) return;
        jdbc.update("""
                INSERT INTO audit_logs(event_key, actor_id, request_id, action, entity_type, entity_id, details)
                VALUES (?, ?, ?, ?, 'REQUEST', ?, jsonb_build_object('userId', ?::text))
                """, UUID.randomUUID(), caller, id, enabled ? "FOLLOWER_ADDED" : "FOLLOWER_REMOVED", Long.toString(id), Long.toString(userId));
    }

    private boolean canManage(RequestJpaEntity request, ContextualAuthorizationPolicy.Actor actor) {
        return request.getFirstSubmittedAt() != null && (Objects.equals(request.getRequester().getId(), actor.id())
                || actor.has(RoleCode.ROLE_ADMIN)
                || permissions.managesStage(actor.id(), request.getWorkflowVersion().getWorkflowDefinition().getId(), ""));
    }

    private boolean canComment(RequestJpaEntity request, ContextualAuthorizationPolicy.Actor actor) {
        return canManage(request, actor) || (request.getFirstSubmittedAt() != null && actor.has(RoleCode.ROLE_APPROVER)
                && Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM tasks WHERE request_id = ? AND status = 'PENDING' AND assignee_id = ?
                    AND assignment_state = 'ASSIGNED' AND (candidate_group_id IS NULL OR EXISTS(
                        SELECT 1 FROM approval_groups g JOIN approval_group_members m ON m.group_id = g.id
                        WHERE g.id = tasks.candidate_group_id AND g.is_active AND m.user_id = ?)))
                """, Boolean.class, request.getId(), actor.id(), actor.id())));
    }
}
