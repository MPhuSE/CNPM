package com.flowops.organization.application;

import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.organization.api.dto.ApprovalGroupDto;
import com.flowops.organization.api.dto.CreateApprovalGroupRequest;
import com.flowops.organization.api.dto.UpdateApprovalGroupRequest;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupMemberJpaEntity;
import com.flowops.organization.infrastructure.persistence.SpringDataApprovalGroupRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.infrastructure.SecurityUtils;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Collectors;

@Service
public class ApprovalGroupService {

    private final SpringDataApprovalGroupRepository approvalGroupRepository;
    private final SpringDataUserRepository userRepository;

    public ApprovalGroupService(
            SpringDataApprovalGroupRepository approvalGroupRepository,
            SpringDataUserRepository userRepository
    ) {
        this.approvalGroupRepository = approvalGroupRepository;
        this.userRepository = userRepository;
    }

    @Transactional(readOnly = true)
    public PageResponse<ApprovalGroupDto> getApprovalGroups(int page, int size, String search, Boolean isActive) {
        Specification<ApprovalGroupJpaEntity> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (search != null && !search.isBlank()) {
                String pattern = "%" + search.trim().toLowerCase() + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("code")), pattern),
                        cb.like(cb.lower(root.get("name")), pattern)
                ));
            }
            if (isActive != null) {
                predicates.add(cb.equal(root.get("isActive"), isActive));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Page<ApprovalGroupJpaEntity> groupPage = approvalGroupRepository.findAll(
                spec,
                PageRequest.of(page, size, Sort.by(Sort.Direction.ASC, "id"))
        );

        return PageResponse.of(
                groupPage.getContent().stream().map(this::toDto).collect(Collectors.toList()),
                groupPage.getNumber(),
                groupPage.getSize(),
                groupPage.getTotalElements()
        );
    }

    @Transactional(readOnly = true)
    public ApprovalGroupDto getApprovalGroup(Long id) {
        ApprovalGroupJpaEntity group = approvalGroupRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Nhóm phê duyệt", id));
        return toDto(group);
    }

    @Transactional
    public ApprovalGroupDto createApprovalGroup(CreateApprovalGroupRequest req) {
        String code = req.getCode().trim().toUpperCase();
        if (approvalGroupRepository.existsByCodeIgnoreCase(code)) {
            throw new ConcurrencyConflictException("GROUP_CODE_EXISTS", "Mã nhóm phê duyệt '" + code + "' đã tồn tại");
        }

        ApprovalGroupJpaEntity entity = new ApprovalGroupJpaEntity();
        entity.setCode(code);
        entity.setName(req.getName().trim());
        entity.setIsActive(req.getIsActive() != null ? req.getIsActive() : true);

        return toDto(approvalGroupRepository.save(entity));
    }

    @Transactional
    public ApprovalGroupDto updateApprovalGroup(Long id, UpdateApprovalGroupRequest req) {
        ApprovalGroupJpaEntity entity = approvalGroupRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Nhóm phê duyệt", id));

        String code = req.getCode().trim().toUpperCase();
        approvalGroupRepository.findByCodeIgnoreCase(code).ifPresent(existing -> {
            if (!existing.getId().equals(id)) {
                throw new ConcurrencyConflictException("GROUP_CODE_EXISTS", "Mã nhóm phê duyệt '" + code + "' đã tồn tại");
            }
        });

        entity.setCode(code);
        entity.setName(req.getName().trim());

        return toDto(approvalGroupRepository.save(entity));
    }

    @Transactional
    public ApprovalGroupDto updateApprovalGroupStatus(Long id, boolean isActive) {
        ApprovalGroupJpaEntity entity = approvalGroupRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Nhóm phê duyệt", id));
        entity.setIsActive(isActive);
        return toDto(approvalGroupRepository.save(entity));
    }

    @Transactional(readOnly = true)
    public List<ApprovalGroupDto.MemberSummaryDto> getMembers(Long groupId) {
        ApprovalGroupJpaEntity group = approvalGroupRepository.findById(groupId)
                .orElseThrow(() -> new EntityNotFoundException("Nhóm phê duyệt", groupId));
        return toMemberDtos(group);
    }

    @Transactional
    public ApprovalGroupDto addMember(Long groupId, Long userId) {
        ApprovalGroupJpaEntity group = approvalGroupRepository.findById(groupId)
                .orElseThrow(() -> new EntityNotFoundException("Nhóm phê duyệt", groupId));

        UserJpaEntity user = userRepository.findById(userId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", userId));

        if (!Boolean.TRUE.equals(user.getIsActive())) {
            throw new BusinessRuleException("INVALID_MEMBER", "Không thể thêm tài khoản đang bị vô hiệu hóa vào nhóm phê duyệt");
        }

        boolean alreadyMember = group.getMembers().stream()
                .anyMatch(m -> m.getUser().getId().equals(userId));
        if (alreadyMember) {
            throw new ConcurrencyConflictException("MEMBER_EXISTS", "Người dùng đã là thành viên của nhóm phê duyệt này");
        }

        Long actorId = SecurityUtils.getCurrentUserId().orElse(userId);
        UserJpaEntity assignedBy = userRepository.findById(actorId).orElse(user);

        ApprovalGroupMemberJpaEntity member = new ApprovalGroupMemberJpaEntity();
        member.setId(new ApprovalGroupMemberJpaEntity.Pk(group.getId(), user.getId()));
        member.setGroup(group);
        member.setUser(user);
        member.setAssignedBy(assignedBy);
        member.setAssignedAt(Instant.now());

        group.getMembers().add(member);
        return toDto(approvalGroupRepository.saveAndFlush(group));
    }

    @Transactional
    public ApprovalGroupDto removeMember(Long groupId, Long userId) {
        ApprovalGroupJpaEntity group = approvalGroupRepository.findById(groupId)
                .orElseThrow(() -> new EntityNotFoundException("Nhóm phê duyệt", groupId));

        ApprovalGroupMemberJpaEntity target = group.getMembers().stream()
                .filter(m -> m.getUser().getId().equals(userId))
                .findFirst()
                .orElseThrow(() -> new EntityNotFoundException("Thành viên nhóm phê duyệt", userId));

        group.getMembers().remove(target);
        return toDto(approvalGroupRepository.saveAndFlush(group));
    }

    private List<ApprovalGroupDto.MemberSummaryDto> toMemberDtos(ApprovalGroupJpaEntity entity) {
        return entity.getMembers().stream()
                .sorted(Comparator.comparing(m -> m.getUser().getFullName()))
                .map(m -> ApprovalGroupDto.MemberSummaryDto.builder()
                        .id(String.valueOf(m.getUser().getId()))
                        .username(m.getUser().getUsername())
                        .fullName(m.getUser().getFullName())
                        .build())
                .collect(Collectors.toList());
    }

    private ApprovalGroupDto toDto(ApprovalGroupJpaEntity entity) {
        List<ApprovalGroupDto.MemberSummaryDto> memberList = toMemberDtos(entity);
        return ApprovalGroupDto.builder()
                .id(String.valueOf(entity.getId()))
                .code(entity.getCode())
                .name(entity.getName())
                .isActive(entity.getIsActive())
                .memberCount(memberList.size())
                .members(memberList)
                .build();
    }
}
