package com.flowops.workflowruntime.api;

import com.flowops.shared.infrastructure.SecurityUtils;
import com.flowops.workflowruntime.application.WorkflowWebhooks;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/bpm/webhooks")
public class WorkflowWebhookController {
    private final WorkflowWebhooks webhooks;

    public WorkflowWebhookController(WorkflowWebhooks webhooks) { this.webhooks = webhooks; }

    @GetMapping
    public List<WorkflowWebhooks.Endpoint> list() {
        return webhooks.endpoints(SecurityUtils.getRequiredCurrentUserId());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public WorkflowWebhooks.Created create(@Valid @RequestBody WorkflowWebhooks.Registration command) {
        return webhooks.register(command, SecurityUtils.getRequiredCurrentUserId());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disable(@PathVariable long id) {
        webhooks.disable(id, SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/{id}/attempts")
    public List<WorkflowWebhooks.Attempt> attempts(@PathVariable long id, @RequestParam(defaultValue = "0") int page) {
        return webhooks.history(id, SecurityUtils.getRequiredCurrentUserId(), page);
    }
}
