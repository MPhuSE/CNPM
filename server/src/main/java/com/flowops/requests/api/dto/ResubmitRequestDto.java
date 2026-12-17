package com.flowops.requests.api.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;

public class ResubmitRequestDto {
    @NotNull @PositiveOrZero
    private Long requestVersion;
    @NotNull @PositiveOrZero
    private Long editVersion;
    @NotBlank
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String baseRevisionId;

    public ResubmitRequestDto() {}

    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
    public Long getEditVersion() { return editVersion; }
    public void setEditVersion(Long editVersion) { this.editVersion = editVersion; }
    public String getBaseRevisionId() { return baseRevisionId; }
    public void setBaseRevisionId(String baseRevisionId) { this.baseRevisionId = baseRevisionId; }

    @JsonIgnore
    @AssertTrue(message = "baseRevisionId phải là ID hợp lệ")
    public boolean isBaseRevisionIdInRange() {
        if (baseRevisionId == null || baseRevisionId.isBlank()) return true;
        try {
            return Long.parseLong(baseRevisionId) > 0;
        } catch (NumberFormatException ex) {
            return false;
        }
    }
}
