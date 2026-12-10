package com.flowops.approvals.api.dto;

import com.flowops.workflowconfig.domain.AssigneeType;

import java.util.List;

public class EligibleAssigneesResponseDto {
    private String taskId;
    private AssigneeType assigneeType;
    private String dec02Status; // ENFORCED | OPEN
    private String dec02Note;
    private String candidateGroupName;
    private String currentAssigneeId;
    private String currentAssigneeName;
    private List<CandidateDto> candidates;

    public EligibleAssigneesResponseDto() {}

    public String getTaskId() { return taskId; }
    public void setTaskId(String taskId) { this.taskId = taskId; }
    public AssigneeType getAssigneeType() { return assigneeType; }
    public void setAssigneeType(AssigneeType assigneeType) { this.assigneeType = assigneeType; }
    public String getDec02Status() { return dec02Status; }
    public void setDec02Status(String dec02Status) { this.dec02Status = dec02Status; }
    public String getDec02Note() { return dec02Note; }
    public void setDec02Note(String dec02Note) { this.dec02Note = dec02Note; }
    public String getCandidateGroupName() { return candidateGroupName; }
    public void setCandidateGroupName(String candidateGroupName) { this.candidateGroupName = candidateGroupName; }
    public String getCurrentAssigneeId() { return currentAssigneeId; }
    public void setCurrentAssigneeId(String currentAssigneeId) { this.currentAssigneeId = currentAssigneeId; }
    public String getCurrentAssigneeName() { return currentAssigneeName; }
    public void setCurrentAssigneeName(String currentAssigneeName) { this.currentAssigneeName = currentAssigneeName; }
    public List<CandidateDto> getCandidates() { return candidates; }
    public void setCandidates(List<CandidateDto> candidates) { this.candidates = candidates; }

    public static class CandidateDto {
        private String id;
        private String username;
        private String fullName;
        private String email;

        public CandidateDto() {}

        public CandidateDto(String id, String username, String fullName, String email) {
            this.id = id;
            this.username = username;
            this.fullName = fullName;
            this.email = email;
        }

        public String getId() { return id; }
        public void setId(String id) { this.id = id; }
        public String getUsername() { return username; }
        public void setUsername(String username) { this.username = username; }
        public String getFullName() { return fullName; }
        public void setFullName(String fullName) { this.fullName = fullName; }
        public String getEmail() { return email; }
        public void setEmail(String email) { this.email = email; }
    }
}
