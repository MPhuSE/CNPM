package com.flowops.organization.application;

import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.identity.domain.RoleCode;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.stereotype.Component;

import java.util.EnumSet;
import java.util.Set;
//quyết định quyền truy cập theo nghiệp vụ: kiểm tra role, owner, assignee, menbership,.
/** Current DB authorization facts shared by Request and Approvals owners. No HTTP API or task mutation. */
@Component
public class ContextualAuthorizationPolicy {
    public enum Operation {
        REQUEST_LIST, REQUEST_READ, REQUEST_WRITE, TASK_LIST, TASK_READ,
        TASK_CLAIM, TASK_DECIDE, TASK_REASSIGN, INCIDENT_RECOVER
    }

    public record Actor(long id, Set<RoleCode> roles, Set<Long> activeGroupIds) {
        public Actor {
            roles = Set.copyOf(roles);
            activeGroupIds = Set.copyOf(activeGroupIds);
        }
        public boolean has(RoleCode role) { return roles.contains(role); }
        public boolean belongsTo(Long groupId) {
            return groupId != null && activeGroupIds.contains(groupId);
        }
    }

    /** The owner maps its current Task entity to these facts after loading it. */
    public record TaskContext(long requesterId, Long assigneeId, Long candidateGroupId,
                              boolean assigned, boolean groupOpen, boolean pending) {
        public TaskContext {
            if (assigned && groupOpen) throw new IllegalArgumentException("Task cannot be assigned and group-open");
        }
    }

    /** Submitted means the request has a first submitted revision, not merely a non-DRAFT status. */
    public record RequestContext(long requesterId, boolean submitted, TaskContext currentTask) {}

    /** Owners must apply this complete predicate in SQL before pagination and count. */
    public record RequestListScope(long actorId, boolean ownerEmployee, boolean submittedAdmin,
                                   boolean currentApprover, Set<Long> activeGroupIds) {
        public RequestListScope { activeGroupIds = Set.copyOf(activeGroupIds); }
    }

    public record TaskListScope(long actorId, Set<Long> activeGroupIds) {
        public TaskListScope { activeGroupIds = Set.copyOf(activeGroupIds); }
    }

    private final JdbcTemplate jdbc;
    private final OrganizationPolicyLock policyLock;
    private final AuthorizationDenialAudit deniedAudit;

    public ContextualAuthorizationPolicy(JdbcTemplate jdbc, OrganizationPolicyLock policyLock,
                                         AuthorizationDenialAudit deniedAudit) {
        this.jdbc = jdbc;
        this.policyLock = policyLock;
        this.deniedAudit = deniedAudit;
    }

    /** Call inside the service owner's read transaction. SQL visibility must still recheck current DB rows. */
    public Actor currentActor(long actorId) {
        var active = jdbc.queryForList("SELECT is_active FROM users WHERE id = ?", Boolean.class, actorId);
        if (active.isEmpty() || !Boolean.TRUE.equals(active.getFirst()))
            throw new InsufficientAuthenticationException("Current account is unavailable");
        EnumSet<RoleCode> roles = EnumSet.noneOf(RoleCode.class);
        jdbc.queryForList("SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id "
                + "WHERE ur.user_id = ? ORDER BY r.id", String.class, actorId)
                .forEach(code -> roles.add(RoleCode.valueOf(code)));
        Set<Long> activeGroups = Set.copyOf(jdbc.queryForList(
                "SELECT m.group_id FROM approval_group_members m "
                        + "JOIN approval_groups g ON g.id = m.group_id "
                        + "WHERE m.user_id = ? AND g.is_active = true ORDER BY m.group_id",
                Long.class, actorId));
        return new Actor(actorId, roles, activeGroups);
    }

    /** First operation of a protected command transaction, before request/task/receipt row locks. */
    public Actor lockForCommand(long actorId) {
        policyLock.lockShared();
        return currentActor(actorId);
    }

    public RequestListScope requestListScope(long actorId) {
        Actor actor = currentActor(actorId);
        boolean employee = actor.has(RoleCode.ROLE_EMPLOYEE);
        boolean admin = actor.has(RoleCode.ROLE_ADMIN);
        boolean approver = actor.has(RoleCode.ROLE_APPROVER);
        if (!employee && !admin && !approver)
            deny(actor, "REQUEST", "LIST", Operation.REQUEST_LIST);
        return new RequestListScope(actorId, employee, admin, approver, actor.activeGroupIds());
    }

