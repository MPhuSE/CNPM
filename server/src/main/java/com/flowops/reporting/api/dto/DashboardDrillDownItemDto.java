package com.flowops.reporting.api.dto;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.requests.domain.RequestStatus;

import java.time.Instant;

public class DashboardDrillDownItemDto {
    private String requestId;
    private String requestCode;
    private String requestTitle;
    private RequestStatus requestStatus;
    private String workflowId;
    private String workflowName;
    private Integer workflowVersionNo;
    private String requesterName;
    private Instant firstSubmittedAt;
    private Instant lastSubmittedAt;

    private String taskId;
    private String stepName;
    private AssignmentState assignmentState;
    private String assigneeName;
    private Instant dueAt;

    // Independent flags
    private boolean overdue;
    private boolean dueSoon;
    private boolean needsAssignment;
    private boolean hasRoutingError;

    // Incident info (when drilling down on incidents)
    private String incidentId;
    private String incidentType;
    private String errorCode;

    public DashboardDrillDownItemDto() {}

    public String getRequestId() { return requestId; }
    public void setRequestId(String requestId) { this.requestId = requestId; }
    public String getRequestCode() { return requestCode; }
    public void setRequestCode(String requestCode) { this.requestCode = requestCode; }
    public String getRequestTitle() { return requestTitle; }
    public void setRequestTitle(String requestTitle) { this.requestTitle = requestTitle; }
    public RequestStatus getRequestStatus() { return requestStatus; }
    public void setRequestStatus(RequestStatus requestStatus) { this.requestStatus = requestStatus; }
    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }
    public String getWorkflowName() { return workflowName; }
    public void setWorkflowName(String workflowName) { this.workflowName = workflowName; }
    public Integer getWorkflowVersionNo() { return workflowVersionNo; }
    public void setWorkflowVersionNo(Integer workflowVersionNo) { this.workflowVersionNo = workflowVersionNo; }
    public String getRequesterName() { return requesterName; }
    public void setRequesterName(String requesterName) { this.requesterName = requesterName; }
    public Instant getFirstSubmittedAt() { return firstSubmittedAt; }
    public void setFirstSubmittedAt(Instant firstSubmittedAt) { this.firstSubmittedAt = firstSubmittedAt; }
    public Instant getLastSubmittedAt() { return lastSubmittedAt; }
    public void setLastSubmittedAt(Instant lastSubmittedAt) { this.lastSubmittedAt = lastSubmittedAt; }
    public String getTaskId() { return taskId; }
    public void setTaskId(String taskId) { this.taskId = taskId; }
    public String getStepName() { return stepName; }
    public void setStepName(String stepName) { this.stepName = stepName; }
    public AssignmentState getAssignmentState() { return assignmentState; }
    public void setAssignmentState(AssignmentState assignmentState) { this.assignmentState = assignmentState; }
    public String getAssigneeName() { return assigneeName; }
    public void setAssigneeName(String assigneeName) { this.assigneeName = assigneeName; }
    public Instant getDueAt() { return dueAt; }
    public void setDueAt(Instant dueAt) { this.dueAt = dueAt; }
    public boolean isOverdue() { return overdue; }
    public void setOverdue(boolean overdue) { this.overdue = overdue; }
    public boolean isDueSoon() { return dueSoon; }
    public void setDueSoon(boolean dueSoon) { this.dueSoon = dueSoon; }
    public boolean isNeedsAssignment() { return needsAssignment; }
    public void setNeedsAssignment(boolean needsAssignment) { this.needsAssignment = needsAssignment; }
    public boolean isHasRoutingError() { return hasRoutingError; }
    public void setHasRoutingError(boolean hasRoutingError) { this.hasRoutingError = hasRoutingError; }
    public String getIncidentId() { return incidentId; }
    public void setIncidentId(String incidentId) { this.incidentId = incidentId; }
    public String getIncidentType() { return incidentType; }
    public void setIncidentType(String incidentType) { this.incidentType = incidentType; }
    public String getErrorCode() { return errorCode; }
    public void setErrorCode(String errorCode) { this.errorCode = errorCode; }
}
