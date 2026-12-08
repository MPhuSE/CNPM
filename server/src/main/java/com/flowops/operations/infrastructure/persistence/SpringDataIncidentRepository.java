package com.flowops.operations.infrastructure.persistence;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface SpringDataIncidentRepository extends JpaRepository<WorkflowIncidentJpaEntity, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT i FROM WorkflowIncidentJpaEntity i WHERE i.id = :id")
    Optional<WorkflowIncidentJpaEntity> findByIdForUpdate(Long id);

    Page<WorkflowIncidentJpaEntity> findByStatus(String status, Pageable pageable);
    List<WorkflowIncidentJpaEntity> findByStatus(String status);
    Optional<WorkflowIncidentJpaEntity> findByRequestIdAndStatus(Long requestId, String status);
    List<WorkflowIncidentJpaEntity> findAllByRequestIdAndStatus(Long requestId, String status);
    List<WorkflowIncidentJpaEntity> findByRequestIdInAndStatus(List<Long> requestIds, String status);
    long countByStatus(String status);
}
