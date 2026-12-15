package com.flowops.workflowconfig.api;

import com.flowops.shared.infrastructure.SecurityUtils;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.*;
import jakarta.validation.Valid;
import java.util.List;
import com.flowops.workflowconfig.api.dto.WorkflowVersionDetailDto;
import com.flowops.workflowconfig.application.WorkflowConfigService;
import com.flowops.workflowconfig.application.WorkflowPermissions;
import org.springframework.transaction.annotation.Transactional;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/workflow-versions")
@Tag(name = "Workflow Versions", description = "Quản lý chi tiết phiên bản quy trình, xuất bản và lưu trữ")
public class WorkflowVersionController {
    public WorkflowVersionController(WorkflowConfigService workflowConfigService, WorkflowPermissions permissions) {
        this.workflowConfigService = workflowConfigService;
        this.permissions = permissions;
    }


    private final WorkflowConfigService workflowConfigService;
    private final WorkflowPermissions permissions;

    @GetMapping("/{id}")
    @Operation(summary = "Xem chi tiết một phiên bản quy trình")
    public ResponseEntity<WorkflowVersionDetailDto> getVersionDetail(@PathVariable Long id) {
        permissions.requireVersionManager(SecurityUtils.getRequiredCurrentUserId(), id, false);
        return ResponseEntity.ok(workflowConfigService.getVersionDetail(id));
    }

    @PostMapping("/{id}/publish")
    @Transactional
    @Operation(summary = "Xuất bản phiên bản quy trình (Publish DRAFT -> PUBLISHED)")
    public ResponseEntity<Void> publishVersion(@PathVariable Long id,
            @Valid @RequestBody(required = false) VersionCommand command) {
        Long adminUserId = SecurityUtils.getRequiredCurrentUserId();
        permissions.requireVersionManager(adminUserId, id, true);
        workflowConfigService.publishVersion(id, command == null ? null : command.lockVersion(), adminUserId);
        return ResponseEntity.ok().build();
    }


    @PatchMapping("/{id}")
    @Transactional
    public WorkflowVersionDetailDto updateDraft(@PathVariable Long id, @Valid @RequestBody Draft command) {
        long actor = SecurityUtils.getRequiredCurrentUserId();
        permissions.requireVersionManager(actor, id, true);
        if (command.handoff() != null && command.handoff().targetVersionId() != null) {
            permissions.requireVersionManager(actor, command.handoff().targetVersionId(), false);
        }
        return workflowConfigService.updateDraft(id, command);
    }

    @PostMapping("/{id}/validate")
    @Transactional
    public List<Violation> validateDraft(@PathVariable Long id, @Valid @RequestBody VersionCommand command) {
        permissions.requireVersionManager(SecurityUtils.getRequiredCurrentUserId(), id, true);
        return workflowConfigService.validateDraft(id, command.lockVersion());
    }

    @PostMapping("/{id}/archive")
    @Transactional
    public ResponseEntity<Void> archiveVersion(@PathVariable Long id, @Valid @RequestBody VersionCommand command) {
        permissions.requireVersionManager(SecurityUtils.getRequiredCurrentUserId(), id, true);
        workflowConfigService.archiveVersion(id, command.lockVersion(), SecurityUtils.getRequiredCurrentUserId());
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<Void> deleteDraft(@PathVariable Long id, @RequestParam Long lockVersion) {
        permissions.requireVersionManager(SecurityUtils.getRequiredCurrentUserId(), id, true);
        workflowConfigService.deleteDraft(id, lockVersion);
        return ResponseEntity.noContent().build();
    }
}
