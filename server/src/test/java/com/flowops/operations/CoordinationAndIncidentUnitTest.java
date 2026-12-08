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
    void eligibleAssigneesEnforcesDec02ForGroupAndOpenForManager() {
        TaskService taskService = buildTaskService(List.of(needsAssignmentTask), List.of(), true);

        EligibleAssigneesResponseDto groupDto = taskService.getEligibleAssignees(300L, 1L);
        assertEquals("ENFORCED", groupDto.getDec02Status());
        assertEquals(1, groupDto.getCandidates().size());
        assertEquals("3", groupDto.getCandidates().get(0).getId());

        needsAssignmentTask.setWorkflowStep(managerStep);
        EligibleAssigneesResponseDto managerDto = taskService.getEligibleAssignees(300L, 1L);
        assertEquals("OPEN", managerDto.getDec02Status());
        assertTrue(managerDto.getCandidates().isEmpty());
    }

    @Test
    void reassignPreservesDueAtAndEnforcesValidationAndConflict() {
        Instant originalDueAt = needsAssignmentTask.getDueAt();
        TaskService taskService = buildTaskService(List.of(needsAssignmentTask), List.of(assignmentIncident), true);

        ReassignTaskRequest validReq = new ReassignTaskRequest();
        validReq.setNewAssigneeId("3");
        validReq.setReason("Bổ sung thành viên duyệt");
        validReq.setTaskVersion(3L);
        validReq.setRequestVersion(5L);

        taskService.reassignTask(300L, validReq, 1L, UUID.randomUUID().toString());
        assertEquals(AssignmentState.ASSIGNED, needsAssignmentTask.getAssignmentState());
        assertEquals(3L, needsAssignmentTask.getAssignee().getId());
        assertEquals(originalDueAt, needsAssignmentTask.getDueAt(), "Reassign must preserve dueAt");
        assertEquals("RESOLVED", assignmentIncident.getStatus());

        // 409 Conflict on stale taskVersion
        ReassignTaskRequest staleReq = new ReassignTaskRequest();
        staleReq.setNewAssigneeId("3");
        staleReq.setReason("Retry");
        staleReq.setTaskVersion(999L);
        staleReq.setRequestVersion(5L);
        assertThrows(ConcurrencyConflictException.class, () -> taskService.reassignTask(300L, staleReq, 1L, null));

        // 422 on inactive user
        ReassignTaskRequest inactiveReq = new ReassignTaskRequest();
        inactiveReq.setNewAssigneeId("4");
        inactiveReq.setReason("Inactive user");
        inactiveReq.setTaskVersion(3L);
        inactiveReq.setRequestVersion(5L);
        assertThrows(BusinessRuleException.class, () -> taskService.reassignTask(300L, inactiveReq, 1L, null));

        // 422 on self-approval (requester)
        ReassignTaskRequest selfReq = new ReassignTaskRequest();
        selfReq.setNewAssigneeId("2");
        selfReq.setReason("Self");
        selfReq.setTaskVersion(3L);
        selfReq.setRequestVersion(5L);
        assertThrows(BusinessRuleException.class, () -> taskService.reassignTask(300L, selfReq, 1L, null));
    }

    @Test
    void incidentDetailSanitizesTraceAndRecoverDoesNotAutoApprove() {
        WorkflowEngine okEngine = new WorkflowEngine(null, null, null) {
            @Override
            public RoutingResult evaluateNext(WorkflowStepJpaEntity currentStep, RequestJpaEntity req, RequestRevisionJpaEntity rev) {
                return RoutingResult.endApproved();
            }
        };
        IncidentService service = new IncidentService(
                incidentRepo(List.of(routingIncident)),
                requestRepo(Map.of(100L, request)),
                taskRepo(List.of(needsAssignmentTask)),
                userRepo(Map.of(1L, admin)),
                noopProxy(SpringDataCommandReceiptRepository.class),
                noopProxy(SpringDataRequestEventRepository.class),
                noopProxy(SpringDataAuditLogRepository.class),
                okEngine,
                new AssignmentResolver(null),
                new ObjectMapper()
        );

        IncidentDetailDto detail = service.getIncidentDetail(401L, 1L);
        assertFalse(detail.getDetails().containsKey("stackTrace"), "Sensitive stackTrace must be stripped");
        assertFalse(detail.getSafeTrace().contains("java.lang.RuntimeException"));
        assertEquals(2, detail.getPinnedWorkflowVersionNo());

        RecoverIncidentRequest recReq = new RecoverIncidentRequest();
        recReq.setReason("Đã kiểm tra cấu hình và context");
        recReq.setRequestVersion(5L);
        recReq.setTaskVersion(3L);

        IncidentDetailDto recovered = service.recoverIncident(401L, recReq, 1L, UUID.randomUUID().toString());
        assertEquals("RESOLVED", recovered.getStatus());
        assertEquals(RequestStatus.PENDING, request.getStatus(), "Recover must NEVER auto-approve request");
        assertEquals(21L, request.getWorkflowVersion().getId(), "Recover must keep pinned workflow_version_id");
    }

    @Test
    void recoverFailsWith422WhenRoutingStillErrors() {
        WorkflowEngine failingEngine = new WorkflowEngine(null, null, null) {
            @Override
            public RoutingResult evaluateNext(WorkflowStepJpaEntity currentStep, RequestJpaEntity req, RequestRevisionJpaEntity rev) {
                return RoutingResult.error("Không khớp nhánh");
            }
        };
        IncidentService service = new IncidentService(
                incidentRepo(List.of(routingIncident)),
                requestRepo(Map.of(100L, request)),
                taskRepo(List.of(needsAssignmentTask)),
                userRepo(Map.of(1L, admin)),
                noopProxy(SpringDataCommandReceiptRepository.class),
                noopProxy(SpringDataRequestEventRepository.class),
                noopProxy(SpringDataAuditLogRepository.class),
                failingEngine,
                new AssignmentResolver(null),
                new ObjectMapper()
        );

        RecoverIncidentRequest recReq = new RecoverIncidentRequest();
        recReq.setReason("Thử khôi phục");
        recReq.setRequestVersion(5L);

        assertThrows(BusinessRuleException.class, () -> service.recoverIncident(401L, recReq, 1L, null));
        assertEquals("OPEN", routingIncident.getStatus());
    }

    // --- Helpers ---
    private TaskService buildTaskService(List<TaskJpaEntity> tasks, List<WorkflowIncidentJpaEntity> incidents, boolean bobInGroup) {
        return new TaskService(
                taskRepo(tasks),
                noopProxy(SpringDataRevisionApprovalRepository.class),
                requestRepo(Map.of(100L, request)),
                noopProxy(SpringDataRequestEditRepository.class),
                userRepo(Map.of(1L, admin, 2L, requester, 3L, approverA, 4L, inactiveApprover)),
                groupMemberRepo(bobInGroup),
                incidentRepo(incidents),
                noopProxy(SpringDataCommandReceiptRepository.class),
                noopProxy(SpringDataRequestEventRepository.class),
                noopProxy(SpringDataAuditLogRepository.class),
                noopProxy(SpringDataNotificationRepository.class),
                new WorkflowEngine(null, null, null),
                new ObjectMapper()
        );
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
