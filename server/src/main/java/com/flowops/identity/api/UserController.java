package com.flowops.identity.api;

import com.flowops.identity.api.dto.UserDto;
import com.flowops.identity.application.UserService;
import com.flowops.identity.application.UserCommandService;
import com.flowops.shared.infrastructure.SecurityUtils;
import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.shared.application.dto.PageResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/users")
@Tag(name = "Users", description = "Quản lý danh sách người dùng và phân quyền")
public class UserController {
    public UserController(UserService userService, UserCommandService commands) {
        this.userService = userService;
        this.commands = commands;
    }


    private final UserService userService;
    private final UserCommandService commands;

    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Lấy danh sách người dùng có phân trang")
    public ResponseEntity<PageResponse<UserDto>> getUsers(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Long departmentId,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) Boolean isActive
    ) {
        return ResponseEntity.ok(userService.getUsers(page, size, search, role, isActive, departmentId));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    public UserDto getUser(@PathVariable Long id) {
        return userService.getUser(id);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Tạo tài khoản với mật khẩu ban đầu và vai trò")
    public ResponseEntity<UserDto> create(@RequestBody JsonNode body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(commands.create(body, SecurityUtils.getRequiredCurrentUserId()));
    }

    @PatchMapping("/{id}")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Cập nhật tài khoản theo lockVersion")
    public ResponseEntity<UserDto> patch(@PathVariable Long id, @RequestBody JsonNode body) {
        return ResponseEntity.ok(commands.patch(id, body, SecurityUtils.getRequiredCurrentUserId()));
    }

}
