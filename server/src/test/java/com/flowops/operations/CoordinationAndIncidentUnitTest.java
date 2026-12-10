package com.flowops.operations;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.approvals.api.dto.EligibleAssigneesResponseDto;
import com.flowops.approvals.api.dto.ReassignTaskRequest;
import com.flowops.approvals.application.TaskService;
import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.infrastructure.persistence.*;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.audit.infrastructure.persistence.SpringDataRequestEventRepository;
import com.flowops.identity.domain.RoleCode;
import com.flowops.identity.infrastructure.persistence.RoleJpaEntity;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.notifications.infrastructure.persistence.SpringDataNotificationRepository;
import com.flowops.operations.api.dto.CoordinationItemDto;
import com.flowops.operations.api.dto.IncidentDetailDto;
import com.flowops.operations.api.dto.RecoverIncidentRequest;
import com.flowops.operations.application.CoordinationService;
import com.flowops.operations.application.IncidentService;
import com.flowops.operations.infrastructure.persistence.SpringDataCommandReceiptRepository;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupJpaEntity;
import com.flowops.organization.infrastructure.persistence.SpringDataApprovalGroupMemberRepository;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.requests.infrastructure.persistence.RequestRevisionJpaEntity;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestEditRepository;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowDefinitionJpaEntity;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowStepJpaEntity;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowVersionJpaEntity;
import com.flowops.workflowruntime.application.AssignmentResolver;
import com.flowops.workflowruntime.application.WorkflowEngine;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Proxy;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

class CoordinationAndIncidentUnitTest {

    private UserJpaEntity admin;
    private UserJpaEntity requester;
    private UserJpaEntity approverA;
    private UserJpaEntity inactiveApprover;
    private ApprovalGroupJpaEntity group;
    private WorkflowVersionJpaEntity workflowVersion;
    private WorkflowStepJpaEntity groupStep;
    private WorkflowStepJpaEntity managerStep;
    private RequestJpaEntity request;
    private RequestRevisionJpaEntity revision;
    private TaskJpaEntity needsAssignmentTask;
    private WorkflowIncidentJpaEntity assignmentIncident;
    private WorkflowIncidentJpaEntity routingIncident;

    @BeforeEach
    void setUp() {
        admin = user(1L, "admin", "Admin User", true, RoleCode.ROLE_ADMIN);
        requester = user(2L, "alice", "Alice Requester", true, RoleCode.ROLE_EMPLOYEE, RoleCode.ROLE_APPROVER);
        approverA = user(3L, "bob", "Bob Approver", true, RoleCode.ROLE_APPROVER);
        inactiveApprover = user(4L, "carol", "Carol Inactive", false, RoleCode.ROLE_APPROVER);

        group = new ApprovalGroupJpaEntity();
        group.setId(10L);
        group.setName("Finance");
        group.setIsActive(true);

        WorkflowDefinitionJpaEntity def = new WorkflowDefinitionJpaEntity();
        def.setId(20L);
        def.setCode("PROCUREMENT");
        def.setName("Mua sắm");

        workflowVersion = new WorkflowVersionJpaEntity();
        workflowVersion.setId(21L);
        workflowVersion.setWorkflowDefinition(def);
        workflowVersion.setVersionNo(2);

        groupStep = new WorkflowStepJpaEntity();
        groupStep.setId(30L);
        groupStep.setStepName("Finance Review");
        groupStep.setAssigneeType(AssigneeType.GROUP);
        groupStep.setAssigneeGroup(group);

        managerStep = new WorkflowStepJpaEntity();
        managerStep.setId(31L);
        managerStep.setStepName("Manager Review");
        managerStep.setAssigneeType(AssigneeType.REQUESTER_MANAGER);

        request = new RequestJpaEntity();
        request.setId(100L);
        request.setRequestCode("REQ-100");
        request.setTitle("Laptop Purchase");
        request.setRequester(requester);
        request.setStatus(RequestStatus.PENDING);
        request.setWorkflowVersion(workflowVersion);
        request.setCurrentStep(groupStep);
        request.setLockVersion(5L);

        revision = new RequestRevisionJpaEntity();
        revision.setId(200L);
        revision.setRequest(request);
        revision.setRevisionNo(1);
        revision.setFormData("{\"amount\":15000000}");

        needsAssignmentTask = new TaskJpaEntity();
        needsAssignmentTask.setId(300L);
        needsAssignmentTask.setRequest(request);
        needsAssignmentTask.setWorkflowVersion(workflowVersion);
        needsAssignmentTask.setWorkflowStep(groupStep);
        needsAssignmentTask.setRevision(revision);
        needsAssignmentTask.setStatus(TaskStatus.PENDING);
        needsAssignmentTask.setAssignmentState(AssignmentState.NEEDS_ASSIGNMENT);
        needsAssignmentTask.setCandidateGroup(group);
        needsAssignmentTask.setDueAt(Instant.now().minus(2, ChronoUnit.HOURS));
        needsAssignmentTask.setLockVersion(3L);

        assignmentIncident = new WorkflowIncidentJpaEntity();
        assignmentIncident.setId(400L);
        assignmentIncident.setRequest(request);
        assignmentIncident.setRevision(revision);
        assignmentIncident.setWorkflowVersion(workflowVersion);
        assignmentIncident.setStep(groupStep);
        assignmentIncident.setTask(needsAssignmentTask);
        assignmentIncident.setIncidentType("ASSIGNMENT_REQUIRED");
        assignmentIncident.setStatus("OPEN");
        assignmentIncident.setErrorCode("NO_ELIGIBLE_APPROVER");
        assignmentIncident.setDetails("{\"message\":\"Nhóm không có thành viên hợp lệ\"}");

        routingIncident = new WorkflowIncidentJpaEntity();
        routingIncident.setId(401L);
        routingIncident.setRequest(request);
        routingIncident.setRevision(revision);
        routingIncident.setWorkflowVersion(workflowVersion);
        routingIncident.setStep(groupStep);
        routingIncident.setTask(needsAssignmentTask);
        routingIncident.setIncidentType("ROUTING_ERROR");
        routingIncident.setStatus("OPEN");
        routingIncident.setErrorCode("NO_MATCHING_TRANSITION");
        routingIncident.setDetails("{\"message\":\"Không khớp nhánh\",\"stackTrace\":\"java.lang.RuntimeException: secret\"}");
    }

