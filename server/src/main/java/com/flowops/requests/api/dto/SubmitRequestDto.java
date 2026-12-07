package com.flowops.requests.api.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;

public class SubmitRequestDto {
    @NotNull @PositiveOrZero
    private Long requestVersion;
    @NotNull @PositiveOrZero
    private Long editVersion;

    public SubmitRequestDto() {}

    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
    public Long getEditVersion() { return editVersion; }
    public void setEditVersion(Long editVersion) { this.editVersion = editVersion; }
}
