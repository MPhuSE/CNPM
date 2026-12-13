package com.flowops.organization.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.organization.api.dto.ApprovalGroupDto;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupJpaEntity;
import com.flowops.organization.infrastructure.persistence.SpringDataApprovalGroupRepository;
import com.flowops.shared.application.dto.PageResponse;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.BusinessRuleException;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class ApprovalGroupService {
    public ApprovalGroupService(SpringDataApprovalGroupRepository approvalGroupRepository,
                                OrganizationPolicyLock policy, OrganizationAuditWriter audit,
                                GroupMembershipService memberships, TaskImpactGate impact) {
        this.approvalGroupRepository = approvalGroupRepository;
        this.policy = policy;
        this.audit = audit;
        this.memberships = memberships;
        this.impact = impact;
    }


    private final SpringDataApprovalGroupRepository approvalGroupRepository;
    private final OrganizationPolicyLock policy;
    private final OrganizationAuditWriter audit;
    private final GroupMembershipService memberships;
    private final TaskImpactGate impact;

    @Transactional(readOnly = true)
    public PageResponse<ApprovalGroupDto> getApprovalGroups(int page, int size, String search, Boolean isActive) {
        if (page < 0 || size < 1 || size > 100) throw new OrganizationInputException("Invalid page or size");
        Page<ApprovalGroupJpaEntity> groupPage = approvalGroupRepository.search(
                search == null ? "" : search.trim(), isActive, PageRequest.of(page, size));
        return PageResponse.of(
                groupPage.getContent().stream().map(this::toDto).collect(Collectors.toList()),
                groupPage.getNumber(),
                groupPage.getSize(),
                groupPage.getTotalElements()
        );
    }

    @Transactional(readOnly = true)
    public ApprovalGroupDto getApprovalGroup(Long id) {
        return toDto(approvalGroupRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Nhóm duyệt", id)));
    }

    @Transactional
    public ApprovalGroupDto create(JsonNode body, Long actorId) {
        OrganizationInput.fields(body, "code", "name", "isActive");
        String code = OrganizationInput.text(body, "code", true, 80);
        String name = OrganizationInput.text(body, "name", true, 150);
        Boolean active = OrganizationInput.bool(body, "isActive");
        UserJpaEntity actor = policy.lockAndRequireAdmin(actorId);
        if (approvalGroupRepository.findByCode(code).isPresent())
            throw new ConcurrencyConflictException("DUPLICATE_GROUP", "Approval group code already exists");
        ApprovalGroupJpaEntity group = new ApprovalGroupJpaEntity();
        group.setCode(code); group.setName(name); group.setIsActive(active == null || active);
        approvalGroupRepository.saveAndFlush(group);
        audit.write(actor, "APPROVAL_GROUP_CREATED", "APPROVAL_GROUP", group.getId(),
                OrganizationAuditWriter.change(null, snapshot(group, Set.of())));
        return toDto(group);
    }

    @Transactional
    public ApprovalGroupDto patch(Long id, JsonNode body, Long actorId) {
        OrganizationInput.fields(body, "code", "name", "isActive", "memberIds", "memberVersions");
        UserJpaEntity actor = policy.lockAndRequireAdmin(actorId);
        ApprovalGroupJpaEntity group = approvalGroupRepository.findByIdForUpdate(id)
                .orElseThrow(() -> new EntityNotFoundException("Nhóm duyệt", id));
        Map<String, Object> before = snapshot(group, memberships.memberIdsForGroup(id));
        if (body.has("code") && !group.getCode().equals(OrganizationInput.text(body, "code", true, 80)))
            throw new BusinessRuleException("GROUP_CODE_IMMUTABLE", "Approval group code cannot change");
        Boolean active = body.has("isActive") ? OrganizationInput.bool(body, "isActive") : group.getIsActive();
        boolean activeChanged = !active.equals(group.getIsActive());
        if (body.has("name")) group.setName(OrganizationInput.text(body, "name", true, 150));
        if (body.has("isActive")) group.setIsActive(active);
        GroupMembershipService.MembershipDelta delta = new GroupMembershipService.MembershipDelta(Set.of(), Set.of());
        if (body.has("memberIds")) {
            Set<Long> desired = OrganizationInput.ids(body, "memberIds");
            delta = memberships.replaceForGroup(group, desired, memberVersions(body), actor);
        }
        approvalGroupRepository.saveAndFlush(group);
        if (activeChanged || delta.changed())
            impact.requireAdapter().reconcileGroup(id, !active, delta.removed(), delta.added(), actor.getId());
        audit.write(actor, "APPROVAL_GROUP_UPDATED", "APPROVAL_GROUP", id,
                OrganizationAuditWriter.change(before, snapshot(group, memberships.memberIdsForGroup(id))));
        return toDto(group);
    }

    private static Map<Long, Long> memberVersions(JsonNode body) {
        JsonNode values = body.get("memberVersions");
        if (values == null) return Map.of();
        if (!values.isObject()) throw new OrganizationInputException("Invalid memberVersions");
        Map<Long, Long> versions = new HashMap<>();
        values.fields().forEachRemaining(entry -> {
            try {
                Long userId = Long.valueOf(entry.getKey());
                JsonNode version = entry.getValue();
                if (userId <= 0 || !version.isIntegralNumber() || !version.canConvertToLong() || version.longValue() < 0)
                    throw new OrganizationInputException("Invalid memberVersions");
                versions.put(userId, version.longValue());
            } catch (NumberFormatException ex) { throw new OrganizationInputException("Invalid memberVersions"); }
        });
        return versions;
    }

    private static Map<String, Object> snapshot(ApprovalGroupJpaEntity group, Set<Long> memberIds) {
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("code", group.getCode());
        state.put("name", group.getName());
        state.put("isActive", group.getIsActive());
        state.put("memberIds", new java.util.TreeSet<>(memberIds));
        return state;
    }

    private ApprovalGroupDto toDto(ApprovalGroupJpaEntity entity) {
        return ApprovalGroupDto.builder()
                .id(String.valueOf(entity.getId()))
                .code(entity.getCode())
                .name(entity.getName())
                .isActive(entity.getIsActive())
                .memberCount(entity.getMembers().size())
                .members(entity.getMembers().stream()
                        .map(m -> ApprovalGroupDto.MemberSummaryDto.builder()
                                .id(String.valueOf(m.getUser().getId()))
                                .username(m.getUser().getUsername())
                                .fullName(m.getUser().getFullName())
                                .build())
                        .collect(Collectors.toList()))
                .build();
    }

}
