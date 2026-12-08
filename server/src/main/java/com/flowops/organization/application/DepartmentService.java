package com.flowops.organization.application;

import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.organization.api.dto.CreateDepartmentRequest;
import com.flowops.organization.api.dto.DepartmentDto;
import com.flowops.organization.api.dto.UpdateDepartmentRequest;
import com.flowops.organization.infrastructure.persistence.DepartmentJpaEntity;
import com.flowops.organization.infrastructure.persistence.SpringDataDepartmentRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class DepartmentService {

    private final SpringDataDepartmentRepository departmentRepository;
    private final SpringDataUserRepository userRepository;

    public DepartmentService(
            SpringDataDepartmentRepository departmentRepository,
            SpringDataUserRepository userRepository
    ) {
        this.departmentRepository = departmentRepository;
        this.userRepository = userRepository;
    }

    @Transactional(readOnly = true)
    public PageResponse<DepartmentDto> getDepartments(int page, int size, String search, Boolean isActive) {
        Specification<DepartmentJpaEntity> spec = (root, query, cb) -> {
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

        Page<DepartmentJpaEntity> deptPage = departmentRepository.findAll(
                spec,
                PageRequest.of(page, size, Sort.by(Sort.Direction.ASC, "id"))
        );

        return PageResponse.of(
                deptPage.getContent().stream().map(this::toDto).collect(Collectors.toList()),
                deptPage.getNumber(),
                deptPage.getSize(),
                deptPage.getTotalElements()
        );
    }

    @Transactional(readOnly = true)
    public DepartmentDto getDepartment(Long id) {
        DepartmentJpaEntity dept = departmentRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Phòng ban", id));
        return toDto(dept);
    }

    @Transactional
    public DepartmentDto createDepartment(CreateDepartmentRequest req) {
        String code = req.getCode().trim().toUpperCase();
        String name = req.getName().trim();

        if (departmentRepository.existsByCodeIgnoreCase(code)) {
            throw new ConcurrencyConflictException("DEPARTMENT_CODE_EXISTS", "Mã phòng ban '" + code + "' đã tồn tại");
        }

        DepartmentJpaEntity parent = resolveParent(req.getParentId(), null);
        UserJpaEntity manager = resolveManager(req.getManagerId());

        DepartmentJpaEntity entity = new DepartmentJpaEntity();
        entity.setCode(code);
        entity.setName(name);
        entity.setParent(parent);
        entity.setManager(manager);
        entity.setIsActive(req.getIsActive() != null ? req.getIsActive() : true);

        return toDto(departmentRepository.save(entity));
    }

    @Transactional
    public DepartmentDto updateDepartment(Long id, UpdateDepartmentRequest req) {
        DepartmentJpaEntity entity = departmentRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Phòng ban", id));

        String code = req.getCode().trim().toUpperCase();
        departmentRepository.findByCodeIgnoreCase(code).ifPresent(existing -> {
            if (!existing.getId().equals(id)) {
                throw new ConcurrencyConflictException("DEPARTMENT_CODE_EXISTS", "Mã phòng ban '" + code + "' đã tồn tại");
            }
        });

        DepartmentJpaEntity parent = resolveParent(req.getParentId(), id);
        UserJpaEntity manager = resolveManager(req.getManagerId());

        entity.setCode(code);
        entity.setName(req.getName().trim());
        entity.setParent(parent);
        entity.setManager(manager);

        return toDto(departmentRepository.save(entity));
    }

    @Transactional
    public DepartmentDto updateDepartmentStatus(Long id, boolean isActive) {
        DepartmentJpaEntity entity = departmentRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Phòng ban", id));
        entity.setIsActive(isActive);
        return toDto(departmentRepository.save(entity));
    }

    private DepartmentJpaEntity resolveParent(Long parentId, Long selfId) {
        if (parentId == null) return null;
        if (selfId != null && parentId.equals(selfId)) {
            throw new BusinessRuleException("DEPARTMENT_CYCLE", "Phòng ban không thể là phòng ban cha của chính nó");
        }
        DepartmentJpaEntity parent = departmentRepository.findById(parentId)
                .orElseThrow(() -> new EntityNotFoundException("Phòng ban cha", parentId));

        if (selfId != null) {
            Set<Long> visited = new HashSet<>();
            visited.add(selfId);
            DepartmentJpaEntity cursor = parent;
            while (cursor != null) {
                if (!visited.add(cursor.getId())) {
                    throw new BusinessRuleException("DEPARTMENT_CYCLE", "Phát hiện chu trình phân cấp phòng ban không hợp lệ");
                }
                cursor = cursor.getParent();
            }
        }
        return parent;
    }

    private UserJpaEntity resolveManager(Long managerId) {
        if (managerId == null) return null;
        UserJpaEntity manager = userRepository.findById(managerId)
                .orElseThrow(() -> new EntityNotFoundException("Trưởng bộ phận", managerId));
        if (!Boolean.TRUE.equals(manager.getIsActive())) {
            throw new BusinessRuleException("INVALID_MANAGER", "Trưởng bộ phận được chọn đang bị vô hiệu hóa");
        }
        return manager;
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
