package com.flowops.workflowruntime;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.identity.infrastructure.persistence.RoleJpaEntity;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupMemberJpaEntity;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowStepJpaEntity;
import com.flowops.workflowruntime.application.AssignmentResolver;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class AssignmentResolverTest {
    private final AssignmentResolver resolver = new AssignmentResolver();
    private final UserJpaEntity requester = approver(10L);
    private final UserJpaEntity approver = approver(20L);

    @Test
    void routesDirectAssigneesUsingSnapshotAndCurrentEligibility() {
        var request = new RequestJpaEntity();
        request.setRequester(requester);
        requester.setManager(approver);
        var step = new WorkflowStepJpaEntity();

        step.setAssigneeType(AssigneeType.REQUESTER_MANAGER);
        assertEquals(AssignmentState.NEEDS_ASSIGNMENT, resolve(step, request).getAssignmentState());
        request.setSourceManager(approver);
        requester.setManager(approver(30L));
        assertSame(approver, resolve(step, request).getAssignee());

        step.setAssigneeType(AssigneeType.DEPARTMENT_MANAGER);
        request.setSourceDepartmentManager(approver);
        assertSame(approver, resolve(step, request).getAssignee());
        approver.getRoles().clear();
        assertEquals(AssignmentState.NEEDS_ASSIGNMENT, resolve(step, request).getAssignmentState());

        step.setAssigneeType(AssigneeType.USER);
        step.setAssigneeUser(requester);
        assertEquals(AssignmentState.NEEDS_ASSIGNMENT, resolve(step, request).getAssignmentState());
        step.setAssigneeUser(approver(40L));
        assertEquals(AssignmentState.ASSIGNED, resolve(step, request).getAssignmentState());
    }

    @Test
    void groupOpensOnlyForEligibleMembersOtherThanRequester() {
        var request = new RequestJpaEntity();
        request.setRequester(requester);
        var step = new WorkflowStepJpaEntity();
        step.setAssigneeType(AssigneeType.GROUP);
        var group = new ApprovalGroupJpaEntity();
        step.setAssigneeGroup(group);
        addMember(group, requester);

        var missing = resolve(step, request);
        assertEquals(AssignmentState.NEEDS_ASSIGNMENT, missing.getAssignmentState());
        assertSame(group, missing.getCandidateGroup());
        assertNull(missing.getAssignee());

        addMember(group, approver);
        assertEquals(AssignmentState.GROUP_OPEN, resolve(step, request).getAssignmentState());
        approver.setIsActive(false);
        assertEquals(AssignmentState.NEEDS_ASSIGNMENT, resolve(step, request).getAssignmentState());
    }

    private RoutingResult resolve(WorkflowStepJpaEntity step, RequestJpaEntity request) {
        var result = new RoutingResult();
        resolver.resolveAssignment(step, request, result);
        return result;
    }

    private static UserJpaEntity approver(long id) {
        var user = new UserJpaEntity();
        user.setId(id);
        user.setIsActive(true);
        var role = new RoleJpaEntity();
        role.setCode("ROLE_APPROVER");
        user.getRoles().add(role);
        return user;
    }

    private static void addMember(ApprovalGroupJpaEntity group, UserJpaEntity user) {
        var member = new ApprovalGroupMemberJpaEntity();
        member.setUser(user);
        group.getMembers().add(member);
    }
}