    @Test
    void coordinationQueueDeduplicatesByRequestAndFiltersIndependently() {
        CoordinationService service = new CoordinationService(
                taskRepo(List.of(needsAssignmentTask)),
                incidentRepo(List.of(assignmentIncident, routingIncident)),
                userRepo(Map.of(1L, admin))
        );

        PageResponse<CoordinationItemDto> all = service.getCoordinationQueue(null, null, null, 1L, 0, 20);
        assertEquals(1, all.getItems().size(), "Request with multiple flags must appear as exactly 1 row");
        CoordinationItemDto row = all.getItems().get(0);
        assertTrue(row.isNeedsAssignment());
        assertTrue(row.isHasRoutingError());
        assertTrue(row.isOverdue());
        assertEquals(2, row.getOpenIncidents().size());

        PageResponse<CoordinationItemDto> onlyRouting = service.getCoordinationQueue(RequestStatus.PENDING, "ROUTING_ERROR", true, 1L, 0, 20);
        assertEquals(1, onlyRouting.getItems().size());

        PageResponse<CoordinationItemDto> notOverdue = service.getCoordinationQueue(null, null, false, 1L, 0, 20);
        assertEquals(0, notOverdue.getItems().size());
    }

    @Test
    void incidentDetailSanitizesTrace() {
        var service = new IncidentService(incidentRepo(List.of(routingIncident)),
                userRepo(Map.of(1L, admin)), new ObjectMapper());
        var detail = service.getIncidentDetail(401L, 1L);
        assertFalse(detail.getDetails().containsKey("stackTrace"));
        assertFalse(detail.getSafeTrace().contains("java.lang.RuntimeException"));
        assertEquals(2, detail.getPinnedWorkflowVersionNo());
    }

    private UserJpaEntity user(Long id, String username, String fullName, boolean active, RoleCode... roles) {
        UserJpaEntity u = new UserJpaEntity();
        u.setId(id);
        u.setUsername(username);
        u.setFullName(fullName);
        u.setIsActive(active);
        Set<RoleJpaEntity> roleSet = new HashSet<>();
        for (RoleCode rc : roles) {
            RoleJpaEntity r = new RoleJpaEntity();
            r.setCode(rc.name());
            roleSet.add(r);
        }
        u.setRoles(roleSet);
        return u;
    }

