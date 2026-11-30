package com.flowops.identity.application;

import com.flowops.identity.api.dto.CreateUserRequest;
import com.flowops.identity.api.dto.UpdateUserRequest;
import com.flowops.identity.api.dto.UserDto;
import com.flowops.identity.infrastructure.persistence.RoleJpaEntity;
import com.flowops.identity.infrastructure.persistence.SpringDataRoleRepository;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.organization.infrastructure.persistence.DepartmentJpaEntity;
import com.flowops.organization.infrastructure.persistence.SpringDataDepartmentRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.infrastructure.SecurityUtils;
import jakarta.persistence.EntityManager;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

@Service
public class UserService {

    private static final Set<String> ALLOWED_ROLES = Set.of("ROLE_EMPLOYEE", "ROLE_APPROVER", "ROLE_ADMIN");

    private final SpringDataUserRepository userRepository;
    private final SpringDataRoleRepository roleRepository;
    private final SpringDataDepartmentRepository departmentRepository;
    private final PasswordEncoder passwordEncoder;
    private final JdbcTemplate jdbcTemplate;
    private final EntityManager entityManager;

    public UserService(
            SpringDataUserRepository userRepository,
            SpringDataRoleRepository roleRepository,
            SpringDataDepartmentRepository departmentRepository,
            PasswordEncoder passwordEncoder,
            JdbcTemplate jdbcTemplate,
            EntityManager entityManager
    ) {
        this.userRepository = userRepository;
        this.roleRepository = roleRepository;
        this.departmentRepository = departmentRepository;
        this.passwordEncoder = passwordEncoder;
        this.jdbcTemplate = jdbcTemplate;
        this.entityManager = entityManager;
    }

