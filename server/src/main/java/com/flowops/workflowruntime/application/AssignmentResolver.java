package com.flowops.workflowruntime.application;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupMemberJpaEntity;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowStepJpaEntity;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Objects;

@Component
public class AssignmentResolver {
    public void resolveAssignment(WorkflowStepJpaEntity step, RequestJpaEntity request, RoutingResult result) {
        result.setAssignmentState(AssignmentState.NEEDS_ASSIGNMENT);
        if (step.getAssigneeType() == AssigneeType.GROUP) {
            ApprovalGroupJpaEntity group = step.getAssigneeGroup();
            result.setCandidateGroup(group);
            if (!eligibleGroupMembers(group, request).isEmpty()) {
                result.setAssignmentState(AssignmentState.GROUP_OPEN);
            }
            return;
        }

        UserJpaEntity candidate = switch (step.getAssigneeType()) {
            case USER -> step.getAssigneeUser();
            case REQUESTER_MANAGER -> request.getSourceManager();
            case DEPARTMENT_MANAGER -> request.getSourceDepartmentManager();
            case GROUP -> throw new IllegalStateException("Group handled separately");
        };
        if (isEligible(candidate, request)) {
            result.setAssignee(candidate);
            result.setAssignmentState(AssignmentState.ASSIGNED);
        }
    }

    public boolean isEligible(UserJpaEntity candidate, RequestJpaEntity request) {
        return candidate != null && Boolean.TRUE.equals(candidate.getIsActive())
                && !Objects.equals(candidate.getId(), request.getRequester().getId())
                && candidate.getRoles().stream().anyMatch(role -> "ROLE_APPROVER".equals(role.getCode()));
    }

    public List<UserJpaEntity> eligibleGroupMembers(ApprovalGroupJpaEntity group, RequestJpaEntity request) {
        if (group == null || !Boolean.TRUE.equals(group.getIsActive())) return List.of();
        return group.getMembers().stream().map(ApprovalGroupMemberJpaEntity::getUser)
                .filter(user -> isEligible(user, request)).toList();
    }
}
