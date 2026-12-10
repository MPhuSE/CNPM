package com.flowops.approvals.api.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.NotBlank;

public class ReassignTaskRequest {
    @NotBlank(message = "newAssigneeId không được để trống")
    @Pattern(regexp = "[0-9]{1,19}")
    @DecimalMin("1") @DecimalMax("9223372036854775807")
    private String newAssigneeId;

    @NotBlank(message = "Lý do phân công lại không được để trống")
    private String reason;

    @NotNull @PositiveOrZero
    private Long taskVersion;
    @NotNull @PositiveOrZero
    private Long requestVersion;

    public ReassignTaskRequest() {}

    public String getNewAssigneeId() { return newAssigneeId; }
    public void setNewAssigneeId(String newAssigneeId) { this.newAssigneeId = newAssigneeId; }
    public String getReason() { return reason; }
    public void setReason(String reason) { this.reason = reason; }
    public Long getTaskVersion() { return taskVersion; }
    public void setTaskVersion(Long taskVersion) { this.taskVersion = taskVersion; }
    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
}
