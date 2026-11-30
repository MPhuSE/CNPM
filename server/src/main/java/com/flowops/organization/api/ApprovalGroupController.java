package com.flowops.organization.api;

import com.flowops.identity.api.dto.UpdateStatusRequest;
import com.flowops.organization.api.dto.AddGroupMemberRequest;
import com.flowops.organization.api.dto.ApprovalGroupDto;
import com.flowops.organization.api.dto.CreateApprovalGroupRequest;
import com.flowops.organization.api.dto.UpdateApprovalGroupRequest;
import com.flowops.organization.application.ApprovalGroupService;
import com.flowops.shared.application.dto.PageResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/approval-groups")
@Tag(name = "Approval Groups", description = "Quản lý nhóm phê duyệt độc lập (Finance, Accounting, IT)")
public class ApprovalGroupController {

    private final ApprovalGroupService approvalGroupService;

    public ApprovalGroupController(ApprovalGroupService approvalGroupService) {
        this.approvalGroupService = approvalGroupService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Lấy danh sách nhóm phê duyệt có tìm kiếm và phân trang")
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
    @Operation(summary = "Lấy chi tiết nhóm phê duyệt")
    public ResponseEntity<ApprovalGroupDto> getApprovalGroup(@PathVariable Long id) {
        return ResponseEntity.ok(approvalGroupService.getApprovalGroup(id));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Tạo nhóm phê duyệt mới")
    public ResponseEntity<ApprovalGroupDto> createApprovalGroup(@Valid @RequestBody CreateApprovalGroupRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(approvalGroupService.createApprovalGroup(request));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Cập nhật thông tin nhóm phê duyệt")
    public ResponseEntity<ApprovalGroupDto> updateApprovalGroup(
            @PathVariable Long id,
            @Valid @RequestBody UpdateApprovalGroupRequest request
    ) {
        return ResponseEntity.ok(approvalGroupService.updateApprovalGroup(id, request));
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Kích hoạt hoặc vô hiệu hóa nhóm phê duyệt")
    public ResponseEntity<ApprovalGroupDto> updateApprovalGroupStatus(
            @PathVariable Long id,
            @Valid @RequestBody UpdateStatusRequest request
    ) {
        return ResponseEntity.ok(approvalGroupService.updateApprovalGroupStatus(id, request.getIsActive()));
    }

    @GetMapping("/{id}/members")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Lấy danh sách thành viên của nhóm phê duyệt")
    public ResponseEntity<List<ApprovalGroupDto.MemberSummaryDto>> getMembers(@PathVariable Long id) {
        return ResponseEntity.ok(approvalGroupService.getMembers(id));
    }

    @PostMapping("/{id}/members")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Thêm thành viên vào nhóm phê duyệt")
    public ResponseEntity<ApprovalGroupDto> addMember(
            @PathVariable Long id,
            @Valid @RequestBody AddGroupMemberRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(approvalGroupService.addMember(id, request.getUserId()));
    }

    @DeleteMapping("/{id}/members/{userId}")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Xóa thành viên khỏi nhóm phê duyệt")
    public ResponseEntity<ApprovalGroupDto> removeMember(
            @PathVariable Long id,
            @PathVariable Long userId
    ) {
        return ResponseEntity.ok(approvalGroupService.removeMember(id, userId));
    }
}
