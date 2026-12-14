package com.flowops.workflowconfig.application;

import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.identity.domain.RoleCode;
import com.flowops.organization.application.ContextualAuthorizationPolicy;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowVersionRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
public class WorkflowPermissions {
    public record Grant(String userId, String stepKey) {}
    public record Stage(String key, String name, int active, int overdue) {}
    public record StageAccess(String id, String name) {}

    private final JdbcTemplate jdbc;
    private final ContextualAuthorizationPolicy authorization;
    private final OrganizationPolicyLock policyLock;
    private final SpringDataWorkflowVersionRepository versions;

    public WorkflowPermissions(JdbcTemplate jdbc, ContextualAuthorizationPolicy authorization,
                               OrganizationPolicyLock policyLock, SpringDataWorkflowVersionRepository versions) {
        this.jdbc = jdbc;
        this.authorization = authorization;
        this.policyLock = policyLock;
        this.versions = versions;
    }

    public boolean canRead(RequestJpaEntity request, ContextualAuthorizationPolicy.Actor actor) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM request_followers WHERE request_id = ? AND user_id = ?)
                    OR EXISTS(SELECT 1 FROM workflow_permissions WHERE workflow_id = ? AND user_id = ? AND step_key = '')
                """, Boolean.class, request.getId(), actor.id(), request.getWorkflowVersion().getWorkflowDefinition().getId(), actor.id()));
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
        return jdbc.query("""
                SELECT s.step_key, max(s.step_name),
                    count(DISTINCT a.id) FILTER (WHERE a.status = 'ACTIVE'),
                    count(DISTINCT t.id) FILTER (WHERE t.status = 'PENDING' AND t.due_at < NOW())
                FROM workflow_versions v JOIN workflow_steps s ON s.workflow_version_id = v.id
                LEFT JOIN tasks t ON t.workflow_step_id = s.id
                LEFT JOIN workflow_activations a ON a.id = t.activation_id
                WHERE v.workflow_definition_id = ? AND v.status <> 'DRAFT'
                AND (? OR EXISTS (SELECT 1 FROM workflow_permissions p
                    WHERE p.workflow_id = v.workflow_definition_id AND p.user_id = ?
                    AND p.step_key IN ('', s.step_key)))
                GROUP BY s.step_key ORDER BY s.step_key
                """, (rs, row) -> new Stage(rs.getString(1), rs.getString(2), rs.getInt(3), rs.getInt(4)),
                workflowId, actor.has(RoleCode.ROLE_ADMIN), actorId);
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
