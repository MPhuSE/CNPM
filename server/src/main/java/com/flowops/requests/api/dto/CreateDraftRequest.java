package com.flowops.requests.api.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public class CreateDraftRequest {
    @NotBlank(message = "workflowVersionId không được để trống")
    @Pattern(regexp = "[0-9]{1,19}")
    private String workflowVersionId;

    @NotBlank(message = "Tiêu đề không được để trống")
    @Size(max = 250)
    private String title;

    public CreateDraftRequest() {}

    public String getWorkflowVersionId() { return workflowVersionId; }
    public void setWorkflowVersionId(String workflowVersionId) { this.workflowVersionId = workflowVersionId; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }

    @JsonIgnore
    @AssertTrue(message = "workflowVersionId phải là ID hợp lệ")
    public boolean isWorkflowVersionIdValid() {
        if (workflowVersionId == null || workflowVersionId.isBlank()) return true;
        try {
            return Long.parseLong(workflowVersionId) > 0;
        } catch (NumberFormatException ex) {
            return false;
        }
    }
}
