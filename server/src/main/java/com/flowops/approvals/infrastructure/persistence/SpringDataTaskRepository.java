package com.flowops.approvals.infrastructure.persistence;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.workflowconfig.domain.WorkflowKind;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public interface SpringDataTaskRepository extends JpaRepository<TaskJpaEntity, Long> {
    Optional<TaskJpaEntity> findFirstByRevisionIdAndActionTakenOrderByCompletedAtDescIdDesc(
            Long revisionId, com.flowops.approvals.domain.TaskAction action);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from TaskJpaEntity e where e.id = :id")
    Optional<TaskJpaEntity> lockById(Long id);

    @Query("select t.request.id from TaskJpaEntity t where t.id = :id")
    Optional<Long> findRequestId(Long id);

    @Query("""
            select t from TaskJpaEntity t left join t.candidateGroup g
            where t.assignee.id = :assigneeId and t.status = 'PENDING' and t.assignmentState = 'ASSIGNED'
                and t.request.requester.id <> :assigneeId
                and (:kind is null or t.workflowVersion.workflowDefinition.kind = :kind)
                and (:overdue is null or (case when t.dueAt < :now then true else false end) = :overdue)
                and (g.id is null or (g.isActive = true and exists (
                    select m.id from ApprovalGroupMemberJpaEntity m where m.group.id = g.id and m.user.id = :assigneeId
                )))
            """)
    Page<TaskJpaEntity> findEligibleAssignedTasks(Long assigneeId, WorkflowKind kind, Boolean overdue, Instant now, Pageable pageable);
    
    @Query("""
            select t from TaskJpaEntity t join t.candidateGroup g join g.members m
            where t.assignmentState = :assignmentState and t.status = :status
                and g.isActive = true and m.user.id = :callerId and t.request.requester.id <> :callerId
                and (:kind is null or t.workflowVersion.workflowDefinition.kind = :kind)
                and (:overdue is null or (case when t.dueAt < :now then true else false end) = :overdue)
            """)
    Page<TaskJpaEntity> findGroupOpenTasks(AssignmentState assignmentState, TaskStatus status, Long callerId,
                                         WorkflowKind kind, Boolean overdue, Instant now, Pageable pageable);

    @Query("""
            select t from TaskJpaEntity t where t.status = 'PENDING' and t.assignmentState = :state
                and (:overdue is null or (case when t.dueAt < :now then true else false end) = :overdue)
            """)
    Page<TaskJpaEntity> findCoordinationTasks(AssignmentState state, Boolean overdue, Instant now, Pageable pageable);

    Page<TaskJpaEntity> findByAssignmentStateAndStatus(AssignmentState assignmentState, TaskStatus status, Pageable pageable);

    Optional<TaskJpaEntity> findByRequestIdAndStatus(Long requestId, TaskStatus status);
    List<TaskJpaEntity> findAllByRequestIdAndStatus(Long requestId, TaskStatus status);
    List<TaskJpaEntity> findByActivationIdAndStatus(Long activationId, TaskStatus status);
    boolean existsByActivationIdAndStatus(Long activationId, TaskStatus status);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from TaskJpaEntity t where t.request.id = :requestId and t.status = 'PENDING'")
    Optional<TaskJpaEntity> lockPendingByRequestId(Long requestId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from TaskJpaEntity t where t.request.id = :requestId and t.status = 'PENDING' order by t.id")
    List<TaskJpaEntity> lockAllPendingByRequestId(Long requestId);

    @Query("select t.request.id from TaskJpaEntity t where t.status = 'PENDING' and t.assignee.id = :userId order by t.request.id")
    List<Long> findPendingRequestIdsForAssignee(Long userId);

    @Query("select t.request.id from TaskJpaEntity t where t.status = 'PENDING' and t.candidateGroup.id = :groupId order by t.request.id")
    List<Long> findPendingRequestIdsForGroup(Long groupId);

    List<TaskJpaEntity> findByStatus(TaskStatus status);
    List<TaskJpaEntity> findByStatusAndAssignmentState(TaskStatus status, AssignmentState assignmentState);
    List<TaskJpaEntity> findByRequestIdInAndStatus(List<Long> requestIds, TaskStatus status);

    long countByStatus(TaskStatus status);
    long countByAssignmentStateAndStatus(AssignmentState state, TaskStatus status);

    @Query("SELECT COUNT(t) FROM TaskJpaEntity t WHERE t.status = 'PENDING' AND t.dueAt IS NOT NULL AND t.dueAt < :now")
    long countOverdueTasks(Instant now);

    @Query("SELECT t FROM TaskJpaEntity t WHERE t.status = 'PENDING' AND t.dueAt IS NOT NULL AND t.dueAt < :now")
    List<TaskJpaEntity> findOverdueTasks(Instant now);
}
