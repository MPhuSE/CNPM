package com.flowops.approvals.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

public class ClaimTaskRequest {
    @NotNull(message = "taskVersion là bắt buộc")
    private Long taskVersion;

    @NotNull(message = "requestVersion là bắt buộc")
    private Long requestVersion;

    @NotBlank(message = "revisionId là bắt buộc")
    private String revisionId;

    public ClaimTaskRequest() {}

    public Long getTaskVersion() { return taskVersion; }
    public void setTaskVersion(Long taskVersion) { this.taskVersion = taskVersion; }
    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
    public String getRevisionId() { return revisionId; }
    public void setRevisionId(String revisionId) { this.revisionId = revisionId; }
}
