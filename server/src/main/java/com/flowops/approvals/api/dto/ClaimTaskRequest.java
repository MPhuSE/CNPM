package com.flowops.approvals.api.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.DecimalMax;
public class ClaimTaskRequest {
    @NotNull @PositiveOrZero
    private Long taskVersion;
    @NotNull @PositiveOrZero
    private Long requestVersion;
    @NotNull @Pattern(regexp = "[0-9]{1,19}")
    @DecimalMin("1") @DecimalMax("9223372036854775807")
    private String revisionId;

    public ClaimTaskRequest() {}

    public Long getTaskVersion() { return taskVersion; }
    public void setTaskVersion(Long taskVersion) { this.taskVersion = taskVersion; }
    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
    public String getRevisionId() { return revisionId; }
    public void setRevisionId(String revisionId) { this.revisionId = revisionId; }
}
