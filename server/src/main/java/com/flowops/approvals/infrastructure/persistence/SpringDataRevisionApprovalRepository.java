package com.flowops.approvals.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface SpringDataRevisionApprovalRepository extends JpaRepository<RevisionApprovalJpaEntity, RevisionApprovalJpaEntity.Pk> {
    List<RevisionApprovalJpaEntity> findByRevisionId(Long revisionId);

    @Modifying
    @Query(value = """
            INSERT INTO revision_approvals
              (request_id, revision_id, workflow_step_id, source_task_id, is_inherited)
            SELECT request_id, :revision, workflow_step_id, source_task_id, true
            FROM revision_approvals WHERE revision_id = :base AND workflow_step_id <> :returnStep
            ON CONFLICT DO NOTHING
            """, nativeQuery = true)
    void inherit(long base, long revision, long returnStep);

    @Modifying
    @Query(value = """
            INSERT INTO revision_approvals
              (request_id, revision_id, workflow_step_id, source_task_id, is_inherited)
            SELECT t.request_id, :revision, t.workflow_step_id, t.id, true
            FROM tasks t JOIN workflow_activations a ON a.id = t.activation_id
            WHERE t.revision_id = :base AND a.status = 'DONE' AND t.action_taken = 'APPROVE'
            ON CONFLICT DO NOTHING
            """, nativeQuery = true)
    void inheritLinearExecution(long base, long revision);
}
