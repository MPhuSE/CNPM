package com.flowops.operations.infrastructure.persistence;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.List;

@Repository
public interface SpringDataIncidentRepository extends JpaRepository<WorkflowIncidentJpaEntity, Long> {
    boolean existsByRequestIdAndIncidentTypeAndStatus(Long requestId, String incidentType, String status);
    Page<WorkflowIncidentJpaEntity> findByStatus(String status, Pageable pageable);
    Optional<WorkflowIncidentJpaEntity> findByTaskIdAndIncidentTypeAndStatus(Long taskId, String incidentType, String status);
    List<WorkflowIncidentJpaEntity> findAllByRequestIdAndStatus(Long requestId, String status);
    long countByStatus(String status);
}