    @Transactional(readOnly = true)
    public PageResponse<UserDto> getUsers(
            int page,
            int size,
            String search,
            Long departmentId,
            String role,
            Boolean isActive
    ) {
        Specification<UserJpaEntity> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (search != null && !search.isBlank()) {
                String pattern = "%" + search.trim().toLowerCase() + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("username")), pattern),
                        cb.like(cb.lower(root.get("fullName")), pattern),
                        cb.like(cb.lower(root.get("email")), pattern)
                ));
            }
            if (departmentId != null) {
                predicates.add(cb.equal(root.get("department").get("id"), departmentId));
            }
            if (isActive != null) {
                predicates.add(cb.equal(root.get("isActive"), isActive));
            }
            if (role != null && !role.isBlank()) {
                if (query != null) {
                    query.distinct(true);
                }
                Join<UserJpaEntity, RoleJpaEntity> roleJoin = root.join("roles");
                predicates.add(cb.equal(roleJoin.get("code"), role.trim()));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Page<UserJpaEntity> userPage = userRepository.findAll(
                spec,
                PageRequest.of(page, size, Sort.by(Sort.Direction.ASC, "id"))
        );

        return PageResponse.of(
                userPage.getContent().stream().map(this::toDto).collect(Collectors.toList()),
                userPage.getNumber(),
                userPage.getSize(),
                userPage.getTotalElements()
        );
    }

    @Transactional(readOnly = true)
    public UserDto getUser(Long id) {
        UserJpaEntity user = userRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", id));
        return toDto(user);
    }

    @Transactional
    public UserDto createUser(CreateUserRequest req) {
        String username = req.getUsername().trim();
        String email = req.getEmail().trim().toLowerCase();
        String fullName = req.getFullName().trim();

        if (userRepository.existsByUsername(username)) {
            throw new ConcurrencyConflictException("USERNAME_EXISTS", "Tên đăng nhập '" + username + "' đã tồn tại");
        }
        if (userRepository.existsByEmailIgnoreCase(email)) {
            throw new ConcurrencyConflictException("EMAIL_EXISTS", "Email '" + email + "' đã tồn tại trong hệ thống");
        }

        List<RoleJpaEntity> targetRoles = resolveRoles(req.getRoles());
        DepartmentJpaEntity department = resolveDepartment(req.getDepartmentId());
        UserJpaEntity manager = resolveManager(req.getManagerId(), null);

        UserJpaEntity user = new UserJpaEntity();
        user.setUsername(username);
        user.setEmail(email);
        user.setPasswordHash(passwordEncoder.encode(req.getPassword()));
        user.setFullName(fullName);
        user.setDepartment(department);
        user.setManager(manager);
        user.setIsActive(req.getIsActive() != null ? req.getIsActive() : true);
        user.setAuthVersion(0L);

        UserJpaEntity saved = userRepository.saveAndFlush(user);
        Long actorId = SecurityUtils.getCurrentUserId().orElse(saved.getId());
        replaceUserRoles(saved.getId(), targetRoles, actorId);
        entityManager.refresh(saved);

        return toDto(saved);
    }

    @Transactional
    public UserDto updateUser(Long id, UpdateUserRequest req) {
        UserJpaEntity user = userRepository.findByIdForUpdate(id)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", id));

        if (req.getLockVersion() != null && !req.getLockVersion().equals(user.getLockVersion())) {
            throw new ConcurrencyConflictException("CONCURRENT_MODIFICATION", "Dữ liệu người dùng đã bị thay đổi bởi người khác. Vui lòng tải lại.");
        }

        String email = req.getEmail().trim().toLowerCase();
        userRepository.findByEmailIgnoreCase(email).ifPresent(existing -> {
            if (!existing.getId().equals(id)) {
                throw new ConcurrencyConflictException("EMAIL_EXISTS", "Email '" + email + "' đã được sử dụng bởi tài khoản khác");
            }
        });

        List<RoleJpaEntity> targetRoles = resolveRoles(req.getRoles());
        Set<String> newRoleCodes = targetRoles.stream().map(RoleJpaEntity::getCode).collect(Collectors.toSet());
        Set<String> oldRoleCodes = user.getRoles().stream().map(RoleJpaEntity::getCode).collect(Collectors.toSet());

        boolean hadAdmin = oldRoleCodes.contains("ROLE_ADMIN");
        boolean willHaveAdmin = newRoleCodes.contains("ROLE_ADMIN");
        if (hadAdmin && !willHaveAdmin && Boolean.TRUE.equals(user.getIsActive())) {
            if (userRepository.countOtherActiveAdmins(id) == 0) {
                throw new BusinessRuleException("LAST_ADMIN", "Không thể gỡ quyền Admin của quản trị viên cuối cùng");
            }
        }

        DepartmentJpaEntity department = resolveDepartment(req.getDepartmentId());
        UserJpaEntity manager = resolveManager(req.getManagerId(), id);

        user.setEmail(email);
        user.setFullName(req.getFullName().trim());
        user.setDepartment(department);
        user.setManager(manager);

        if (!oldRoleCodes.equals(newRoleCodes)) {
            user.setAuthVersion(user.getAuthVersion() + 1);
        }

        userRepository.saveAndFlush(user);

        if (!oldRoleCodes.equals(newRoleCodes)) {
            Long actorId = SecurityUtils.getCurrentUserId().orElse(id);
            replaceUserRoles(id, targetRoles, actorId);
            entityManager.refresh(user);
        }

        return toDto(user);
    }

    @Transactional
    public UserDto updateUserStatus(Long id, boolean isActive) {
        UserJpaEntity user = userRepository.findByIdForUpdate(id)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", id));

        boolean isAdmin = user.getRoles().stream().anyMatch(r -> "ROLE_ADMIN".equals(r.getCode()));
        if (!isActive && isAdmin && Boolean.TRUE.equals(user.getIsActive())) {
            if (userRepository.countOtherActiveAdmins(id) == 0) {
                throw new BusinessRuleException("LAST_ADMIN", "Không thể vô hiệu hóa tài khoản Admin cuối cùng");
            }
        }

        if (!Boolean.valueOf(isActive).equals(user.getIsActive())) {
            user.setIsActive(isActive);
            if (!isActive) {
                user.setAuthVersion(user.getAuthVersion() + 1);
            }
            userRepository.saveAndFlush(user);
        }

        return toDto(user);
    }

    private List<RoleJpaEntity> resolveRoles(List<String> roleCodes) {
        if (roleCodes == null || roleCodes.isEmpty()) {
            throw new BusinessRuleException("INVALID_ROLE", "Người dùng phải có ít nhất một vai trò");
        }
        Set<String> uniqueCodes = new LinkedHashSet<>();
        for (String code : roleCodes) {
            if (code == null || !ALLOWED_ROLES.contains(code.trim())) {
                throw new BusinessRuleException("INVALID_ROLE", "Vai trò không hợp lệ: " + code + ". Chỉ cho phép ROLE_EMPLOYEE, ROLE_APPROVER, ROLE_ADMIN");
            }
            uniqueCodes.add(code.trim());
        }
        List<RoleJpaEntity> roles = new ArrayList<>();
        for (String code : uniqueCodes) {
            RoleJpaEntity role = roleRepository.findByCode(code)
                    .orElseThrow(() -> new BusinessRuleException("INVALID_ROLE", "Không tìm thấy vai trò: " + code));
            roles.add(role);
        }
        return roles;
    }

    private DepartmentJpaEntity resolveDepartment(Long departmentId) {
        if (departmentId == null) return null;
        return departmentRepository.findById(departmentId)
                .orElseThrow(() -> new EntityNotFoundException("Phòng ban", departmentId));
    }

    private UserJpaEntity resolveManager(Long managerId, Long selfId) {
        if (managerId == null) return null;
        if (selfId != null && managerId.equals(selfId)) {
            throw new BusinessRuleException("INVALID_MANAGER", "Người dùng không thể là quản lý trực tiếp của chính mình");
        }
        UserJpaEntity manager = userRepository.findById(managerId)
                .orElseThrow(() -> new EntityNotFoundException("Người quản lý", managerId));
        if (!Boolean.TRUE.equals(manager.getIsActive())) {
            throw new BusinessRuleException("INVALID_MANAGER", "Người quản lý được chọn đang bị vô hiệu hóa");
        }
        // Check manager hierarchy cycle
        if (selfId != null) {
            Set<Long> visited = new HashSet<>();
            visited.add(selfId);
            UserJpaEntity cursor = manager;
            while (cursor != null) {
                if (!visited.add(cursor.getId())) {
                    throw new BusinessRuleException("MANAGER_CYCLE", "Phát hiện chu trình quản lý trực tiếp không hợp lệ");
                }
                cursor = cursor.getManager();
            }
        }
        return manager;
    }

    private void replaceUserRoles(Long userId, List<RoleJpaEntity> roles, Long assignedBy) {
        jdbcTemplate.update("DELETE FROM user_roles WHERE user_id = ?", userId);
        for (RoleJpaEntity role : roles) {
            jdbcTemplate.update(
                    "INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES (?, ?, ?)",
                    userId, role.getId(), assignedBy
            );
        }
    }

    private UserDto toDto(UserJpaEntity entity) {
        return UserDto.builder()
                .id(String.valueOf(entity.getId()))
                .username(entity.getUsername())
                .email(entity.getEmail())
                .fullName(entity.getFullName())
                .departmentId(entity.getDepartment() != null ? String.valueOf(entity.getDepartment().getId()) : null)
                .departmentName(entity.getDepartment() != null ? entity.getDepartment().getName() : null)
                .managerId(entity.getManager() != null ? String.valueOf(entity.getManager().getId()) : null)
                .managerName(entity.getManager() != null ? entity.getManager().getFullName() : null)
                .isActive(entity.getIsActive())
                .roles(entity.getRoles().stream().map(RoleJpaEntity::getCode).sorted().collect(Collectors.toList()))
                .lockVersion(entity.getLockVersion())
                .createdAt(entity.getCreatedAt())
                .build();
    }
}
