package com.flowops.organization.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface SpringDataDepartmentRepository extends JpaRepository<DepartmentJpaEntity, Long>, JpaSpecificationExecutor<DepartmentJpaEntity> {
    Optional<DepartmentJpaEntity> findByCode(String code);
    Optional<DepartmentJpaEntity> findByCodeIgnoreCase(String code);
    boolean existsByCodeIgnoreCase(String code);
}
