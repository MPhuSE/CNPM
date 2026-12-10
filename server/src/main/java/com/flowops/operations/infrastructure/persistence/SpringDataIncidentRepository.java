package com.flowops.operations.infrastructure.persistence;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import jakarta.persistence.LockModeType;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.List;

@Repository
public interface SpringDataIncidentRepository extends JpaRepository<WorkflowIncidentJpaEntity, Long> {
    @Query("select i.request.id from WorkflowIncidentJpaEntity i where i.id = :id")
    Optional<Long> findRequestId(Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from WorkflowIncidentJpaEntity i where i.id = :id")
    Optional<WorkflowIncidentJpaEntity> lockById(Long id);
    boolean existsByRequestIdAndIncidentTypeAndStatus(Long requestId, String incidentType, String status);
    Page<WorkflowIncidentJpaEntity> findByStatus(String status, Pageable pageable);
    Optional<WorkflowIncidentJpaEntity> findByTaskIdAndIncidentTypeAndStatus(Long taskId, String incidentType, String status);
    List<WorkflowIncidentJpaEntity> findAllByRequestIdAndStatus(Long requestId, String status);
    List<WorkflowIncidentJpaEntity> findByStatus(String status);
    long countByStatus(String status);
}
