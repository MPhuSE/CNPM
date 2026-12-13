package com.flowops.organization.api;

import com.flowops.organization.api.dto.DepartmentDto;
import com.flowops.organization.application.DepartmentService;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.infrastructure.SecurityUtils;
import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/departments")
@Tag(name = "Departments", description = "Quản lý cơ cấu tổ chức và phòng ban")
public class DepartmentController {
    public DepartmentController(DepartmentService departmentService) {
        this.departmentService = departmentService;
    }


    private final DepartmentService departmentService;

    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Lấy danh sách phòng ban")
    public ResponseEntity<PageResponse<DepartmentDto>> getDepartments(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Boolean isActive
    ) {
        return ResponseEntity.ok(departmentService.getDepartments(page, size, search, isActive));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Tạo phòng ban")
    public ResponseEntity<DepartmentDto> create(@RequestBody JsonNode body) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(departmentService.create(body, SecurityUtils.getRequiredCurrentUserId()));
    }

    @PatchMapping("/{id}")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Cập nhật phòng ban")
    public ResponseEntity<DepartmentDto> patch(@PathVariable Long id, @RequestBody JsonNode body) {
        return ResponseEntity.ok(departmentService.patch(id, body, SecurityUtils.getRequiredCurrentUserId()));
    }

}
