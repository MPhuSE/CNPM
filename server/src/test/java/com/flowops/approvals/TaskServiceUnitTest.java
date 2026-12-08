package com.flowops.approvals;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.approvals.api.dto.ClaimTaskRequest;
import com.flowops.approvals.api.dto.TaskDetailDto;
import com.flowops.approvals.api.dto.TaskSummaryDto;
import com.flowops.approvals.application.TaskService;
import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.infrastructure.persistence.SpringDataRevisionApprovalRepository;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.audit.infrastructure.persistence.SpringDataRequestEventRepository;
import com.flowops.identity.domain.RoleCode;
import com.flowops.identity.infrastructure.persistence.RoleJpaEntity;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.notifications.infrastructure.persistence.SpringDataNotificationRepository;
import com.flowops.operations.infrastructure.persistence.SpringDataCommandReceiptRepository;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupJpaEntity;
import com.flowops.organization.infrastructure.persistence.SpringDataApprovalGroupMemberRepository;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.requests.infrastructure.persistence.RequestRevisionJpaEntity;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestEditRepository;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowDefinitionJpaEntity;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowStepJpaEntity;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowVersionJpaEntity;
import com.flowops.workflowruntime.application.AssignmentResolver;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Proxy;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

class TaskServiceUnitTest {

    private UserJpaEntity requester;
    private UserJpaEntity bob;
    private UserJpaEntity charlie;
    private UserJpaEntity admin;
    private ApprovalGroupJpaEntity financeGroup;
    private WorkflowVersionJpaEntity workflowVersion;
    private WorkflowStepJpaEntity financeStep;
    private RequestJpaEntity request;
    private RequestRevisionJpaEntity revision;
    private TaskJpaEntity groupTask;

    private final Map<Long, UserJpaEntity> usersById = new HashMap<>();
    private final List<Object> savedEvents = new ArrayList<>();
    private final List<Object> savedAudits = new ArrayList<>();
    private final List<Object> savedReceipts = new ArrayList<>();
    private long eligibleApproversCount = 2L;

    private TaskService taskService;
    private AssignmentResolver assignmentResolver;

    @SuppressWarnings("unchecked")
    private <T> T stub(Class<T> iface, InvocationHandler handler) {
        return (T) Proxy.newProxyInstance(iface.getClassLoader(), new Class<?>[]{iface}, handler);
    }

