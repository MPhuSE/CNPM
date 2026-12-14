package com.flowops.approvals.application;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.organization.application.TaskImpactPort;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.workflowruntime.application.WorkflowTaskWriter;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;

@Component
@ConditionalOnProperty(name = "flowops.approvals.reconcile-task-impact", matchIfMissing = true)
@Transactional(propagation = Propagation.MANDATORY)
public class TaskImpactAdapter implements TaskImpactPort {
    private final SpringDataRequestRepository requests;
    private final SpringDataTaskRepository tasks;
    private final SpringDataIncidentRepository incidents;
    private final SpringDataUserRepository users;
    private final TaskService changes;
    private final WorkflowTaskWriter writer;
    private final JdbcTemplate jdbc;

    public TaskImpactAdapter(SpringDataRequestRepository requests, SpringDataTaskRepository tasks,
                             SpringDataIncidentRepository incidents, SpringDataUserRepository users,
                             TaskService changes, WorkflowTaskWriter writer, JdbcTemplate jdbc) {
        this.requests = requests;
        this.tasks = tasks;
        this.incidents = incidents;
        this.users = users;
        this.changes = changes;
        this.writer = writer;
        this.jdbc = jdbc;
    }

    @Override
    public void reconcileUser(Long userId, boolean disabled, boolean lostApprover, Set<Long> removedGroupIds, Long actorId) {
        var affected = new TreeSet<Long>();
        if (disabled || lostApprover) affected.addAll(tasks.findPendingRequestIdsForAssignee(userId));
        for (Long groupId : removedGroupIds) affected.addAll(tasks.findPendingRequestIdsForGroup(groupId));
        var actor = users.getReferenceById(actorId);
        for (Long requestId : affected) {
            for (var task : lockPendingTasks(requestId)) {
                Long groupId = groupId(task);
                if (task.getAssignee() != null && userId.equals(task.getAssignee().getId())
                        && (disabled || lostApprover || (groupId != null && removedGroupIds.contains(groupId)))) {
                    markUnassigned(task, actor);
                } else if (groupId != null && removedGroupIds.contains(groupId)) {
                    reconcileGroupTask(task, groupId, false, actor);
                }
            }
        }
    }

    @Override
    public void reconcileGroup(Long groupId, boolean deactivated, Set<Long> removedMemberIds, Set<Long> addedMemberIds, Long actorId) {
        var actor = users.getReferenceById(actorId);
        for (Long requestId : new TreeSet<>(tasks.findPendingRequestIdsForGroup(groupId))) {
            for (var task : lockPendingTasks(requestId)) {
                if (Objects.equals(groupId, groupId(task))) {
                    reconcileGroupTask(task, groupId, !deactivated && (!addedMemberIds.isEmpty() || removedMemberIds.isEmpty()), actor);
                }
            }
        }
    }

    private void reconcileGroupTask(TaskJpaEntity task, Long groupId, boolean reopen, UserJpaEntity actor) {
        var eligible = jdbc.queryForList("""
                select u.id from approval_group_members m join approval_groups g on g.id = m.group_id
                join users u on u.id = m.user_id
                join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id
                where m.group_id = ? and u.id <> ? and g.is_active and u.is_active and r.code = 'ROLE_APPROVER'
                """, Long.class, groupId, task.getRequest().getRequester().getId());

        switch (task.getAssignmentState()) {
            case ASSIGNED -> {
                if (task.getAssignee() == null || !eligible.contains(task.getAssignee().getId())) markUnassigned(task, actor);
            }
            case GROUP_OPEN -> {
                if (eligible.isEmpty()) markUnassigned(task, actor);
            }
            case NEEDS_ASSIGNMENT -> {
                if (reopen && !eligible.isEmpty()) reopenGroup(task, actor);
            }
        }
    }

    private void markUnassigned(TaskJpaEntity task, UserJpaEntity actor) {
        var old = task.getAssignee();
        task.setAssignee(null);
        task.setClaimedAt(null);
        task.setAssignmentState(AssignmentState.NEEDS_ASSIGNMENT);
        var key = changes.recordTaskChange(task, actor, "ASSIGNMENT_REVOKED", "Quyền duyệt đã thay đổi", old, null);
        if (incidents.findByTaskIdAndIncidentTypeAndStatus(task.getId(), "ASSIGNMENT_REQUIRED", "OPEN").isEmpty()) {
            writer.flagMissingAssignment(task, key);
        }
    }

    private void reopenGroup(TaskJpaEntity task, UserJpaEntity actor) {
        task.setAssignmentState(AssignmentState.GROUP_OPEN);
        incidents.findByTaskIdAndIncidentTypeAndStatus(task.getId(), "ASSIGNMENT_REQUIRED", "OPEN").ifPresent(incident -> {
            incident.setStatus("RESOLVED");
            incident.setResolvedBy(actor);
            incident.setResolutionReason("Nhóm đã có thành viên đủ quyền duyệt");
            incident.setClosedAt(Instant.now());
        });
        changes.recordTaskChange(task, actor, "GROUP_ASSIGNMENT_REOPENED", "Nhóm đã có người duyệt", null, null);
    }

    private java.util.List<TaskJpaEntity> lockPendingTasks(Long requestId) {
        requests.lockById(requestId).orElseThrow();
        return tasks.lockAllPendingByRequestId(requestId);
    }

    private static Long groupId(TaskJpaEntity task) {
        return task.getCandidateGroup() == null ? null : task.getCandidateGroup().getId();
    }

}
