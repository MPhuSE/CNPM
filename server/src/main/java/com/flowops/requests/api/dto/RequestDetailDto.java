package com.flowops.requests.api.dto;

import com.flowops.workflowruntime.application.ExecutionRuntime.ActiveStep;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.flowops.approvals.domain.AssignmentState;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.workflowconfig.domain.WorkflowKind;

import java.time.Instant;
import java.util.List;

public class RequestDetailDto {
    public record AmendmentOutcome(boolean restartRequired, String resumeStepName, String restartReason) {}

    private AmendmentOutcome amendmentOutcome;
    private List<String> routingFields;

    public AmendmentOutcome getAmendmentOutcome() { return amendmentOutcome; }
    public List<String> getRoutingFields() { return routingFields; }
    public record CurrentTask(String id, Long taskVersion, AssignmentState assignmentState, Instant dueAt) {}

    private String id;
    private String requestCode;
    private String workflowVersionId;
    private String workflowName;
    private WorkflowKind workflowKind;

    public WorkflowKind getWorkflowKind() { return workflowKind; }
    public void setWorkflowKind(WorkflowKind kind) { this.workflowKind = kind; }
    private Object formSchema;
    private String requesterId;
    private String requesterName;
    private String title;
    private RequestStatus status;
    private String currentRevisionId;
    private Integer currentRevisionNo;
    private Object formData;
    private Object workingCopyData;
    private Instant firstSubmittedAt;
    private Instant lastSubmittedAt;
    private Instant completedAt;
    private String currentStepName;
    private CurrentTask currentTask;
    private List<ActiveStep> activeSteps;
    private int modelVersion = 1;

    public List<ActiveStep> getActiveSteps() { return activeSteps; }
    public int getModelVersion() { return modelVersion; }
    private String cancelReason;
    private Long requestVersion;
    private Long editVersion;
    private List<String> flags;
    private List<String> allowedActions;

    public RequestDetailDto() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getRequestCode() { return requestCode; }
    public void setRequestCode(String requestCode) { this.requestCode = requestCode; }
    public String getWorkflowVersionId() { return workflowVersionId; }
    public void setWorkflowVersionId(String workflowVersionId) { this.workflowVersionId = workflowVersionId; }
    public String getWorkflowName() { return workflowName; }
    public void setWorkflowName(String workflowName) { this.workflowName = workflowName; }
    public Object getFormSchema() { return formSchema; }
    public void setFormSchema(Object formSchema) { this.formSchema = formSchema; }
    public String getRequesterId() { return requesterId; }
    public void setRequesterId(String requesterId) { this.requesterId = requesterId; }
    public String getRequesterName() { return requesterName; }
    public void setRequesterName(String requesterName) { this.requesterName = requesterName; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public RequestStatus getStatus() { return status; }
    public void setStatus(RequestStatus status) { this.status = status; }
    public String getCurrentRevisionId() { return currentRevisionId; }
    public void setCurrentRevisionId(String currentRevisionId) { this.currentRevisionId = currentRevisionId; }
    public Integer getCurrentRevisionNo() { return currentRevisionNo; }
    public void setCurrentRevisionNo(Integer currentRevisionNo) { this.currentRevisionNo = currentRevisionNo; }
    public Object getFormData() { return formData; }
    public void setFormData(Object formData) { this.formData = formData; }
    public Object getWorkingCopyData() { return workingCopyData; }
    public void setWorkingCopyData(Object workingCopyData) { this.workingCopyData = workingCopyData; }
    public Instant getFirstSubmittedAt() { return firstSubmittedAt; }
    public void setFirstSubmittedAt(Instant firstSubmittedAt) { this.firstSubmittedAt = firstSubmittedAt; }
    public Instant getLastSubmittedAt() { return lastSubmittedAt; }
    public void setLastSubmittedAt(Instant lastSubmittedAt) { this.lastSubmittedAt = lastSubmittedAt; }
    public Instant getCompletedAt() { return completedAt; }
    public String getCurrentStepName() { return currentStepName; }
    public CurrentTask getCurrentTask() { return currentTask; }
    public void setCurrentTask(CurrentTask currentTask) { this.currentTask = currentTask; }
    public String getCancelReason() { return cancelReason; }
    public void setCancelReason(String cancelReason) { this.cancelReason = cancelReason; }
    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public Long getEditVersion() { return editVersion; }
    public void setEditVersion(Long editVersion) { this.editVersion = editVersion; }
    public List<String> getFlags() { return flags; }
    public void setFlags(List<String> flags) { this.flags = flags; }
    public List<String> getAllowedActions() { return allowedActions; }
    public void setAllowedActions(List<String> allowedActions) { this.allowedActions = allowedActions; }

    public static Builder builder() { return new Builder(); }

    public static class Builder {
        private final RequestDetailDto dto = new RequestDetailDto();
        public Builder id(String id) { dto.setId(id); return this; }
        public Builder requestCode(String code) { dto.setRequestCode(code); return this; }
        public Builder workflowVersionId(String vId) { dto.setWorkflowVersionId(vId); return this; }
        public Builder workflowName(String name) { dto.setWorkflowName(name); return this; }
        public Builder workflowKind(WorkflowKind kind) { dto.setWorkflowKind(kind); return this; }
        public Builder formSchema(Object schema) { dto.setFormSchema(schema); return this; }
        public Builder requesterId(String id) { dto.setRequesterId(id); return this; }
        public Builder requesterName(String name) { dto.setRequesterName(name); return this; }
        public Builder title(String title) { dto.setTitle(title); return this; }
        public Builder status(RequestStatus status) { dto.setStatus(status); return this; }
        public Builder currentRevisionId(String id) { dto.setCurrentRevisionId(id); return this; }
        public Builder currentRevisionNo(Integer no) { dto.setCurrentRevisionNo(no); return this; }
        public Builder amendmentOutcome(AmendmentOutcome outcome) { dto.amendmentOutcome = outcome; return this; }
        public Builder routingFields(List<String> fields) { dto.routingFields = fields; return this; }
        public Builder formData(Object data) { dto.setFormData(data); return this; }
        public Builder workingCopyData(Object data) { dto.setWorkingCopyData(data); return this; }
        public Builder firstSubmittedAt(Instant t) { dto.setFirstSubmittedAt(t); return this; }
        public Builder lastSubmittedAt(Instant t) { dto.setLastSubmittedAt(t); return this; }
        public Builder completedAt(Instant t) { dto.completedAt = t; return this; }
        public Builder currentStepName(String name) { dto.currentStepName = name; return this; }
        public Builder currentTask(CurrentTask task) { dto.setCurrentTask(task); return this; }
        public Builder activeSteps(List<ActiveStep> steps) { dto.activeSteps = steps; return this; }
        public Builder modelVersion(int version) { dto.modelVersion = version; return this; }
        public Builder cancelReason(String reason) { dto.setCancelReason(reason); return this; }
        public Builder requestVersion(Long v) { dto.setRequestVersion(v); return this; }
        public Builder editVersion(Long v) { dto.setEditVersion(v); return this; }
        public Builder flags(List<String> flags) { dto.setFlags(flags); return this; }
        public Builder allowedActions(List<String> actions) { dto.setAllowedActions(actions); return this; }
        public RequestDetailDto build() { return dto; }
    }
}