    @BeforeEach
    void setUp() {
        RoleJpaEntity empRole = new RoleJpaEntity(RoleCode.ROLE_EMPLOYEE.name(), "Employee");
        RoleJpaEntity approverRole = new RoleJpaEntity(RoleCode.ROLE_APPROVER.name(), "Approver");
        RoleJpaEntity adminRole = new RoleJpaEntity(RoleCode.ROLE_ADMIN.name(), "Admin");

        requester = new UserJpaEntity();
        requester.setId(3L);
        requester.setUsername("employee");
        requester.setFullName("Trần Thị Nhân Viên");
        requester.setIsActive(true);
        requester.setRoles(Set.of(empRole));

        bob = new UserJpaEntity();
        bob.setId(5L);
        bob.setUsername("finance_bob");
        bob.setFullName("Bob Tài Chính");
        bob.setIsActive(true);
        bob.setRoles(Set.of(approverRole));

        charlie = new UserJpaEntity();
        charlie.setId(6L);
        charlie.setUsername("it_charlie");
        charlie.setFullName("Charlie IT");
        charlie.setIsActive(true);
        charlie.setRoles(Set.of(approverRole));

        admin = new UserJpaEntity();
        admin.setId(1L);
        admin.setUsername("admin");
        admin.setFullName("Admin");
        admin.setIsActive(true);
        admin.setRoles(Set.of(adminRole, empRole));

        usersById.put(1L, admin);
        usersById.put(3L, requester);
        usersById.put(5L, bob);
        usersById.put(6L, charlie);

        financeGroup = new ApprovalGroupJpaEntity();
        financeGroup.setId(10L);
        financeGroup.setCode("FINANCE");
        financeGroup.setName("Ban Tài chính");
        financeGroup.setIsActive(true);

        WorkflowDefinitionJpaEntity def = new WorkflowDefinitionJpaEntity();
        def.setId(1L);
        def.setName("Mua sắm thiết bị");

        workflowVersion = new WorkflowVersionJpaEntity();
        workflowVersion.setId(1L);
        workflowVersion.setWorkflowDefinition(def);
        workflowVersion.setFormSchema("{\"fields\":[{\"key\":\"amount\",\"label\":\"Tổng tiền\",\"type\":\"vnd\"}]}");

        financeStep = new WorkflowStepJpaEntity();
        financeStep.setId(2L);
        financeStep.setStepName("Ban Tài chính duyệt");
        financeStep.setAssigneeType(AssigneeType.GROUP);
        financeStep.setAssigneeGroup(financeGroup);
        financeStep.setAllowRequestChanges(true);

        request = new RequestJpaEntity();
        request.setId(100L);
        request.setRequestCode("REQ-2026-000100");
        request.setTitle("Mua MacBook Pro");
        request.setRequester(requester);
        request.setWorkflowVersion(workflowVersion);
        request.setLockVersion(2L);

        revision = new RequestRevisionJpaEntity();
        revision.setId(55L);
        revision.setRequest(request);
        revision.setRevisionNo(1);
        revision.setFormData("{\"amount\":35000000,\"item\":\"MacBook Pro\"}");

        groupTask = new TaskJpaEntity();
        groupTask.setId(200L);
        groupTask.setRequest(request);
        groupTask.setWorkflowVersion(workflowVersion);
        groupTask.setWorkflowStep(financeStep);
        groupTask.setRevision(revision);
        groupTask.setStatus(TaskStatus.PENDING);
        groupTask.setAssignmentState(AssignmentState.GROUP_OPEN);
        groupTask.setCandidateGroup(financeGroup);
        groupTask.setDueAt(Instant.now().plus(24, ChronoUnit.HOURS));
        groupTask.setLockVersion(0L);

        SpringDataTaskRepository taskRepo = stub(SpringDataTaskRepository.class, (proxy, method, args) -> switch (method.getName()) {
            case "findById", "findByIdForUpdate" -> Objects.equals(args[0], 200L) ? Optional.of(groupTask) : Optional.empty();
            case "findGroupOpenInboxTasks" -> new PageImpl<>(List.of(groupTask));
            case "findByAssignmentStateAndStatusFiltered" -> new PageImpl<>(List.of());
            case "saveAndFlush" -> {
                TaskJpaEntity t = (TaskJpaEntity) args[0];
                t.setLockVersion(t.getLockVersion() + 1);
                yield t;
            }
            default -> null;
        });

        SpringDataRequestRepository requestRepo = stub(SpringDataRequestRepository.class, (proxy, method, args) -> switch (method.getName()) {
            case "findByIdForUpdate" -> Objects.equals(args[0], 100L) ? Optional.of(request) : Optional.empty();
            default -> null;
        });

        SpringDataUserRepository userRepo = stub(SpringDataUserRepository.class, (proxy, method, args) -> switch (method.getName()) {
            case "findById" -> Optional.ofNullable(usersById.get((Long) args[0]));
            default -> null;
        });

        SpringDataApprovalGroupMemberRepository groupMemberRepo = stub(SpringDataApprovalGroupMemberRepository.class, (proxy, method, args) -> switch (method.getName()) {
            case "findActiveGroupIdsByUserId" -> Objects.equals(args[0], 5L) ? List.of(10L) : List.of();
            case "existsByGroupIdAndUserIdAndGroupIsActiveTrue" -> Objects.equals(args[0], 10L) && Objects.equals(args[1], 5L);
            case "countEligibleApproversInGroup" -> eligibleApproversCount;
            default -> null;
        });

        SpringDataIncidentRepository incidentRepo = stub(SpringDataIncidentRepository.class, (proxy, method, args) -> Optional.empty());
        SpringDataCommandReceiptRepository receiptRepo = stub(SpringDataCommandReceiptRepository.class, (proxy, method, args) -> switch (method.getName()) {
            case "findByActorIdAndCommandTypeAndClientKey" -> Optional.empty();
            case "save" -> {
                savedReceipts.add(args[0]);
                yield args[0];
            }
            default -> null;
        });
        SpringDataRequestEventRepository eventRepo = stub(SpringDataRequestEventRepository.class, (proxy, method, args) -> {
            if ("save".equals(method.getName())) savedEvents.add(args[0]);
            return args[0];
        });
        SpringDataAuditLogRepository auditRepo = stub(SpringDataAuditLogRepository.class, (proxy, method, args) -> {
            if ("save".equals(method.getName())) savedAudits.add(args[0]);
            return args[0];
        });

        taskService = new TaskService(
                taskRepo,
                stub(SpringDataRevisionApprovalRepository.class, (p, m, a) -> null),
                requestRepo,
                stub(SpringDataRequestEditRepository.class, (p, m, a) -> null),
                userRepo,
                groupMemberRepo,
                incidentRepo,
                receiptRepo,
                eventRepo,
                auditRepo,
                stub(SpringDataNotificationRepository.class, (p, m, a) -> null),
                null,
                new ObjectMapper()
        );
        assignmentResolver = new AssignmentResolver(groupMemberRepo);
    }

