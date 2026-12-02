package com.flowops.identity.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SpringDataUserRoleRepository extends JpaRepository<UserRoleJpaEntity, UserRoleJpaEntity.Pk> {
    List<UserRoleJpaEntity> findByUserId(Long userId);
    boolean existsByUserIdAndRoleCode(Long userId, String code);
}