    public TaskListScope taskListScope(long actorId) {
        Actor actor = currentActor(actorId);
        requireRole(actor, RoleCode.ROLE_APPROVER, "TASK", "LIST", Operation.TASK_LIST);
        return new TaskListScope(actorId, actor.activeGroupIds());
    }

    public boolean canReadRequest(Actor actor, RequestContext request) {
        if (actor.has(RoleCode.ROLE_EMPLOYEE) && actor.id() == request.requesterId()) return true;
        if (!request.submitted()) return false;
        if (actor.has(RoleCode.ROLE_ADMIN)) return true;
        return request.currentTask() != null && canReadTask(actor, request.currentTask());
    }

    public boolean canReadWorkingCopy(Actor actor, RequestContext request) {
        return canReadWorkingCopy(actor, request.requesterId());
    }

    public void requireRequestRead(Actor actor, long requestId, RequestContext request) {
        if (!canReadRequest(actor, request)) hide(actor, "REQUEST", requestId, Operation.REQUEST_READ);
    }

    public void requireWorkingCopyRead(Actor actor, long requestId, long requesterId) {
        if (!canReadWorkingCopy(actor, requesterId)) hide(actor, "REQUEST", requestId, Operation.REQUEST_READ);
    }

    public boolean canReadWorkingCopy(Actor actor, long requesterId) {
        return actor.has(RoleCode.ROLE_EMPLOYEE) && actor.id() == requesterId;
    }

    public void requireEmployeeOwner(Actor actor, long requestId, long ownerId) {
        if (!actor.has(RoleCode.ROLE_EMPLOYEE) || actor.id() != ownerId)
            deny(actor, "REQUEST", String.valueOf(requestId), Operation.REQUEST_WRITE);
    }

    public void requireDraftCreate(Actor actor) {
        requireRole(actor, RoleCode.ROLE_EMPLOYEE, "REQUEST", "CREATE", Operation.REQUEST_WRITE);
    }

    public boolean canReadTask(Actor actor, TaskContext task) {
        if (!task.pending() || !actor.has(RoleCode.ROLE_APPROVER) || actor.id() == task.requesterId())
            return false;
        if (task.groupOpen()) return task.assigneeId() == null && actor.belongsTo(task.candidateGroupId());
        if (!task.assigned()) return false;
        return actor.id() == (task.assigneeId() == null ? -1L : task.assigneeId())
                && (task.candidateGroupId() == null || actor.belongsTo(task.candidateGroupId()));
    }

    public void requireTaskRead(Actor actor, long taskId, TaskContext task) {
        if (!canReadTask(actor, task)) hide(actor, "TASK", taskId, Operation.TASK_READ);
    }

    /** Call after lockForCommand; task state/version conflicts remain the Approvals owner's checks. */
    public void requireClaimCandidate(Actor actor, long taskId, long requesterId, Long groupId) {
        if (!actor.has(RoleCode.ROLE_APPROVER) || actor.id() == requesterId || !actor.belongsTo(groupId))
            deny(actor, "TASK", String.valueOf(taskId), Operation.TASK_CLAIM);
    }

    public void requireDecisionAssignee(Actor actor, long taskId, long requesterId,
                                        Long assigneeId, Long candidateGroupId) {
        if (!actor.has(RoleCode.ROLE_APPROVER) || actor.id() == requesterId
                || assigneeId == null || actor.id() != assigneeId
                || (candidateGroupId != null && !actor.belongsTo(candidateGroupId)))
            deny(actor, "TASK", String.valueOf(taskId), Operation.TASK_DECIDE);
    }

    public void requireReassignAdmin(Actor actor, long taskId) {
        requireRole(actor, RoleCode.ROLE_ADMIN, "TASK", String.valueOf(taskId), Operation.TASK_REASSIGN);
    }

    public void requireRecoveryAdmin(Actor actor, long incidentId) {
        requireRole(actor, RoleCode.ROLE_ADMIN, "INCIDENT", String.valueOf(incidentId), Operation.INCIDENT_RECOVER);
    }

    private void requireRole(Actor actor, RoleCode role, String type, String id, Operation operation) {
        if (!actor.has(role)) deny(actor, type, id, operation);
    }

    private void deny(Actor actor, String type, String id, Operation operation) {
        deniedAudit.record(actor.id(), type, id, operation, 403);
        throw new ForbiddenActionException("ACCESS_DENIED", "Bạn không có quyền thực hiện hành động này");
    }

    private void hide(Actor actor, String type, long id, Operation operation) {
        deniedAudit.record(actor.id(), type, String.valueOf(id), operation, 404);
        throw new EntityNotFoundException(type.equals("REQUEST") ? "Hồ sơ" : "Tác vụ", id);
    }
}
