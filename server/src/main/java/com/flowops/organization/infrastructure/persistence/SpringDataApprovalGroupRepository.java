package com.flowops.organization.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

@Repository
public interface SpringDataApprovalGroupRepository extends JpaRepository<ApprovalGroupJpaEntity, Long> {
    Optional<ApprovalGroupJpaEntity> findByCode(String code);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from ApprovalGroupJpaEntity g where g.id = :id")
    Optional<ApprovalGroupJpaEntity> findByIdForUpdate(Long id);
}
