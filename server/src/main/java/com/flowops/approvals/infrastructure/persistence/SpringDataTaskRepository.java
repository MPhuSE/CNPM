package com.flowops.approvals.infrastructure.persistence;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public interface SpringDataTaskRepository extends JpaRepository<TaskJpaEntity, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT t FROM TaskJpaEntity t WHERE t.id = :id")
    Optional<TaskJpaEntity> findByIdForUpdate(Long id);

    Page<TaskJpaEntity> findByAssigneeIdAndStatus(Long assigneeId, TaskStatus status, Pageable pageable);

    @Query("""
            SELECT t FROM TaskJpaEntity t
            WHERE t.assignee.id = :assigneeId
              AND t.assignmentState = :assignmentState
              AND t.status = :status
              AND t.request.requester.id <> :assigneeId
              AND (:overdue IS NULL
                   OR (:overdue = true AND t.dueAt IS NOT NULL AND t.dueAt < :now)
                   OR (:overdue = false AND (t.dueAt IS NULL OR t.dueAt >= :now)))
            ORDER BY t.dueAt ASC NULLS LAST, t.createdAt DESC
            """)
    Page<TaskJpaEntity> findPersonalInboxTasks(
            Long assigneeId,
            AssignmentState assignmentState,
            TaskStatus status,
            Boolean overdue,
            Instant now,
            Pageable pageable
    );

    @Query("SELECT t FROM TaskJpaEntity t WHERE t.assignmentState = :assignmentState AND t.status = :status AND t.candidateGroup.id IN :groupIds")
    Page<TaskJpaEntity> findGroupOpenTasks(AssignmentState assignmentState, TaskStatus status, List<Long> groupIds, Pageable pageable);

    @Query("""
            SELECT t FROM TaskJpaEntity t
            WHERE t.assignmentState = :assignmentState
              AND t.status = :status
              AND t.candidateGroup.id IN :groupIds
              AND t.request.requester.id <> :callerId
              AND (:overdue IS NULL
                   OR (:overdue = true AND t.dueAt IS NOT NULL AND t.dueAt < :now)
                   OR (:overdue = false AND (t.dueAt IS NULL OR t.dueAt >= :now)))
            ORDER BY t.dueAt ASC NULLS LAST, t.createdAt DESC
            """)
    Page<TaskJpaEntity> findGroupOpenInboxTasks(
            AssignmentState assignmentState,
            TaskStatus status,
            List<Long> groupIds,
            Long callerId,
            Boolean overdue,
            Instant now,
            Pageable pageable
    );

    Page<TaskJpaEntity> findByAssignmentStateAndStatus(AssignmentState assignmentState, TaskStatus status, Pageable pageable);

    @Query("""
            SELECT t FROM TaskJpaEntity t
            WHERE t.assignmentState = :assignmentState
              AND t.status = :status
              AND (:overdue IS NULL
                   OR (:overdue = true AND t.dueAt IS NOT NULL AND t.dueAt < :now)
                   OR (:overdue = false AND (t.dueAt IS NULL OR t.dueAt >= :now)))
            ORDER BY t.dueAt ASC NULLS LAST, t.createdAt DESC
            """)
    Page<TaskJpaEntity> findByAssignmentStateAndStatusFiltered(
            AssignmentState assignmentState,
            TaskStatus status,
            Boolean overdue,
            Instant now,
            Pageable pageable
    );

    Optional<TaskJpaEntity> findByRequestIdAndStatus(Long requestId, TaskStatus status);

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
