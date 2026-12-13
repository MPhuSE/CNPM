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
public interface SpringDataApprovalGroupRepository extends JpaRepository<ApprovalGroupJpaEntity, Long> {
    Optional<ApprovalGroupJpaEntity> findByCode(String code);

    @Query("""
            select g from ApprovalGroupJpaEntity g where (:active is null or g.isActive = :active)
            and (locate(lower(:search), lower(g.code)) > 0 or locate(lower(:search), lower(g.name)) > 0)
            order by g.id
            """)
    Page<ApprovalGroupJpaEntity> search(String search, Boolean active, Pageable pageable);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from ApprovalGroupJpaEntity g where g.id = :id")
    Optional<ApprovalGroupJpaEntity> findByIdForUpdate(Long id);
}
