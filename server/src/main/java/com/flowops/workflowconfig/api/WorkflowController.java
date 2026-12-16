package com.flowops.workflowconfig.api;

import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.infrastructure.SecurityUtils;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.*;
import com.flowops.workflowconfig.api.dto.WorkflowVersionDetailDto;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import com.flowops.workflowconfig.api.dto.WorkflowSummaryDto;
import com.flowops.workflowconfig.application.WorkflowConfigService;
import com.flowops.workflowconfig.application.WorkflowPermissions;
import com.flowops.workflowconfig.domain.WorkflowKind;
import org.springframework.transaction.annotation.Transactional;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/workflows")
@Tag(name = "Workflows", description = "Quản lý danh mục và cấu hình quy trình")
public class WorkflowController {
    public WorkflowController(WorkflowConfigService workflowConfigService, WorkflowPermissions permissions) {
        this.workflowConfigService = workflowConfigService;
        this.permissions = permissions;
    }


    private final WorkflowConfigService workflowConfigService;
    private final WorkflowPermissions permissions;

    @GetMapping("/managed")
    public List<String> managed() {
        return permissions.managed(SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/{id}/stages")
    public List<WorkflowPermissions.Stage> stages(@PathVariable long id) {
        return permissions.stages(id, SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/stage-access")
    public List<WorkflowPermissions.StageAccess> stageAccess() {
        return permissions.stageAccess(SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/boards")
    public List<WorkflowPermissions.StageAccess> workflowBoards() {
        return permissions.workflowBoards(SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/{id}/stages/{step}/tasks")
    @org.springframework.transaction.annotation.Transactional(readOnly = true,
            isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public org.springframework.http.ResponseEntity<?> stageTasks(@PathVariable long id, @PathVariable String step,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) com.flowops.reporting.api.TableExport.Format format) {
        long actor = SecurityUtils.getRequiredCurrentUserId();
        if (format == null) return org.springframework.http.ResponseEntity.ok(permissions.stageTasks(id, step, actor, page, size));
        var rows = com.flowops.reporting.api.TableExport.allPages(index -> permissions.stageTasks(id, step, actor, index, 100));
        return com.flowops.reporting.api.TableExport.write(format, "workflow-tasks",
                com.flowops.reporting.api.TableExport.row("ID nhiệm vụ", "ID hồ sơ", "Tiêu đề", "Người xử lý", "Phân công", "Hạn"),
                rows.stream().map(row -> com.flowops.reporting.api.TableExport.row(row.id(), row.requestId(),
                        row.title(), row.assignee(), row.assignmentState(), row.dueAt())).toList());
    }

    @GetMapping("/{id}/permissions")
    public List<WorkflowPermissions.Grant> permissions(@PathVariable Long id) {
        return permissions.grants(id, SecurityUtils.getRequiredCurrentUserId());
    }

    @PutMapping("/{id}/permissions/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePermission(@PathVariable long id, @PathVariable long userId,
                                 @RequestParam(defaultValue = "") String stepKey, @RequestParam boolean grant) {
        permissions.change(id, userId, stepKey, grant, SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/available")
    @Operation(summary = "Lấy danh sách các quy trình đang có phiên bản PUBLISHED để nhân viên tạo hồ sơ")
    public ResponseEntity<List<WorkflowSummaryDto>> getAvailableWorkflows(@RequestParam(required = false) WorkflowKind kind) {
        return ResponseEntity.ok(workflowConfigService.getAvailableWorkflows(kind == null ? WorkflowKind.REQUEST : kind));
    }

    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Lấy tất cả danh mục quy trình (Dành cho Admin)")
    public ResponseEntity<PageResponse<WorkflowSummaryDto>> getAllWorkflows(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) WorkflowKind kind
    ) {
        return ResponseEntity.ok(workflowConfigService.getAllWorkflows(page, size, kind));
    }


    @GetMapping("/{id}")
    public WorkflowConfigService.DefinitionDetail getDefinition(@PathVariable Long id) {
        permissions.requireManager(SecurityUtils.getRequiredCurrentUserId(), id, false);
        return workflowConfigService.getDefinitionDetail(id);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @ResponseStatus(HttpStatus.CREATED)
    public WorkflowSummaryDto createDefinition(@Valid @RequestBody CreateDefinition command) {
        return workflowConfigService.createDefinition(command, SecurityUtils.getRequiredCurrentUserId());
    }

    @PatchMapping("/{id}")
    @Transactional
    public WorkflowSummaryDto updateDefinition(@PathVariable Long id, @Valid @RequestBody UpdateDefinition command) {
        permissions.requireManager(SecurityUtils.getRequiredCurrentUserId(), id, true);
        return workflowConfigService.updateDefinition(id, command);
    }

    @PostMapping("/{id}/versions")
    @Transactional
    @ResponseStatus(HttpStatus.CREATED)
    public WorkflowVersionDetailDto createDraft(@PathVariable Long id, @RequestBody(required = false) CreateVersion command) {
        permissions.requireManager(SecurityUtils.getRequiredCurrentUserId(), id, true);
        return workflowConfigService.createDraft(id, command == null ? new CreateVersion(null) : command,
                SecurityUtils.getRequiredCurrentUserId());
    }
}
