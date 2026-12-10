package com.flowops.operations.api.dto;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.workflowconfig.domain.AssigneeType;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

public class CoordinationItemDto {
    private String requestId;
    private String requestCode;
    private String requestTitle;
    private RequestStatus requestStatus;
    private Long requestVersion;
    private String requesterId;
    private String requesterName;
    private String workflowName;
    private String pinnedWorkflowVersionId;
    private Integer pinnedWorkflowVersionNo;
    private String currentStepName;

    // Active pending task (if any)
    private String taskId;
    private TaskStatus taskStatus;
    private AssignmentState assignmentState;
    private AssigneeType assigneeType;
    private String assigneeId;
    private String assigneeName;
    private String candidateGroupName;
    private Instant dueAt;
    private Long taskVersion;

    // Independent flags (never merged into status)
    private boolean needsAssignment;
    private boolean hasRoutingError;
    private boolean overdue;

    private List<IncidentSummaryDto> openIncidents = new ArrayList<>();

    public CoordinationItemDto() {}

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
    public String getRequesterId() { return requesterId; }
    public void setRequesterId(String requesterId) { this.requesterId = requesterId; }
    public String getRequesterName() { return requesterName; }
    public void setRequesterName(String requesterName) { this.requesterName = requesterName; }
    public String getWorkflowName() { return workflowName; }
    public void setWorkflowName(String workflowName) { this.workflowName = workflowName; }
    public String getPinnedWorkflowVersionId() { return pinnedWorkflowVersionId; }
    public void setPinnedWorkflowVersionId(String pinnedWorkflowVersionId) { this.pinnedWorkflowVersionId = pinnedWorkflowVersionId; }
    public Integer getPinnedWorkflowVersionNo() { return pinnedWorkflowVersionNo; }
    public void setPinnedWorkflowVersionNo(Integer pinnedWorkflowVersionNo) { this.pinnedWorkflowVersionNo = pinnedWorkflowVersionNo; }
    public String getCurrentStepName() { return currentStepName; }
    public void setCurrentStepName(String currentStepName) { this.currentStepName = currentStepName; }
    public String getTaskId() { return taskId; }
    public void setTaskId(String taskId) { this.taskId = taskId; }
    public TaskStatus getTaskStatus() { return taskStatus; }
    public void setTaskStatus(TaskStatus taskStatus) { this.taskStatus = taskStatus; }
    public AssignmentState getAssignmentState() { return assignmentState; }
    public void setAssignmentState(AssignmentState assignmentState) { this.assignmentState = assignmentState; }
    public AssigneeType getAssigneeType() { return assigneeType; }
    public void setAssigneeType(AssigneeType assigneeType) { this.assigneeType = assigneeType; }
    public String getAssigneeId() { return assigneeId; }
    public void setAssigneeId(String assigneeId) { this.assigneeId = assigneeId; }
    public String getAssigneeName() { return assigneeName; }
    public void setAssigneeName(String assigneeName) { this.assigneeName = assigneeName; }
    public String getCandidateGroupName() { return candidateGroupName; }
    public void setCandidateGroupName(String candidateGroupName) { this.candidateGroupName = candidateGroupName; }
    public Instant getDueAt() { return dueAt; }
    public void setDueAt(Instant dueAt) { this.dueAt = dueAt; }
    public Long getTaskVersion() { return taskVersion; }
    public void setTaskVersion(Long taskVersion) { this.taskVersion = taskVersion; }
    public boolean isNeedsAssignment() { return needsAssignment; }
    public void setNeedsAssignment(boolean needsAssignment) { this.needsAssignment = needsAssignment; }
    public boolean isHasRoutingError() { return hasRoutingError; }
    public void setHasRoutingError(boolean hasRoutingError) { this.hasRoutingError = hasRoutingError; }
    public boolean isOverdue() { return overdue; }
    public void setOverdue(boolean overdue) { this.overdue = overdue; }
    public List<IncidentSummaryDto> getOpenIncidents() { return openIncidents; }
    public void setOpenIncidents(List<IncidentSummaryDto> openIncidents) { this.openIncidents = openIncidents; }

    public static class IncidentSummaryDto {
        private String id;
        private String incidentType;
        private String errorCode;
        private String status;
        private Instant openedAt;

        public IncidentSummaryDto() {}

        public IncidentSummaryDto(String id, String incidentType, String errorCode, String status, Instant openedAt) {
            this.id = id;
            this.incidentType = incidentType;
            this.errorCode = errorCode;
            this.status = status;
            this.openedAt = openedAt;
        }

        public String getId() { return id; }
        public void setId(String id) { this.id = id; }
        public String getIncidentType() { return incidentType; }
        public void setIncidentType(String incidentType) { this.incidentType = incidentType; }
        public String getErrorCode() { return errorCode; }
        public void setErrorCode(String errorCode) { this.errorCode = errorCode; }
        public String getStatus() { return status; }
        public void setStatus(String status) { this.status = status; }
        public Instant getOpenedAt() { return openedAt; }
        public void setOpenedAt(Instant openedAt) { this.openedAt = openedAt; }
    }
}
