package com.flowops.approvals.application;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.identity.domain.RoleCode;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.organization.application.ContextualAuthorizationPolicy;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.workflowruntime.application.AssignmentResolver;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

@Service
public class ApprovalDelegations {
    public record Command(@jakarta.validation.constraints.NotNull Long stepId,
                          @jakarta.validation.constraints.NotNull Long primaryUserId,
                          @jakarta.validation.constraints.NotNull Long substituteUserId,
                          @jakarta.validation.constraints.NotNull Instant startsAt,
                          @jakarta.validation.constraints.NotNull Instant endsAt) {}
    public record Delegation(String id, String stepId, String stepName, String primaryUserId, String primaryName,
                             String substituteUserId, String substituteName, Instant startsAt, Instant endsAt, boolean revoked) {}
    private record Binding(long id, long primary, long substitute) {}
    public record Option(String id, String name) {}
    public record Options(List<Option> steps, List<Option> approvers) {}

    private final JdbcTemplate jdbc;
    private final OrganizationPolicyLock policy;
    private final ContextualAuthorizationPolicy authorization;
    private final AssignmentResolver assignments;
    private final SpringDataUserRepository users;
    private final SpringDataTaskRepository tasks;
    private final SpringDataRequestRepository requests;
    private final TransactionTemplate tx;

    public ApprovalDelegations(JdbcTemplate jdbc, OrganizationPolicyLock policy, ContextualAuthorizationPolicy authorization,
                               AssignmentResolver assignments, SpringDataUserRepository users, SpringDataTaskRepository tasks,
                               SpringDataRequestRepository requests, PlatformTransactionManager transactions) {
        this.jdbc = jdbc;
        this.policy = policy;
        this.authorization = authorization;
        this.assignments = assignments;
        this.users = users;
        this.tasks = tasks;
        this.requests = requests;
        this.tx = new TransactionTemplate(transactions);
    }

