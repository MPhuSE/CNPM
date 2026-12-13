package com.flowops.organization.api;

import com.flowops.organization.api.dto.ApprovalGroupDto;
import com.flowops.organization.application.ApprovalGroupService;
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
@RequestMapping("/api/v1/approval-groups")
@Tag(name = "Approval Groups", description = "Quản lý nhóm phê duyệt độc lập (Finance, Accounting, IT)")
public class ApprovalGroupController {
    public ApprovalGroupController(ApprovalGroupService approvalGroupService) {
        this.approvalGroupService = approvalGroupService;
    }


    private final ApprovalGroupService approvalGroupService;

    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Lấy danh sách nhóm phê duyệt")
    public ResponseEntity<PageResponse<ApprovalGroupDto>> getApprovalGroups(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Boolean isActive
    ) {
        return ResponseEntity.ok(approvalGroupService.getApprovalGroups(page, size, search, isActive));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    public ApprovalGroupDto getApprovalGroup(@PathVariable Long id) {
        return approvalGroupService.getApprovalGroup(id);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Tạo nhóm duyệt")
    public ResponseEntity<ApprovalGroupDto> create(@RequestBody JsonNode body) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(approvalGroupService.create(body, SecurityUtils.getRequiredCurrentUserId()));
    }

    @PatchMapping("/{id}")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Cập nhật nhóm duyệt và thay thế thành viên")
    public ResponseEntity<ApprovalGroupDto> patch(@PathVariable Long id, @RequestBody JsonNode body) {
        return ResponseEntity.ok(approvalGroupService.patch(id, body, SecurityUtils.getRequiredCurrentUserId()));
    }

}
