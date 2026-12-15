package com.flowops.workflowruntime.api;

import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.infrastructure.SecurityUtils;
import com.flowops.workflowruntime.application.WorkflowHandoffs;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1")
public class WorkflowHandoffController {
    private final WorkflowHandoffs handoffs;

    public WorkflowHandoffController(WorkflowHandoffs handoffs) {
        this.handoffs = handoffs;
    }

    @PostMapping("/workflows/work-items")
    @ResponseStatus(HttpStatus.CREATED)
    public WorkflowHandoffs.Started start(@Valid @RequestBody WorkflowHandoffs.StartCommand command,
                                          @RequestHeader("Idempotency-Key") UUID key) {
        return handoffs.start(command, SecurityUtils.getRequiredCurrentUserId(), key);
    }

    @GetMapping("/bpm/handoffs")
    public PageResponse<WorkflowHandoffs.Handoff> history(@RequestParam(defaultValue = "0") int page,
                                                          @RequestParam(defaultValue = "20") int size) {
        return handoffs.history(SecurityUtils.getRequiredCurrentUserId(), page, size);
    }

    @PostMapping("/bpm/handoffs/{sourceId}/retry")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void retry(@PathVariable long sourceId) {
        handoffs.retry(sourceId, SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/requests/{id}/handoff")
    public ResponseEntity<WorkflowHandoffs.Handoff> forRequest(@PathVariable long id) {
        var handoff = handoffs.forRequest(id, SecurityUtils.getRequiredCurrentUserId());
        return handoff == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(handoff);
    }
}
