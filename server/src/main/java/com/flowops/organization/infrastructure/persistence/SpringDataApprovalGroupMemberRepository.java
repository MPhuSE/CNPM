package com.flowops.organization.infrastructure.persistence;

import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface SpringDataApprovalGroupMemberRepository extends JpaRepository<ApprovalGroupMemberJpaEntity, ApprovalGroupMemberJpaEntity.Pk> {

    @Query("""
            SELECT m.group.id FROM ApprovalGroupMemberJpaEntity m
            WHERE m.user.id = :userId
              AND m.group.isActive = true
            """)
    List<Long> findActiveGroupIdsByUserId(Long userId);

    boolean existsByGroupIdAndUserIdAndGroupIsActiveTrue(Long groupId, Long userId);

    @Query("""
            SELECT COUNT(DISTINCT m.user.id) FROM ApprovalGroupMemberJpaEntity m
            JOIN m.user u
            JOIN u.roles r
            WHERE m.group.id = :groupId
              AND m.group.isActive = true
              AND u.isActive = true
              AND r.code = 'ROLE_APPROVER'
              AND (:excludeUserId IS NULL OR u.id <> :excludeUserId)
            """)
    long countEligibleApproversInGroup(Long groupId, Long excludeUserId);

    @Query("""
            SELECT DISTINCT m.user FROM ApprovalGroupMemberJpaEntity m
            JOIN m.user u
            JOIN u.roles r
            WHERE m.group.id = :groupId
              AND m.group.isActive = true
              AND u.isActive = true
              AND r.code = 'ROLE_APPROVER'
              AND (:excludeUserId IS NULL OR u.id <> :excludeUserId)
            ORDER BY u.fullName ASC
            """)
    List<UserJpaEntity> findEligibleApproversInGroup(Long groupId, Long excludeUserId);
}
