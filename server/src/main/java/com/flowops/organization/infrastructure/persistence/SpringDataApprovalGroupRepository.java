package com.flowops.organization.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface SpringDataApprovalGroupRepository extends JpaRepository<ApprovalGroupJpaEntity, Long>, JpaSpecificationExecutor<ApprovalGroupJpaEntity> {
    Optional<ApprovalGroupJpaEntity> findByCode(String code);
    Optional<ApprovalGroupJpaEntity> findByCodeIgnoreCase(String code);
    boolean existsByCodeIgnoreCase(String code);
}
