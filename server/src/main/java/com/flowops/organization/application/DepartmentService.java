package com.flowops.organization.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.organization.api.dto.DepartmentDto;
import com.flowops.organization.infrastructure.persistence.DepartmentJpaEntity;
import com.flowops.organization.infrastructure.persistence.SpringDataDepartmentRepository;
import com.flowops.shared.application.dto.PageResponse;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class DepartmentService {
    public DepartmentService(SpringDataDepartmentRepository departmentRepository, SpringDataUserRepository users,
                             OrganizationPolicyLock policy, OrganizationAuditWriter audit) {
        this.departmentRepository = departmentRepository;
        this.users = users;
        this.policy = policy;
        this.audit = audit;
    }


    private final SpringDataDepartmentRepository departmentRepository;
    private final SpringDataUserRepository users;
    private final OrganizationPolicyLock policy;
    private final OrganizationAuditWriter audit;

    @Transactional(readOnly = true)
    public PageResponse<DepartmentDto> getDepartments(int page, int size, Boolean isActive) {
        if (page < 0 || size < 1 || size > 100) throw new OrganizationInputException("Invalid page or size");
        Page<DepartmentJpaEntity> deptPage = departmentRepository.findAll((root, query, cb) ->
                isActive == null ? cb.conjunction() : cb.equal(root.get("isActive"), isActive), PageRequest.of(page, size));
        return PageResponse.of(
                deptPage.getContent().stream().map(this::toDto).collect(Collectors.toList()),
                deptPage.getNumber(),
                deptPage.getSize(),
                deptPage.getTotalElements()
        );
    }

    @Transactional
    public DepartmentDto create(JsonNode body, Long actorId) {
        OrganizationInput.fields(body, "code", "name", "parentId", "managerId", "isActive");
        String code = OrganizationInput.text(body, "code", true, 50);
        String name = OrganizationInput.text(body, "name", true, 150);
        Long parentId = OrganizationInput.id(body, "parentId");
        Long managerId = OrganizationInput.id(body, "managerId");
        Boolean active = OrganizationInput.bool(body, "isActive");
        UserJpaEntity actor = policy.lockAndRequireAdmin(actorId);
        if (departmentRepository.findByCode(code).isPresent())
            throw new ConcurrencyConflictException("DUPLICATE_DEPARTMENT", "Department code already exists");
        DepartmentJpaEntity dept = new DepartmentJpaEntity();
        dept.setCode(code); dept.setName(name);
        dept.setParent(parent(parentId, null)); dept.setManager(manager(managerId));
        dept.setIsActive(active == null || active);
        departmentRepository.saveAndFlush(dept);
        audit.write(actor, "DEPARTMENT_CREATED", "DEPARTMENT", dept.getId(),
                OrganizationAuditWriter.change(null, snapshot(dept)));
        return toDto(dept);
    }

    @Transactional
    public DepartmentDto patch(Long id, JsonNode body, Long actorId) {
        OrganizationInput.fields(body, "code", "name", "parentId", "managerId", "isActive");
        UserJpaEntity actor = policy.lockAndRequireAdmin(actorId);
        DepartmentJpaEntity dept = departmentRepository.findByIdForUpdate(id)
                .orElseThrow(() -> new EntityNotFoundException("Phòng ban", id));
        Map<String, Object> before = snapshot(dept);
        if (body.has("code")) {
            String code = OrganizationInput.text(body, "code", true, 50);
            departmentRepository.findByCode(code).filter(other -> !id.equals(other.getId())).ifPresent(other -> {
                throw new ConcurrencyConflictException("DUPLICATE_DEPARTMENT", "Department code already exists");
            });
            dept.setCode(code);
        }
        if (body.has("name")) dept.setName(OrganizationInput.text(body, "name", true, 150));
        if (body.has("parentId")) dept.setParent(parent(OrganizationInput.id(body, "parentId"), id));
        if (body.has("managerId")) dept.setManager(manager(OrganizationInput.id(body, "managerId")));
        if (body.has("isActive")) dept.setIsActive(OrganizationInput.bool(body, "isActive"));
        departmentRepository.saveAndFlush(dept);
        audit.write(actor, "DEPARTMENT_UPDATED", "DEPARTMENT", id,
                OrganizationAuditWriter.change(before, snapshot(dept)));
        return toDto(dept);
    }

    private DepartmentJpaEntity parent(Long id, Long childId) {
        if (id == null) return null;
        DepartmentJpaEntity found = departmentRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Phòng ban", id));
        Set<Long> seen = new HashSet<>();
        for (DepartmentJpaEntity cursor = found; cursor != null; cursor = cursor.getParent()) {
            if (!seen.add(cursor.getId()) || cursor.getId().equals(childId))
                throw new BusinessRuleException("DEPARTMENT_CYCLE", "Department hierarchy has a cycle");
        }
        return found;
    }

    private static Map<String, Object> snapshot(DepartmentJpaEntity dept) {
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("code", dept.getCode());
        state.put("name", dept.getName());
        state.put("isActive", dept.getIsActive());
        state.put("parentId", dept.getParent() == null ? null : dept.getParent().getId());
        state.put("managerId", dept.getManager() == null ? null : dept.getManager().getId());
        return state;
    }

    private UserJpaEntity manager(Long id) {
        if (id == null) return null;
        UserJpaEntity user = users.findById(id).orElseThrow(() -> new EntityNotFoundException("Người quản lý", id));
        if (!Boolean.TRUE.equals(user.getIsActive()))
            throw new BusinessRuleException("INVALID_MANAGER", "Manager must be active");
        return user;
    }

    private DepartmentDto toDto(DepartmentJpaEntity entity) {
        return DepartmentDto.builder()
                .id(String.valueOf(entity.getId()))
                .code(entity.getCode())
                .name(entity.getName())
                .parentId(entity.getParent() != null ? String.valueOf(entity.getParent().getId()) : null)
                .parentName(entity.getParent() != null ? entity.getParent().getName() : null)
                .managerId(entity.getManager() != null ? String.valueOf(entity.getManager().getId()) : null)
                .managerName(entity.getManager() != null ? entity.getManager().getFullName() : null)
                .isActive(entity.getIsActive())
                .build();
    }

}
