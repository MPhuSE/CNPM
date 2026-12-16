package com.flowops.requests.infrastructure.persistence;

import com.flowops.requests.domain.RequestStatus;
import com.flowops.workflowconfig.domain.WorkflowKind;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import jakarta.persistence.LockModeType;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.time.Instant;

@Repository
public interface SpringDataRequestRepository extends JpaRepository<RequestJpaEntity, Long> {
    @Query("select r.workflowVersion.workflowDefinition.id from RequestJpaEntity r where r.id = :id")
    Optional<Long> findDefinitionId(Long id);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from RequestJpaEntity e where e.id = :id")
    Optional<RequestJpaEntity> lockById(Long id);

    Page<RequestJpaEntity> findByRequesterId(Long requesterId, Pageable pageable);
    Page<RequestJpaEntity> findByRequesterIdAndStatus(Long requesterId, RequestStatus status, Pageable pageable);
    @Query("""
            select r from RequestJpaEntity r
            where (
                (:owner = true AND r.requester.id = :actor)
                OR (r.firstSubmittedAt is not null AND (
                    :admin = true OR (:approver = true AND r.requester.id <> :actor AND exists (
                        select t.id from TaskJpaEntity t left join t.candidateGroup g left join t.assignee a
                        where t.request.id = r.id AND t.status = 'PENDING'
                            AND ((t.assignmentState = 'ASSIGNED' AND a.id = :actor)
                                OR (t.assignmentState = 'GROUP_OPEN' AND a.id is null))
                            AND ((g.id is null AND t.assignmentState = 'ASSIGNED')
                                OR (g.isActive = true AND exists (
                                    select m.id from ApprovalGroupMemberJpaEntity m
                                    where m.group.id = g.id AND m.user.id = :actor
                                )))
                    ))
                ))
            )
              and (:status is null or r.status = :status)
              and (:workflow is null or r.workflowVersion.workflowDefinition.code = :workflow)
              and (:kind is null or r.workflowVersion.workflowDefinition.kind = :kind)
              and (cast(:from as timestamp) is null or coalesce(r.firstSubmittedAt,r.createdAt) >= :from)
              and (cast(:until as timestamp) is null or coalesce(r.firstSubmittedAt,r.createdAt) < :until)
            order by r.createdAt desc, r.id desc
            """)
    Page<RequestJpaEntity> findVisible(long actor, boolean owner, boolean admin, boolean approver,
            RequestStatus status, String workflow, WorkflowKind kind, Instant from, Instant until, Pageable pageable);
    Optional<RequestJpaEntity> findByRequestCode(String requestCode);
    long countByStatus(RequestStatus status);
    long countByFirstSubmittedAtIsNotNull();
}
