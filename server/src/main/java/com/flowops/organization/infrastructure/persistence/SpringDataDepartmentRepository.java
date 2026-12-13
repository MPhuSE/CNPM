package com.flowops.organization.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

@Repository
public interface SpringDataDepartmentRepository extends JpaRepository<DepartmentJpaEntity, Long>, org.springframework.data.jpa.repository.JpaSpecificationExecutor<DepartmentJpaEntity> {
    Optional<DepartmentJpaEntity> findByCode(String code);

    @Query("""
            select d from DepartmentJpaEntity d where (:active is null or d.isActive = :active)
            and (locate(lower(:search), lower(d.code)) > 0 or locate(lower(:search), lower(d.name)) > 0)
            order by d.id
            """)
    Page<DepartmentJpaEntity> search(String search, Boolean active, Pageable pageable);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select d from DepartmentJpaEntity d where d.id = :id")
    Optional<DepartmentJpaEntity> findByIdForUpdate(Long id);
}
