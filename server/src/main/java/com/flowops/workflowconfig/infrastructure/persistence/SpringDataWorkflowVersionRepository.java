package com.flowops.workflowconfig.infrastructure.persistence;

import com.flowops.workflowconfig.domain.VersionStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import jakarta.persistence.LockModeType;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface SpringDataWorkflowVersionRepository extends JpaRepository<WorkflowVersionJpaEntity, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select w from WorkflowVersionJpaEntity w where w.id = :id")
    Optional<WorkflowVersionJpaEntity> lockById(Long id);
    @Query("select w.workflowDefinition.id from WorkflowVersionJpaEntity w where w.id = :id")
    Optional<Long> findDefinitionId(Long id);
    Optional<WorkflowVersionJpaEntity> findFirstByWorkflowDefinitionIdOrderByVersionNoDesc(Long definitionId);
    Optional<WorkflowVersionJpaEntity> findByWorkflowDefinitionIdAndVersionNo(Long definitionId, Integer versionNo);
    List<WorkflowVersionJpaEntity> findByWorkflowDefinitionIdOrderByVersionNoDesc(Long definitionId);
    Optional<WorkflowVersionJpaEntity> findByWorkflowDefinitionIdAndStatus(Long definitionId, VersionStatus status);
    List<WorkflowVersionJpaEntity> findByStatus(VersionStatus status);
}
