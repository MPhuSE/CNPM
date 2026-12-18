package com.flowops.requests.infrastructure.persistence;

import com.flowops.requests.domain.RequestStatus;
import com.flowops.workflowconfig.domain.WorkflowKind;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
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

    // Delete the row directly so the JPA revision relationship cannot cascade.
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            DELETE FROM requests WHERE id = :id AND lock_version = :version
              AND status = 'DRAFT' AND first_submitted_at IS NULL
            """, nativeQuery = true)
    int deleteUnsubmittedDraft(Long id, Long version);

    Page<RequestJpaEntity> findByRequesterId(Long requesterId, Pageable pageable);
    Page<RequestJpaEntity> findByRequesterIdAndStatus(Long requesterId, RequestStatus status, Pageable pageable);
    String VISIBLE_REQUESTS = """
            from RequestJpaEntity r
            where (
                (:owner = true and r.requester.id = :actor)
                or (r.firstSubmittedAt is not null and (
                    :admin = true or (:approver = true and r.status = 'PENDING' and r.requester.id <> :actor and exists (
                        select t.id from TaskJpaEntity t left join t.candidateGroup g left join t.assignee a
                        where t.request.id = r.id and t.revision.id = r.currentRevision.id and t.status = 'PENDING'
                          and ((t.assignmentState = 'ASSIGNED' and a.id = :actor)
                            or (t.assignmentState = 'GROUP_OPEN' and a.id is null))
                          and ((g.id is null and t.assignmentState = 'ASSIGNED')
                            or (g.isActive = true and exists (
                                select m.id from ApprovalGroupMemberJpaEntity m
                                where m.group.id = g.id and m.user.id = :actor
                            )))
                    ))
                ))
            )
              and (:status is null or r.status = :status)
              and (:workflow is null or r.workflowVersion.workflowDefinition.code = :workflow)
              and (:kind is null or r.workflowVersion.workflowDefinition.kind = :kind)
              and (cast(:from as timestamp) is null or coalesce(r.firstSubmittedAt,r.createdAt) >= :from)
              and (cast(:until as timestamp) is null or coalesce(r.firstSubmittedAt,r.createdAt) < :until)
            """;

    @Query(value = "select r " + VISIBLE_REQUESTS + " order by r.createdAt desc, r.id desc",
            countQuery = "select count(r) " + VISIBLE_REQUESTS)
    Page<RequestJpaEntity> findVisible(long actor, boolean owner, boolean admin, boolean approver,
                                       RequestStatus status, String workflow, WorkflowKind kind,
                                       Instant from, Instant until, Pageable pageable);
    Optional<RequestJpaEntity> findByRequestCode(String requestCode);
    long countByStatus(RequestStatus status);
    long countByFirstSubmittedAtIsNotNull();
}
