package com.flowops.approvals.api.dto;

import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.DecimalMax;
import com.flowops.approvals.domain.TaskAction;
import jakarta.validation.constraints.NotNull;
import com.flowops.workflowruntime.application.ExecutionRuntime.WorkCompletion;

public class DecisionTaskRequest {
    @NotNull(message = "action không được để trống")
    private TaskAction action;

    private String reason;
    private WorkCompletion work;

    public WorkCompletion getWork() { return work; }
    public void setWork(WorkCompletion work) { this.work = work; }
    @NotNull @PositiveOrZero
    private Long taskVersion;
    @NotNull @PositiveOrZero
    private Long requestVersion;
    @NotNull @Pattern(regexp = "[0-9]{1,19}")
    @DecimalMin("1") @DecimalMax("9223372036854775807")
    private String revisionId;

    public DecisionTaskRequest() {}

    public TaskAction getAction() { return action; }
    public void setAction(TaskAction action) { this.action = action; }
    public String getReason() { return reason; }
    public void setReason(String reason) { this.reason = reason; }
    public Long getTaskVersion() { return taskVersion; }
    public void setTaskVersion(Long taskVersion) { this.taskVersion = taskVersion; }
    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
    public String getRevisionId() { return revisionId; }
    public void setRevisionId(String revisionId) { this.revisionId = revisionId; }
}
