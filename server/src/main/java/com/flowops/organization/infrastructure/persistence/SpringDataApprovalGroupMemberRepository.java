package com.flowops.organization.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SpringDataApprovalGroupMemberRepository
        extends JpaRepository<ApprovalGroupMemberJpaEntity, ApprovalGroupMemberJpaEntity.Pk> {
    List<ApprovalGroupMemberJpaEntity> findByUserId(Long userId);
    List<ApprovalGroupMemberJpaEntity> findByGroupId(Long groupId);
}
