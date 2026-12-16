package com.flowops.requests.api.dto;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

public class UpdateDraftDto {
    @Size(max = 250)
    private String title;
    @NotNull
    private JsonNode formData;
    @NotNull @PositiveOrZero
    private Long requestVersion;
    @NotNull @PositiveOrZero
    private Long editVersion;

    public UpdateDraftDto() {}

    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public JsonNode getFormData() { return formData; }
    public void setFormData(JsonNode formData) { this.formData = formData; }
    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
    public Long getEditVersion() { return editVersion; }
    public void setEditVersion(Long editVersion) { this.editVersion = editVersion; }
}
