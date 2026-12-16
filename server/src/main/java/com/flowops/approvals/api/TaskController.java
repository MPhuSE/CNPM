package com.flowops.approvals.api;

import com.flowops.approvals.api.dto.*;
import com.flowops.approvals.application.TaskService;
import com.flowops.approvals.domain.AssignmentState;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.infrastructure.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/tasks")
@Tag(name = "Tasks", description = "Quản lý hộp thư duyệt (Inbox), nhận việc (Claim) và quyết định phê duyệt")
public class TaskController {
    public TaskController(TaskService taskService) {
        this.taskService = taskService;
    }


    private final TaskService taskService;

    @GetMapping
    @Operation(summary = "Lấy danh sách nhiệm vụ phê duyệt (scope=mine hoặc scope=group)")
    public ResponseEntity<PageResponse<TaskSummaryDto>> getTasks(
            @RequestParam(defaultValue = "mine") String scope,
            @RequestParam(required = false) AssignmentState assignmentState,
            @RequestParam(required = false) Boolean overdue,
            @RequestParam(required = false) com.flowops.workflowconfig.domain.WorkflowKind kind,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        Long callerId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(taskService.getTasks(scope, assignmentState, overdue, callerId, page, size, kind));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Xem chi tiết một nhiệm vụ duyệt")
    public ResponseEntity<TaskDetailDto> getTaskDetail(@PathVariable Long id) {
        Long callerId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(taskService.getTaskDetail(id, callerId));
    }

    @PostMapping("/{id}/claim")
    @Operation(summary = "Nhận việc từ nhiệm vụ nhóm (GROUP_OPEN -> ASSIGNED)")
    public ResponseEntity<TaskDetailDto> claimTask(
            @PathVariable Long id,
            @RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody ClaimTaskRequest req
    ) {
        Long callerId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(taskService.claimTask(id, req, callerId, key));
    }

    @PostMapping("/{id}/decisions")
    @Operation(summary = "Thực hiện quyết định phê duyệt (APPROVE, REJECT, REQUEST_CHANGES)")
    public ResponseEntity<Void> decideTask(
            @PathVariable Long id,
            @RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody DecisionTaskRequest req
    ) {
        Long callerId = SecurityUtils.getRequiredCurrentUserId();
        taskService.decideTask(id, req, callerId, key);
        return ResponseEntity.ok().build();
    }

    @PutMapping("/{id}/work-items/{number}")
    public ResponseEntity<Void> updateWorkItem(@PathVariable long id, @PathVariable int number,
            @RequestHeader("Idempotency-Key") UUID key, @Valid @RequestBody TaskService.WorkItemCommand command) {
        taskService.updateWorkItem(id, number, command, SecurityUtils.getRequiredCurrentUserId(), key);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/return-previous-stage")
    public TaskService.ReturnedStage returnPreviousStage(@PathVariable long id,
            @RequestHeader("Idempotency-Key") UUID key, @Valid @RequestBody TaskService.ReturnStageCommand command) {
        return taskService.returnPreviousStage(id, command, SecurityUtils.getRequiredCurrentUserId(), key);
    }

    @GetMapping("/{id}/work-item-candidates")
    public java.util.List<TaskService.WorkItemCandidate> workItemCandidates(@PathVariable long id) {
        return taskService.workItemCandidates(id, SecurityUtils.getRequiredCurrentUserId());
    }

    @PutMapping("/{id}/work-items/{number}/assignee")
    public ResponseEntity<Void> assignWorkItem(@PathVariable long id, @PathVariable int number,
            @RequestHeader("Idempotency-Key") UUID key, @Valid @RequestBody TaskService.WorkItemAssignment command) {
        taskService.assignWorkItem(id, number, command, SecurityUtils.getRequiredCurrentUserId(), key);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/eligible-assignees")
    public ResponseEntity<EligibleAssigneesResponseDto> getEligibleAssignees(@PathVariable Long id) {
        return ResponseEntity.ok(taskService.getEligibleAssignees(id, SecurityUtils.getRequiredCurrentUserId()));
    }

    @PostMapping("/{id}/reassign")
    @Operation(summary = "Phân công lại người duyệt (Dành cho Admin)")
    public ResponseEntity<Void> reassignTask(
            @PathVariable Long id,
            @RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody ReassignTaskRequest req
    ) {
        Long adminId = SecurityUtils.getRequiredCurrentUserId();
        taskService.reassignTask(id, req, adminId, key);
        return ResponseEntity.ok().build();
    }

}
