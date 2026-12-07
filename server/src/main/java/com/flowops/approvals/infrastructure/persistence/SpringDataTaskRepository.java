package com.flowops.approvals.infrastructure.persistence;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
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
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from TaskJpaEntity e where e.id = :id")
    Optional<TaskJpaEntity> lockById(Long id);

    @Query("select t.request.id from TaskJpaEntity t where t.id = :id")
    Optional<Long> findRequestId(Long id);

    Page<TaskJpaEntity> findByAssigneeIdAndStatus(Long assigneeId, TaskStatus status, Pageable pageable);
    
    @Query("""
            select t from TaskJpaEntity t join t.candidateGroup g join g.members m
            where t.assignmentState = :assignmentState and t.status = :status
                and g.isActive = true and m.user.id = :callerId and t.request.requester.id <> :callerId
            """)
    Page<TaskJpaEntity> findGroupOpenTasks(AssignmentState assignmentState, TaskStatus status, Long callerId, Pageable pageable);

    Page<TaskJpaEntity> findByAssignmentStateAndStatus(AssignmentState assignmentState, TaskStatus status, Pageable pageable);

    Optional<TaskJpaEntity> findByRequestIdAndStatus(Long requestId, TaskStatus status);

    long countByStatus(TaskStatus status);
    long countByAssignmentStateAndStatus(AssignmentState state, TaskStatus status);

    @Query("SELECT COUNT(t) FROM TaskJpaEntity t WHERE t.status = 'PENDING' AND t.dueAt IS NOT NULL AND t.dueAt < :now")
    long countOverdueTasks(Instant now);

    @Query("SELECT t FROM TaskJpaEntity t WHERE t.status = 'PENDING' AND t.dueAt IS NOT NULL AND t.dueAt < :now")
    List<TaskJpaEntity> findOverdueTasks(Instant now);
}
