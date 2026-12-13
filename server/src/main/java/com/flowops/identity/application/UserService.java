package com.flowops.identity.application;

import com.flowops.identity.api.dto.UserDto;
import com.flowops.identity.infrastructure.persistence.RoleJpaEntity;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.organization.application.OrganizationInputException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.stream.Collectors;

@Service
public class UserService {
    public UserService(SpringDataUserRepository userRepository) {
        this.userRepository = userRepository;
    }


    private final SpringDataUserRepository userRepository;

    @Transactional(readOnly = true)
    public PageResponse<UserDto> getUsers(int page, int size, String search, String role, Boolean isActive, Long departmentId) {
        // Kiểm tra tham số phân trang và giới hạn kích thước mỗi trang.
        if (page < 0 || size < 1 || size > 100) throw new OrganizationInputException("Invalid page or size");
        if (role != null && !java.util.Set.of("ROLE_ADMIN", "ROLE_EMPLOYEE", "ROLE_APPROVER").contains(role))
            throw new OrganizationInputException("Invalid role");

        // Khởi tạo điều kiện truy vấn mặc định, tương đương WHERE TRUE
        Specification<UserJpaEntity> filter = (root, query, cb) -> cb.conjunction();

        // Tìm kiếm theo username, email hoặc fullName,
        // không phân biệt chữ hoa và chữ thường.
        if (search != null && !search.isBlank()) {
            String term = "%" + search.trim().toLowerCase(java.util.Locale.ROOT) + "%";
            filter = filter.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.get("username")), term),
                    cb.like(cb.lower(root.get("email")), term),
                    cb.like(cb.lower(root.get("fullName")), term)));
        }

        // JOIN với roles để lọc người dùng theo vai trò.
        // DISTINCT tránh kết quả trùng lặp do quan hệ ManyToMany.
        if (role != null) filter = filter.and((root, query, cb) -> {
            query.distinct(true);
            return cb.equal(root.join("roles").get("code"), role);
        });

        // Lọc theo trạng thái hoạt động nếu được cung cấp
        if (isActive != null) filter = filter.and((root, query, cb) -> cb.equal(root.get("isActive"), isActive));
        if (departmentId != null)
            filter = filter.and((root, query, cb) -> cb.equal(root.get("department").get("id"), departmentId));

        // Thực thi truy vấn với các điều kiện lọc động và phân trang
        Page<UserJpaEntity> userPage = userRepository.findAll(filter, PageRequest.of(page, size, Sort.by("id")));

        // Chuyển Entity sang DTO và đóng gói thông tin phân trang
        return PageResponse.of(
                userPage.getContent().stream().map(this::toDto).collect(Collectors.toList()),
                userPage.getNumber(),
                userPage.getSize(),
                userPage.getTotalElements()
        );
    }

    @Transactional(readOnly = true)
    public UserDto getUser(Long id) {
        return userRepository.findById(id).map(this::toDto)
                .orElseThrow(() -> new com.flowops.shared.domain.EntityNotFoundException("Người dùng", id));
    }

    public UserDto toDto(UserJpaEntity entity) {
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
                .roles(entity.getRoles().stream().map(RoleJpaEntity::getCode).collect(Collectors.toList()))
                .lockVersion(entity.getLockVersion())
                .createdAt(entity.getCreatedAt())
                .build();
    }

}