    private SpringDataUserRepository userRepo(Map<Long, UserJpaEntity> users) {
        return (SpringDataUserRepository) Proxy.newProxyInstance(
                SpringDataUserRepository.class.getClassLoader(),
                new Class<?>[]{SpringDataUserRepository.class},
                (proxy, method, args) -> {
                    if ("findById".equals(method.getName())) {
                        return Optional.ofNullable(users.get((Long) args[0]));
                    }
                    return defaultReturn(method.getReturnType());
                });
    }

    private SpringDataRequestRepository requestRepo(Map<Long, RequestJpaEntity> requests) {
        return (SpringDataRequestRepository) Proxy.newProxyInstance(
                SpringDataRequestRepository.class.getClassLoader(),
                new Class<?>[]{SpringDataRequestRepository.class},
                (proxy, method, args) -> {
                    if ("findById".equals(method.getName()) || "findByIdForUpdate".equals(method.getName())) {
                        return Optional.ofNullable(requests.get((Long) args[0]));
                    }
                    return defaultReturn(method.getReturnType());
                });
    }

    private SpringDataTaskRepository taskRepo(List<TaskJpaEntity> tasks) {
        return (SpringDataTaskRepository) Proxy.newProxyInstance(
                SpringDataTaskRepository.class.getClassLoader(),
                new Class<?>[]{SpringDataTaskRepository.class},
                (proxy, method, args) -> switch (method.getName()) {
                    case "findById", "findByIdForUpdate" -> tasks.stream().filter(t -> Objects.equals(t.getId(), args[0])).findFirst();
                    case "findByStatusAndAssignmentState" -> tasks.stream().filter(t -> t.getStatus() == args[0] && t.getAssignmentState() == args[1]).toList();
                    case "findByRequestIdInAndStatus" -> tasks;
                    case "findOverdueTasks" -> tasks;
                    case "save", "saveAndFlush" -> args[0];
                    default -> defaultReturn(method.getReturnType());
                });
    }

    private SpringDataIncidentRepository incidentRepo(List<WorkflowIncidentJpaEntity> incidents) {
        return (SpringDataIncidentRepository) Proxy.newProxyInstance(
                SpringDataIncidentRepository.class.getClassLoader(),
                new Class<?>[]{SpringDataIncidentRepository.class},
                (proxy, method, args) -> switch (method.getName()) {
                    case "findById", "findByIdForUpdate" -> incidents.stream().filter(i -> Objects.equals(i.getId(), args[0])).findFirst();
                    case "findByStatus" -> incidents.stream().filter(i -> Objects.equals(i.getStatus(), args[0])).toList();
                    case "findAllByRequestIdAndStatus" -> incidents.stream().filter(i -> Objects.equals(i.getRequest().getId(), args[0]) && Objects.equals(i.getStatus(), args[1])).toList();
                    case "save", "saveAndFlush" -> args[0];
                    default -> defaultReturn(method.getReturnType());
                });
    }

    private SpringDataApprovalGroupMemberRepository groupMemberRepo(boolean bobInGroup) {
        return (SpringDataApprovalGroupMemberRepository) Proxy.newProxyInstance(
                SpringDataApprovalGroupMemberRepository.class.getClassLoader(),
                new Class<?>[]{SpringDataApprovalGroupMemberRepository.class},
                (proxy, method, args) -> switch (method.getName()) {
                    case "findEligibleApproversInGroup" -> bobInGroup ? List.of(approverA) : List.of();
                    case "existsByGroupIdAndUserIdAndGroupIsActiveTrue" -> bobInGroup && Objects.equals(args[1], 3L);
                    default -> defaultReturn(method.getReturnType());
                });
    }

    @SuppressWarnings("unchecked")
    private <T> T noopProxy(Class<T> iface) {
        return (T) Proxy.newProxyInstance(
                iface.getClassLoader(),
                new Class<?>[]{iface},
                (proxy, method, args) -> defaultReturn(method.getReturnType()));
    }

    private Object defaultReturn(Class<?> type) {
        if (type == Optional.class) return Optional.empty();
        if (type == List.class) return List.of();
        if (type == boolean.class) return false;
        if (type == long.class) return 0L;
        return null;
    }
}
