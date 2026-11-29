package com.flowops.workflowconfig.application;

import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.Violation;
import java.util.List;

public class WorkflowValidationException extends BusinessRuleException {
    private final List<Violation> violations;

    public WorkflowValidationException(List<Violation> violations) {
        super("WORKFLOW_VALIDATION_FAILED", "Dữ liệu quy trình không hợp lệ");
        this.violations = List.copyOf(violations);
    }

    public List<Violation> getViolations() {
        return violations;
    }
}
