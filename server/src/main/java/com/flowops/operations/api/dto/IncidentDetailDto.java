package com.flowops.operations.api.dto;

import com.flowops.requests.domain.RequestStatus;

import java.time.Instant;
import java.util.Map;

public class IncidentDetailDto {
    private String id;
    private String requestId;
    private String requestCode;
    private String requestTitle;
    private RequestStatus requestStatus;
    private Long requestVersion;
    private String revisionId;
    private Integer revisionNo;
    private String workflowName;
    private String pinnedWorkflowVersionId;
    private Integer pinnedWorkflowVersionNo;
    private String stepId;
    private String stepName;
    private String taskId;
    private Long taskVersion;
    private String incidentType;
    private String status;
    private String errorCode;
    private String reason;
    private String safeTrace;
    private Map<String, Object> details;
    private Instant openedAt;
    private Instant closedAt;
    private String resolvedByName;
    private String resolutionReason;

    public IncidentDetailDto() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getRequestId() { return requestId; }
    public void setRequestId(String requestId) { this.requestId = requestId; }
    public String getRequestCode() { return requestCode; }
    public void setRequestCode(String requestCode) { this.requestCode = requestCode; }
    public String getRequestTitle() { return requestTitle; }
    public void setRequestTitle(String requestTitle) { this.requestTitle = requestTitle; }
    public RequestStatus getRequestStatus() { return requestStatus; }
    public void setRequestStatus(RequestStatus requestStatus) { this.requestStatus = requestStatus; }
    public Long getRequestVersion() { return requestVersion; }
    public void setRequestVersion(Long requestVersion) { this.requestVersion = requestVersion; }
    public String getRevisionId() { return revisionId; }
    public void setRevisionId(String revisionId) { this.revisionId = revisionId; }
    public Integer getRevisionNo() { return revisionNo; }
    public void setRevisionNo(Integer revisionNo) { this.revisionNo = revisionNo; }
    public String getWorkflowName() { return workflowName; }
    public void setWorkflowName(String workflowName) { this.workflowName = workflowName; }
    public String getPinnedWorkflowVersionId() { return pinnedWorkflowVersionId; }
    public void setPinnedWorkflowVersionId(String pinnedWorkflowVersionId) { this.pinnedWorkflowVersionId = pinnedWorkflowVersionId; }
    public Integer getPinnedWorkflowVersionNo() { return pinnedWorkflowVersionNo; }
    public void setPinnedWorkflowVersionNo(Integer pinnedWorkflowVersionNo) { this.pinnedWorkflowVersionNo = pinnedWorkflowVersionNo; }
    public String getStepId() { return stepId; }
    public void setStepId(String stepId) { this.stepId = stepId; }
    public String getStepName() { return stepName; }
    public void setStepName(String stepName) { this.stepName = stepName; }
    public String getTaskId() { return taskId; }
    public void setTaskId(String taskId) { this.taskId = taskId; }
    public Long getTaskVersion() { return taskVersion; }
    public void setTaskVersion(Long taskVersion) { this.taskVersion = taskVersion; }
    public String getIncidentType() { return incidentType; }
    public void setIncidentType(String incidentType) { this.incidentType = incidentType; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getErrorCode() { return errorCode; }
    public void setErrorCode(String errorCode) { this.errorCode = errorCode; }
    public String getReason() { return reason; }
    public void setReason(String reason) { this.reason = reason; }
    public String getSafeTrace() { return safeTrace; }
    public void setSafeTrace(String safeTrace) { this.safeTrace = safeTrace; }
    public Map<String, Object> getDetails() { return details; }
    public void setDetails(Map<String, Object> details) { this.details = details; }
    public Instant getOpenedAt() { return openedAt; }
    public void setOpenedAt(Instant openedAt) { this.openedAt = openedAt; }
    public Instant getClosedAt() { return closedAt; }
    public void setClosedAt(Instant closedAt) { this.closedAt = closedAt; }
    public String getResolvedByName() { return resolvedByName; }
    public void setResolvedByName(String resolvedByName) { this.resolvedByName = resolvedByName; }
    public String getResolutionReason() { return resolutionReason; }
    public void setResolutionReason(String resolutionReason) { this.resolutionReason = resolutionReason; }
}
