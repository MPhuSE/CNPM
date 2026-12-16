package com.flowops.workflowconfig.application;

import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.identity.domain.RoleCode;
import com.flowops.organization.application.ContextualAuthorizationPolicy;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowVersionRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;
import java.time.Instant;

@Service
public class WorkflowPermissions {
    public record Grant(String userId, String stepKey) {}
    public record Stage(String key, String name, int active, int overdue) {}
    public record StageAccess(String id, String name) {}
    public record BoardTask(String id, String requestId, String title, String assignee, String assignmentState,
                            Instant dueAt, boolean canOpenTask, boolean canReassign, long taskVersion, long requestVersion) {}

    private static final String MANAGES_STAGE = """
            (:admin OR EXISTS (SELECT 1 FROM workflow_permissions p
                WHERE p.workflow_id = d.id AND p.user_id = :actor AND p.step_key IN ('', s.step_key)))
            """;
    private static final String HANDLES_TASK = """
            ((:approver AND t.status = 'PENDING' AND r.requester_id <> :actor
                AND ((t.assignment_state = 'ASSIGNED' AND t.assignee_id = :actor)
                    OR t.assignment_state = 'GROUP_OPEN')
                AND (t.candidate_group_id IS NULL AND t.assignment_state = 'ASSIGNED' OR EXISTS (
                    SELECT 1 FROM approval_group_members m JOIN approval_groups g ON g.id = m.group_id
                    WHERE m.group_id = t.candidate_group_id AND m.user_id = :actor AND g.is_active)))
             OR (:approver AND t.status = 'PENDING' AND r.requester_id <> :actor
                AND EXISTS (SELECT 1 FROM workflow_work_items w
                  WHERE w.activation_id = t.activation_id AND w.assignee_id = :actor)
                AND (t.candidate_group_id IS NULL OR EXISTS (
                  SELECT 1 FROM approval_group_members m JOIN approval_groups g ON g.id = m.group_id
                  WHERE m.group_id = t.candidate_group_id AND m.user_id = :actor AND g.is_active))))
            """;
    private static final String BOARD_TASKS = """
            FROM workflow_definitions d JOIN workflow_versions v ON v.workflow_definition_id = d.id
            JOIN workflow_steps s ON s.workflow_version_id = v.id
            JOIN tasks t ON t.workflow_step_id = s.id AND t.status = 'PENDING'
            JOIN requests r ON r.id = t.request_id
            LEFT JOIN users assignee ON assignee.id = t.assignee_id
            """;

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final ContextualAuthorizationPolicy authorization;
    private final OrganizationPolicyLock policyLock;
    private final SpringDataWorkflowVersionRepository versions;

    public WorkflowPermissions(JdbcTemplate jdbc, ContextualAuthorizationPolicy authorization,
                               OrganizationPolicyLock policyLock, SpringDataWorkflowVersionRepository versions) {
        this.jdbc = jdbc;
        this.named = new NamedParameterJdbcTemplate(jdbc);
        this.authorization = authorization;
        this.policyLock = policyLock;
        this.versions = versions;
    }

