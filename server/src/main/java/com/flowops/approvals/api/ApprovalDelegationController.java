package com.flowops.approvals.api;

import com.flowops.approvals.application.ApprovalDelegations;
import com.flowops.shared.infrastructure.SecurityUtils;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/approval-delegations")
public class ApprovalDelegationController {
    private final ApprovalDelegations delegations;
    public ApprovalDelegationController(ApprovalDelegations delegations) { this.delegations = delegations; }

    @GetMapping
    public List<ApprovalDelegations.Delegation> list() {
        return delegations.list(SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/options")
    public ApprovalDelegations.Options options() {
        return delegations.options(SecurityUtils.getRequiredCurrentUserId());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, String> create(@Valid @RequestBody ApprovalDelegations.Command command) {
        return Map.of("id", delegations.schedule(command, SecurityUtils.getRequiredCurrentUserId()));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@PathVariable long id) {
        delegations.revoke(id, SecurityUtils.getRequiredCurrentUserId());
    }
}