    @Transactional(readOnly = true)
    public List<Delegation> list(long actor) {
        requireAdmin(actor);
        return jdbc.query("""
                SELECT d.id, s.id, s.step_name, d.primary_user_id, p.full_name,
                       d.substitute_user_id, u.full_name, d.starts_at, d.ends_at, d.revoked_at IS NOT NULL
                FROM approval_delegations d JOIN workflow_steps s ON s.id = d.workflow_step_id
                JOIN users p ON p.id = d.primary_user_id JOIN users u ON u.id = d.substitute_user_id
                ORDER BY d.id DESC
                """, (rs, row) -> new Delegation(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4),
                rs.getString(5), rs.getString(6), rs.getString(7), rs.getTimestamp(8).toInstant(),
                rs.getTimestamp(9).toInstant(), rs.getBoolean(10)));
    }

    @Transactional(readOnly = true)
    public Options options(long actor) {
        requireAdmin(actor);
        var steps = jdbc.query("""
                SELECT s.id, d.name || ' v' || v.version_no || ' · ' || s.step_name
                FROM workflow_steps s JOIN workflow_versions v ON v.id = s.workflow_version_id
                JOIN workflow_definitions d ON d.id = v.workflow_definition_id
                WHERE v.status <> 'DRAFT' AND (v.model_version = 1
                  OR v.graph -> 'nodes' -> s.step_key ->> 'kind' = 'APPROVAL')
                ORDER BY d.name, v.version_no DESC, s.display_order
                """, (rs, row) -> new Option(rs.getString(1), rs.getString(2)));
        return new Options(steps, users.findAllActiveApprovers().stream()
                .map(user -> new Option(user.getId().toString(), user.getFullName())).toList());
    }

    @Transactional
    public String schedule(Command command, long actor) {
        policy.lockAndRequireAdmin(actor);
        if (!command.startsAt().isBefore(command.endsAt()) || !command.endsAt().isAfter(Instant.now())
                || command.primaryUserId().equals(command.substituteUserId()))
            throw new BusinessRuleException("INVALID_DELEGATION", "Chọn hai người khác nhau và khoảng ủy quyền hợp lệ");
        boolean approvalStep = Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM workflow_steps s JOIN workflow_versions v ON v.id = s.workflow_version_id
                WHERE s.id = ? AND v.status <> 'DRAFT'
                  AND (v.model_version = 1 OR v.graph -> 'nodes' -> s.step_key ->> 'kind' = 'APPROVAL'))
                """, Boolean.class, command.stepId()));
        if (!approvalStep) throw new EntityNotFoundException("Bước duyệt", command.stepId());
        if (!approver(command.primaryUserId()) || !approver(command.substituteUserId()))
            throw new BusinessRuleException("ASSIGNEE_INELIGIBLE", "Cả hai người cần có vai trò phê duyệt đang hoạt động");
        if (Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM approval_delegations WHERE workflow_step_id = ? AND primary_user_id = ?
                  AND revoked_at IS NULL AND starts_at < ? AND ends_at > ?)
                """, Boolean.class, command.stepId(), command.primaryUserId(), Timestamp.from(command.endsAt()),
                Timestamp.from(command.startsAt()))))
            throw new ConcurrencyConflictException("DELEGATION_OVERLAP", "Khoảng ủy quyền bị trùng");
        var id = jdbc.queryForObject("""
                INSERT INTO approval_delegations(workflow_step_id, primary_user_id, substitute_user_id, starts_at, ends_at)
                VALUES (?, ?, ?, ?, ?) RETURNING id
                """, Long.class, command.stepId(), command.primaryUserId(), command.substituteUserId(),
                Timestamp.from(command.startsAt()), Timestamp.from(command.endsAt()));
        audit(actor, "APPROVAL_DELEGATION_CREATED", id);
        return id.toString();
    }

    @Transactional
    public void revoke(long id, long actor) {
        policy.lockAndRequireAdmin(actor);
        if (jdbc.update("UPDATE approval_delegations SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL", id) != 1)
            throw new EntityNotFoundException("Ủy quyền", id);
        audit(actor, "APPROVAL_DELEGATION_REVOKED", id);
    }

    public boolean apply(TaskJpaEntity task, Instant now) {
        if (task.getAssignee() == null) return false;
        var bindings = jdbc.query("""
                SELECT id, primary_user_id, substitute_user_id FROM approval_delegations
                WHERE workflow_step_id = ? AND primary_user_id = ?
                  AND revoked_at IS NULL AND starts_at <= ? AND ends_at > ?
                """, (rs, row) -> new Binding(rs.getLong(1), rs.getLong(2), rs.getLong(3)),
                task.getWorkflowStep().getId(), task.getAssignee().getId(), Timestamp.from(now), Timestamp.from(now));
        if (bindings.isEmpty()) return false;
        var binding = bindings.getFirst();
        var substitute = users.findById(binding.substitute()).orElse(null);
        if (!eligible(substitute, task)) return false;
        task.setAssignee(substitute);
        task.setDelegationId(binding.id());
        return true;
    }

    public void assigned(TaskJpaEntity task) {
        if (task.getDelegationId() != null) auditAssignment(task, "APPROVAL_DELEGATED");
    }

    public void requireCurrent(TaskJpaEntity task, Instant now) {
        if (task.getDelegationId() != null && !active(task, now))
            throw new ConcurrencyConflictException("DELEGATION_EXPIRED", "Ủy quyền đã hết hiệu lực");
        if (task.getDelegationId() == null && task.getAssignee() != null && jdbc.query("""
                SELECT substitute_user_id FROM approval_delegations
                WHERE workflow_step_id = ? AND primary_user_id = ? AND revoked_at IS NULL AND starts_at <= ? AND ends_at > ?
                """, (rs, row) -> rs.getLong(1), task.getWorkflowStep().getId(), task.getAssignee().getId(),
                Timestamp.from(now), Timestamp.from(now)).stream().anyMatch(id -> eligible(users.findById(id).orElse(null), task)))
            throw new ConcurrencyConflictException("DELEGATION_CHANGED", "Tác vụ đang được chuyển cho người duyệt thay thế");
    }

    @Scheduled(fixedDelayString = "${flowops.delegations.delay-ms:30000}")
    public void reconcile() {
        var pending = jdbc.queryForList("""
                SELECT t.id FROM tasks t WHERE t.status = 'PENDING' AND (
                    (t.delegation_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM approval_delegations d
                     WHERE d.id = t.delegation_id AND d.revoked_at IS NULL AND NOW() < d.ends_at))
                    OR (t.delegation_id IS NULL AND EXISTS (SELECT 1 FROM approval_delegations d
                      WHERE d.workflow_step_id = t.workflow_step_id AND d.primary_user_id = t.assignee_id
                        AND d.revoked_at IS NULL AND NOW() >= d.starts_at AND NOW() < d.ends_at)))
                ORDER BY t.updated_at, t.id LIMIT 100
                """, Long.class);
        pending.forEach(id -> tx.executeWithoutResult(status -> reconcileTask(id)));
    }

    private void reconcileTask(long id) {
        policy.lockShared();
        var request = tasks.findRequestId(id).flatMap(requests::lockById);
        if (request.isEmpty()) return;
        var task = tasks.lockById(id).orElse(null);
        if (task == null || task.getStatus() != TaskStatus.PENDING) return;
        Instant now = Instant.now();
        if (task.getDelegationId() == null) {
            if (apply(task, now)) {
                auditAssignment(task, "APPROVAL_DELEGATED");
                notifyAssignee(task);
            }
            return;
        }
        if (active(task, now)) return;
        Long primary = jdbc.queryForObject("SELECT primary_user_id FROM approval_delegations WHERE id = ?",
                Long.class, task.getDelegationId());
        var original = users.findById(primary).orElse(null);
        task.setDelegationId(null);
        task.setAssignee(eligible(original, task) ? original : null);
        task.setAssignmentState(task.getAssignee() != null ? AssignmentState.ASSIGNED
                : task.getCandidateGroup() != null && !assignments.eligibleGroupMembers(task.getCandidateGroup(), task.getRequest()).isEmpty()
                    ? AssignmentState.GROUP_OPEN : AssignmentState.NEEDS_ASSIGNMENT);
        auditAssignment(task, "APPROVAL_DELEGATION_ENDED");
        if (task.getAssignee() != null) notifyAssignee(task);
    }

    private boolean active(TaskJpaEntity task, Instant now) {
        return eligible(task.getAssignee(), task) && Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM approval_delegations WHERE id = ? AND substitute_user_id = ?
                  AND revoked_at IS NULL AND starts_at <= ? AND ends_at > ?)
                """, Boolean.class, task.getDelegationId(), task.getAssignee().getId(), Timestamp.from(now), Timestamp.from(now)));
    }

    private boolean eligible(UserJpaEntity candidate, TaskJpaEntity task) {
        return assignments.isEligible(candidate, task.getRequest()) && (task.getCandidateGroup() == null
                || assignments.eligibleGroupMembers(task.getCandidateGroup(), task.getRequest()).stream()
                    .anyMatch(member -> Objects.equals(member.getId(), candidate.getId())));
    }

    private boolean approver(long user) { return authorization.currentActor(user).has(RoleCode.ROLE_APPROVER); }

    private void requireAdmin(long actor) {
        if (!authorization.currentActor(actor).has(RoleCode.ROLE_ADMIN))
            throw new ForbiddenActionException("ACCESS_DENIED", "Admin access required");
    }

    private void audit(long actor, String action, long id) {
        jdbc.update("""
                INSERT INTO audit_logs(event_key, actor_id, action, entity_type, entity_id)
                VALUES (?, ?, ?, 'APPROVAL_DELEGATION', ?)
                """, UUID.randomUUID(), actor, action, Long.toString(id));
    }

    private void auditAssignment(TaskJpaEntity task, String action) {
        UUID event = UUID.randomUUID();
        var assignee = task.getAssignee() == null ? null : task.getAssignee().getId();
        jdbc.update("""
                INSERT INTO audit_logs(event_key, request_id, revision_id, action, entity_type, entity_id, details)
                VALUES (?, ?, ?, ?, 'TASK', ?, jsonb_build_object('assigneeId', ?::text, 'delegationId', ?::text))
                """, event, task.getRequest().getId(), task.getRevision().getId(), action, task.getId().toString(),
                assignee, task.getDelegationId());
    }

    private void notifyAssignee(TaskJpaEntity task) {
        jdbc.update("""
                INSERT INTO notifications(event_key, user_id, notification_type, request_id, task_id, title)
                VALUES (?, ?, 'TASK_REASSIGNED', ?, ?, 'Bạn được phân công phê duyệt')
                """, UUID.randomUUID(), task.getAssignee().getId(), task.getRequest().getId(), task.getId());
    }
}
