package com.flowops.workflowconfig.api;

import com.flowops.shared.infrastructure.SecurityUtils;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.*;
import jakarta.validation.Valid;
import java.util.List;
import com.flowops.workflowconfig.api.dto.WorkflowVersionDetailDto;
import com.flowops.workflowconfig.application.WorkflowConfigService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/workflow-versions")
@Tag(name = "Workflow Versions", description = "Quản lý chi tiết phiên bản quy trình, xuất bản và lưu trữ")
public class WorkflowVersionController {
    public WorkflowVersionController(WorkflowConfigService workflowConfigService) {
        this.workflowConfigService = workflowConfigService;
    }


    private final WorkflowConfigService workflowConfigService;

    @GetMapping("/{id}")
    @Operation(summary = "Xem chi tiết một phiên bản quy trình")
    public ResponseEntity<WorkflowVersionDetailDto> getVersionDetail(@PathVariable Long id) {
        return ResponseEntity.ok(workflowConfigService.getVersionDetail(id));
    }

    @PostMapping("/{id}/publish")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Xuất bản phiên bản quy trình (Publish DRAFT -> PUBLISHED)")
    public ResponseEntity<Void> publishVersion(@PathVariable Long id,
            @Valid @RequestBody(required = false) VersionCommand command) {
        Long adminUserId = SecurityUtils.getRequiredCurrentUserId();
        workflowConfigService.publishVersion(id, command == null ? null : command.lockVersion(), adminUserId);
        return ResponseEntity.ok().build();
    }


    @PatchMapping("/{id}")
    public WorkflowVersionDetailDto updateDraft(@PathVariable Long id, @Valid @RequestBody Draft command) {
        return workflowConfigService.updateDraft(id, command);
    }

    @PostMapping("/{id}/validate")
    public List<Violation> validateDraft(@PathVariable Long id, @Valid @RequestBody VersionCommand command) {
        return workflowConfigService.validateDraft(id, command.lockVersion());
    }

    @PostMapping("/{id}/archive")
    public ResponseEntity<Void> archiveVersion(@PathVariable Long id, @Valid @RequestBody VersionCommand command) {
        workflowConfigService.archiveVersion(id, command.lockVersion(), SecurityUtils.getRequiredCurrentUserId());
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteDraft(@PathVariable Long id, @RequestParam Long lockVersion) {
        workflowConfigService.deleteDraft(id, lockVersion);
        return ResponseEntity.noContent().build();
    }
}