    public boolean canRead(RequestJpaEntity request, ContextualAuthorizationPolicy.Actor actor) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM request_followers WHERE request_id = ? AND user_id = ?)
                    OR EXISTS(SELECT 1 FROM workflow_permissions WHERE workflow_id = ? AND user_id = ? AND step_key = '')
                    OR EXISTS(SELECT 1 FROM tasks t JOIN workflow_steps s ON s.id = t.workflow_step_id
                        JOIN workflow_permissions p ON p.workflow_id = ? AND p.step_key = s.step_key
                        WHERE t.request_id = ? AND t.status = 'PENDING' AND p.user_id = ?)
                """, Boolean.class, request.getId(), actor.id(), request.getWorkflowVersion().getWorkflowDefinition().getId(),
                actor.id(), request.getWorkflowVersion().getWorkflowDefinition().getId(), request.getId(), actor.id()));
    }

    public boolean managesStage(long actor, long workflow, String stepKey) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM workflow_permissions WHERE workflow_id = ? AND user_id = ?
                    AND step_key IN ('', ?))
                """, Boolean.class, workflow, actor, stepKey));
    }

    public void requireManager(long actorId, long workflowId, boolean write) {
        var actor = write ? authorization.lockForCommand(actorId) : authorization.currentActor(actorId);
        if (!actor.has(RoleCode.ROLE_ADMIN) && !managesStage(actorId, workflowId, ""))
            throw new EntityNotFoundException("Workflow", workflowId);
    }

    public void requireVersionManager(long actorId, long versionId, boolean write) {
        long workflow = versions.findDefinitionId(versionId)
                .orElseThrow(() -> new EntityNotFoundException("Workflow version", versionId));
        requireManager(actorId, workflow, write);
    }

    public List<String> managed(long actorId) {
        var actor = authorization.currentActor(actorId);
        if (actor.has(RoleCode.ROLE_ADMIN))
            return jdbc.queryForList("SELECT id::text FROM workflow_definitions ORDER BY id", String.class);
        return jdbc.queryForList("""
                SELECT workflow_id::text FROM workflow_permissions WHERE user_id = ? AND step_key = '' ORDER BY workflow_id
                """, String.class, actorId);
    }

    public List<Grant> grants(long workflowId, long actorId) {
        if (!authorization.currentActor(actorId).has(RoleCode.ROLE_ADMIN))
            throw new ForbiddenActionException("ACCESS_DENIED", "Admin access required");
        return jdbc.query("SELECT user_id, step_key FROM workflow_permissions WHERE workflow_id = ? ORDER BY user_id, step_key",
                (rs, row) -> new Grant(rs.getString(1), rs.getString(2)), workflowId);
    }

    public List<Stage> stages(long workflowId, long actorId) {
        var actor = authorization.currentActor(actorId);
        return named.query("""
                SELECT s.step_key, (array_agg(s.step_name ORDER BY v.version_no DESC))[1],
                    count(t.id), count(t.id) FILTER (WHERE t.due_at < NOW())
                FROM workflow_definitions d JOIN workflow_versions v ON v.workflow_definition_id = d.id
                JOIN workflow_steps s ON s.workflow_version_id = v.id
                LEFT JOIN tasks t ON t.workflow_step_id = s.id AND t.status = 'PENDING'
                LEFT JOIN requests r ON r.id = t.request_id
                WHERE d.id = :workflow AND v.status <> 'DRAFT' AND (%s OR %s)
                GROUP BY s.step_key ORDER BY min(s.display_order), s.step_key
                """.formatted(MANAGES_STAGE, HANDLES_TASK), scope(actor).addValue("workflow", workflowId),
                (rs, row) -> new Stage(rs.getString(1), rs.getString(2), rs.getInt(3), rs.getInt(4)));
    }

    public List<StageAccess> workflowBoards(long actorId) {
        var actor = authorization.currentActor(actorId);
        return named.query("""
                SELECT d.id, d.name FROM workflow_definitions d WHERE d.kind = 'WORKFLOW' AND
                (:admin OR EXISTS (SELECT 1 FROM workflow_permissions p WHERE p.workflow_id = d.id AND p.user_id = :actor)
                    OR d.id IN (SELECT d.id %s WHERE %s))
                ORDER BY d.name, d.id
                """.formatted(BOARD_TASKS, HANDLES_TASK), scope(actor),
                (rs, row) -> new StageAccess(rs.getString(1), rs.getString(2)));
    }

    public PageResponse<BoardTask> stageTasks(long workflowId, String step, long actorId, int page, int size) {
        var actor = authorization.currentActor(actorId);
        int safePage = Math.max(0, page);
        int safeSize = Math.clamp(size, 1, 100);
        var args = scope(actor).addValue("workflow", workflowId).addValue("step", step)
                .addValue("size", safeSize).addValue("offset", (long) safePage * safeSize);
        String from = BOARD_TASKS + " WHERE d.id = :workflow AND s.step_key = :step AND ("
                + MANAGES_STAGE + " OR " + HANDLES_TASK + ")";
        var items = named.query("""
                SELECT t.id, r.id, r.title, assignee.full_name, t.assignment_state, t.due_at,
                       (%s OR (v.graph->'nodes'->s.step_key->>'kind' = 'WORK' AND %s)),
                       (:admin OR (t.activation_id IS NOT NULL AND %s)), t.lock_version, r.lock_version
                """.formatted(HANDLES_TASK, MANAGES_STAGE, MANAGES_STAGE) + from + " ORDER BY t.due_at NULLS LAST, t.id LIMIT :size OFFSET :offset",
                args, (rs, row) -> new BoardTask(rs.getString(1), rs.getString(2), rs.getString(3),
                        rs.getString(4), rs.getString(5), rs.getTimestamp(6) == null ? null : rs.getTimestamp(6).toInstant(),
                        rs.getBoolean(7), rs.getBoolean(8), rs.getLong(9), rs.getLong(10)));
        var total = named.queryForObject("SELECT count(*) " + from, args, Long.class);
        return PageResponse.of(items, safePage, safeSize, total);
    }

    private MapSqlParameterSource scope(ContextualAuthorizationPolicy.Actor actor) {
        return new MapSqlParameterSource("actor", actor.id())
                .addValue("admin", actor.has(RoleCode.ROLE_ADMIN)).addValue("approver", actor.has(RoleCode.ROLE_APPROVER));
    }

    public List<StageAccess> stageAccess(long actorId) {
        authorization.currentActor(actorId);
        return jdbc.query("""
                SELECT DISTINCT d.id, d.name FROM workflow_definitions d
                JOIN workflow_permissions p ON p.workflow_id = d.id
                WHERE p.user_id = ? AND p.step_key <> '' ORDER BY d.id
                """, (rs, row) -> new StageAccess(rs.getString(1), rs.getString(2)), actorId);
    }

    @Transactional
    public void change(long workflowId, long userId, String stepKey, boolean grant, long actorId) {
        policyLock.lockAndRequireAdmin(actorId);
        if (grant) {
            int inserted = jdbc.update("""
                    INSERT INTO workflow_permissions (workflow_id, user_id, step_key)
                    SELECT d.id, u.id, ? FROM workflow_definitions d CROSS JOIN users u
                    WHERE d.id = ? AND u.id = ? AND u.is_active
                        AND (? = '' OR EXISTS (SELECT 1 FROM workflow_steps s JOIN workflow_versions v
                        ON v.id = s.workflow_version_id WHERE v.workflow_definition_id = d.id AND s.step_key = ?))
                    ON CONFLICT DO NOTHING
                    """, stepKey, workflowId, userId, stepKey, stepKey);
            if (inserted == 0 && !Boolean.TRUE.equals(jdbc.queryForObject("""
                    SELECT EXISTS(SELECT 1 FROM workflow_permissions WHERE workflow_id = ? AND user_id = ? AND step_key = ?)
                    """, Boolean.class, workflowId, userId, stepKey)))
                throw new EntityNotFoundException("Workflow, stage or user", workflowId);
            if (inserted == 0) return;
        } else if (jdbc.update("DELETE FROM workflow_permissions WHERE workflow_id = ? AND user_id = ? AND step_key = ?",
                workflowId, userId, stepKey) == 0) return;
        jdbc.update("""
                INSERT INTO audit_logs(event_key, actor_id, action, entity_type, entity_id, details)
                VALUES (?, ?, ?, 'WORKFLOW', ?, jsonb_build_object('userId', ?::text, 'stepKey', ?::text))
                """, UUID.randomUUID(), actorId, grant ? "WORKFLOW_ACCESS_GRANTED" : "WORKFLOW_ACCESS_REVOKED",
                Long.toString(workflowId), Long.toString(userId), stepKey);
    }
}
