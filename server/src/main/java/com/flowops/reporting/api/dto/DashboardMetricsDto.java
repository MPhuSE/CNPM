package com.flowops.reporting.api.dto;

import java.time.Instant;

public class DashboardMetricsDto {
    private long totalSubmittedRequests;
    private long pendingRequests;
    private long approvedRequests;
    private long rejectedRequests;
    private long returnedRequests;
    private long cancelledRequests;
    private long pendingTasks;
    private long dueSoonTasks;
    private long overdueTasks;
    private long needsAssignmentTasks;
    private long openIncidents;
    private long routingErrorIncidents;
    private long assignmentRequiredIncidents;
    private Instant referenceTime;
    private AppliedFiltersDto appliedFilters;

    public DashboardMetricsDto() {}

    public long getTotalSubmittedRequests() { return totalSubmittedRequests; }
    public void setTotalSubmittedRequests(long totalSubmittedRequests) { this.totalSubmittedRequests = totalSubmittedRequests; }
    public long getPendingRequests() { return pendingRequests; }
    public void setPendingRequests(long pendingRequests) { this.pendingRequests = pendingRequests; }
    public long getApprovedRequests() { return approvedRequests; }
    public void setApprovedRequests(long approvedRequests) { this.approvedRequests = approvedRequests; }
    public long getRejectedRequests() { return rejectedRequests; }
    public void setRejectedRequests(long rejectedRequests) { this.rejectedRequests = rejectedRequests; }
    public long getReturnedRequests() { return returnedRequests; }
    public void setReturnedRequests(long returnedRequests) { this.returnedRequests = returnedRequests; }
    public long getCancelledRequests() { return cancelledRequests; }
    public void setCancelledRequests(long cancelledRequests) { this.cancelledRequests = cancelledRequests; }
    public long getPendingTasks() { return pendingTasks; }
    public void setPendingTasks(long pendingTasks) { this.pendingTasks = pendingTasks; }
    public long getDueSoonTasks() { return dueSoonTasks; }
    public void setDueSoonTasks(long dueSoonTasks) { this.dueSoonTasks = dueSoonTasks; }
    public long getOverdueTasks() { return overdueTasks; }
    public void setOverdueTasks(long overdueTasks) { this.overdueTasks = overdueTasks; }
    public long getNeedsAssignmentTasks() { return needsAssignmentTasks; }
    public void setNeedsAssignmentTasks(long needsAssignmentTasks) { this.needsAssignmentTasks = needsAssignmentTasks; }
    public long getOpenIncidents() { return openIncidents; }
    public void setOpenIncidents(long openIncidents) { this.openIncidents = openIncidents; }
    public long getRoutingErrorIncidents() { return routingErrorIncidents; }
    public void setRoutingErrorIncidents(long routingErrorIncidents) { this.routingErrorIncidents = routingErrorIncidents; }
    public long getAssignmentRequiredIncidents() { return assignmentRequiredIncidents; }
    public void setAssignmentRequiredIncidents(long assignmentRequiredIncidents) { this.assignmentRequiredIncidents = assignmentRequiredIncidents; }
    public Instant getReferenceTime() { return referenceTime; }
    public void setReferenceTime(Instant referenceTime) { this.referenceTime = referenceTime; }
    public AppliedFiltersDto getAppliedFilters() { return appliedFilters; }
    public void setAppliedFilters(AppliedFiltersDto appliedFilters) { this.appliedFilters = appliedFilters; }

    public static class AppliedFiltersDto {
        private String fromDate;
        private String toDate;
        private Instant fromUtc;
        private Instant toExclusiveUtc;
        private String workflowId;
        private String timezone = "Asia/Ho_Chi_Minh";

        public AppliedFiltersDto() {}

        public String getFromDate() { return fromDate; }
        public void setFromDate(String fromDate) { this.fromDate = fromDate; }
        public String getToDate() { return toDate; }
        public void setToDate(String toDate) { this.toDate = toDate; }
        public Instant getFromUtc() { return fromUtc; }
        public void setFromUtc(Instant fromUtc) { this.fromUtc = fromUtc; }
        public Instant getToExclusiveUtc() { return toExclusiveUtc; }
        public void setToExclusiveUtc(Instant toExclusiveUtc) { this.toExclusiveUtc = toExclusiveUtc; }
        public String getWorkflowId() { return workflowId; }
        public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }
        public String getTimezone() { return timezone; }
        public void setTimezone(String timezone) { this.timezone = timezone; }
    }
}
