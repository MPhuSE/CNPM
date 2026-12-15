package com.flowops.workflowconfig.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import com.flowops.workflowconfig.domain.WorkflowKind;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import jakarta.persistence.LockModeType;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface SpringDataWorkflowDefinitionRepository extends JpaRepository<WorkflowDefinitionJpaEntity, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select w from WorkflowDefinitionJpaEntity w where w.id = :id")
    Optional<WorkflowDefinitionJpaEntity> lockById(Long id);
    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("select w from WorkflowDefinitionJpaEntity w where w.id = :id")
    Optional<WorkflowDefinitionJpaEntity> lockForRequestUse(Long id);
    Optional<WorkflowDefinitionJpaEntity> findByCode(String code);
    Page<WorkflowDefinitionJpaEntity> findByKind(WorkflowKind kind, Pageable pageable);
}
