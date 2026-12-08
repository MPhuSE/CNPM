package com.flowops.operations.api.dto;

import jakarta.validation.constraints.NotBlank;

public class RecoverIncidentRequest {
    @NotBlank(message = "Lý do khôi phục sự cố không được để trống")
    private String reason;

    private Long requestVersion;
    private Long taskVersion;

    public RecoverIncidentRequest() {}

    public String getReason() { return reason; }
    public void setReason(String reason) { this.reason = reason; }
    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
    public Long getTaskVersion() { return taskVersion; }
    public void setTaskVersion(Long taskVersion) { this.taskVersion = taskVersion; }
}