    @Test
    void groupInboxUsesRealMembershipAndExcludesNonMembers() {
        PageResponse<TaskSummaryDto> res = taskService.getTasks("group", null, null, 5L, 0, 20);
        assertEquals(1, res.getItems().size());
        assertEquals("55", res.getItems().get(0).getRevisionId());
        assertEquals(AssignmentState.GROUP_OPEN, res.getItems().get(0).getAssignmentState());

        PageResponse<TaskSummaryDto> emptyRes = taskService.getTasks("group", null, null, 6L, 0, 20);
        assertTrue(emptyRes.getItems().isEmpty());
    }

    @Test
    void needsAssignmentFilterRequiresAdmin() {
        ForbiddenActionException ex = assertThrows(ForbiddenActionException.class,
                () -> taskService.getTasks("mine", AssignmentState.NEEDS_ASSIGNMENT, null, 5L, 0, 20));
        assertEquals("ACCESS_DENIED", ex.getCode());

        PageResponse<TaskSummaryDto> adminRes = taskService.getTasks("mine", AssignmentState.NEEDS_ASSIGNMENT, null, 1L, 0, 20);
        assertNotNull(adminRes);
    }

    @Test
    void taskDetailDeniesNoAccessAndReturnsSnapshotAndAllowedActions() {
        ForbiddenActionException ex = assertThrows(ForbiddenActionException.class,
                () -> taskService.getTaskDetail(200L, 3L));
        assertEquals("NO_ACCESS", ex.getCode());

        TaskDetailDto detail = taskService.getTaskDetail(200L, 5L);
        assertEquals("55", detail.getRevisionId());
        assertEquals(0L, detail.getTaskVersion());
        assertEquals(2L, detail.getRequestVersion());
        assertTrue(detail.getAllowedActions().contains("CLAIM"));
        assertTrue(detail.getAllowedActions().contains("VIEW"));
        assertNotNull(detail.getActionLockReason());
        assertNotNull(detail.getFormSchema());
    }

    @Test
    void claimTaskPreservesDueAtAndRejectsConcurrentOrSelfClaim() {
        Instant originalDueAt = groupTask.getDueAt();
        ClaimTaskRequest req = new ClaimTaskRequest();
        req.setTaskVersion(0L);
        req.setRequestVersion(2L);
        req.setRevisionId("55");

        ForbiddenActionException selfEx = assertThrows(ForbiddenActionException.class,
                () -> taskService.claimTask(200L, req, 3L, null));
        assertEquals("SELF_APPROVAL_FORBIDDEN", selfEx.getCode());

        String key = UUID.randomUUID().toString();
        TaskDetailDto claimed = taskService.claimTask(200L, req, 5L, key);
        assertEquals(AssignmentState.ASSIGNED, claimed.getAssignmentState());
        assertEquals(originalDueAt, claimed.getDueAt());
        assertTrue(claimed.getAllowedActions().contains("APPROVE"));
        assertEquals(1, savedEvents.size());
        assertEquals(1, savedAudits.size());
        assertEquals(1, savedReceipts.size());

        ClaimTaskRequest staleReq = new ClaimTaskRequest();
        staleReq.setTaskVersion(0L);
        staleReq.setRequestVersion(2L);
        staleReq.setRevisionId("55");
        ConcurrencyConflictException conflictEx = assertThrows(ConcurrencyConflictException.class,
                () -> taskService.claimTask(200L, staleReq, 6L, null));
        assertEquals("TASK_ALREADY_CLAIMED", conflictEx.getCode());
    }

    @Test
    void assignmentResolverMarksEmptyGroupAsNeedsAssignment() {
        eligibleApproversCount = 0L;
        RoutingResult emptyResult = new RoutingResult();
        assignmentResolver.resolveAssignment(financeStep, request, emptyResult);
        assertEquals(AssignmentState.NEEDS_ASSIGNMENT, emptyResult.getAssignmentState());

        eligibleApproversCount = 2L;
        RoutingResult openResult = new RoutingResult();
        assignmentResolver.resolveAssignment(financeStep, request, openResult);
        assertEquals(AssignmentState.GROUP_OPEN, openResult.getAssignmentState());
    }
}
