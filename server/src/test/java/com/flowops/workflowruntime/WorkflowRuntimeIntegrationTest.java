package com.flowops.workflowruntime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.approvals.api.dto.ClaimTaskRequest;
import com.flowops.approvals.api.dto.DecisionTaskRequest;
import com.flowops.approvals.application.TaskService;
import com.flowops.approvals.domain.TaskAction;
import com.flowops.bootstrap.FlowOpsApplication;
import com.flowops.requests.api.dto.CreateDraftRequest;
import com.flowops.requests.api.dto.CancelRequestDto;
import com.flowops.requests.api.dto.RequestDetailDto;
import com.flowops.requests.api.dto.SubmitRequestDto;
import com.flowops.requests.api.dto.UpdateDraftDto;
import com.flowops.requests.application.RequestService;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.workflowruntime.application.RuleEvaluator;
import com.flowops.workflowruntime.application.WorkflowTaskWriter;
import com.flowops.workflowruntime.application.ExecutionRuntime.WorkCompletion;
import com.flowops.workflowruntime.application.ExecutionWorker;
import com.flowops.workflowconfig.api.dto.WorkflowCommands;
import com.flowops.workflowconfig.application.WorkflowConfigService;
import com.flowops.workflowconfig.application.WorkflowPermissions;
import com.flowops.workflowconfig.application.WorkflowValidationException;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.domain.WorkflowKind;
import com.flowops.workflowruntime.application.WorkflowHandoffs;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.PostgreSQLContainer;

import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doCallRealMethod;
import static org.mockito.Mockito.doThrow;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(classes = FlowOpsApplication.class, properties = {
        "flowops.scheduler.sla-check-enabled=false",
        "flowops.auth.bcrypt-strength=4",
        "flowops.workflow.worker-delay-ms=3600000",
        "flowops.workflow.handoff-worker-enabled=false",
        "spring.jpa.show-sql=false",
        "logging.level.org.hibernate.SQL=WARN"
})
@AutoConfigureMockMvc
class WorkflowRuntimeIntegrationTest {
    private static PostgreSQLContainer<?> postgres;
    private static final long EMPLOYEE = 3L;
    private static final long MANAGER = 4L;
    private static final long FINANCE = 5L;
    private static final long IT = 6L;

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry properties) {
        String databaseUrl = System.getenv("FLOWOPS_RUNTIME_TEST_DB_URL");
        if (databaseUrl != null) {
            properties.add("spring.datasource.url", () -> databaseUrl);
            properties.add("spring.datasource.username", () -> System.getenv("FLOWOPS_RUNTIME_TEST_DB_USER"));
            properties.add("spring.datasource.password", () -> System.getenv("FLOWOPS_RUNTIME_TEST_DB_PASSWORD"));
            return;
        }
        postgres = new PostgreSQLContainer<>("postgres:16-alpine");
        postgres.start();
        properties.add("spring.datasource.url", postgres::getJdbcUrl);
        properties.add("spring.datasource.username", postgres::getUsername);
        properties.add("spring.datasource.password", postgres::getPassword);
    }

    @AfterAll
    static void stopDatabase() {
        if (postgres != null) postgres.stop();
    }

    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @Autowired RequestService requests;
    @Autowired TaskService tasks;
    @Autowired MockMvc mvc;
    @Autowired PasswordEncoder passwords;
    @Autowired WorkflowConfigService configurations;
    @Autowired ExecutionWorker worker;
    @Autowired WorkflowPermissions workflowPermissions;
    @Autowired WorkflowHandoffs handoffs;
    @SpyBean WorkflowTaskWriter taskWriter;
    @SpyBean RuleEvaluator rules;

    @Test
    void v2JoinsParallelApprovalsExactlyOnceAndRequiresChecklist() throws Exception {
        long workflow = publishGraph("""
                {"nodes":{
                  "START":{"kind":"FORK","joinKey":"MERGE","edges":[{"to":"FIN"},{"to":"IT"}]},
                  "FIN":{"kind":"APPROVAL","approvalMode":"ALL","approverIds":[4,5],"edges":[{"to":"MERGE"}]},
                  "IT":{"kind":"APPROVAL","approvalMode":"ANY","approverIds":[2,6],"edges":[{"to":"MERGE"}]},
                  "MERGE":{"kind":"JOIN","edges":[{"to":"DELIVER"}]},
                  "DELIVER":{"kind":"WORK","checklist":["Kiểm nhận"],"workItems":["Bàn giao"],"edges":[{"to":"END"}]},
                  "END":{"kind":"END","edges":[]}
                }}
                """);
        long request = send(workflow, procurement("5000000"));
        assertEquals(2, requests.getRequestDetail(request, EMPLOYEE).getActiveSteps().size());
        approve(pendingFor(request, MANAGER), MANAGER);
        assertEquals(2, requests.getRequestDetail(request, EMPLOYEE).getActiveSteps().size());
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            long financeTask = pendingFor(request, FINANCE);
            long itTask = pendingFor(request, IT);
            var a = executor.submit(() -> approve(financeTask, FINANCE));
            var b = executor.submit(() -> approve(itTask, IT));
            a.get(10, TimeUnit.SECONDS);
            b.get(10, TimeUnit.SECONDS);
        }
        assertEquals(1, jdbc.queryForObject("""
                select count(*) from workflow_activations where request_id = ? and step_key = 'DELIVER'
                """, Integer.class, request));
        long delivery = pendingFor(request, MANAGER);
        var decision = decision(delivery);
        decision.setWork(new WorkCompletion(List.of(), null, null));
        assertThrows(BusinessRuleException.class, () -> tasks.decideTask(delivery, decision, MANAGER, UUID.randomUUID()));
        assertFalse(tasks.getTaskDetail(delivery, MANAGER).getWorkItems().getFirst().complete());
        tasks.updateWorkItem(delivery, 1, new TaskService.WorkItemCommand(true, decision.getTaskVersion(),
                decision.getRequestVersion()), MANAGER, UUID.randomUUID());
        decision.setTaskVersion(claim(delivery).getTaskVersion());
        decision.setWork(new WorkCompletion(List.of("Kiểm nhận"), null, null));
        tasks.decideTask(delivery, decision, MANAGER, UUID.randomUUID());
        assertEquals("APPROVED", requestStatus(request));
    }

    @Test
    void v2WaitAndChildPersistAcrossWorkerInvocations() throws Exception {
        long workflow = publishGraph("""
                {"nodes":{
                  "START":{"kind":"WAIT","waitSeconds":1,"edges":[{"to":"CHILD"}]},
                  "CHILD":{"kind":"CHILD","childVersionId":1,"edges":[{"to":"END"}]},
                  "END":{"kind":"END","edges":[]}
                }}
                """);
        long parent = send(workflow, procurement("5000000"));
        assertEquals("WAIT", requests.getRequestDetail(parent, EMPLOYEE).getActiveSteps().getFirst().kind());
        jdbc.update("update workflow_activations set due_at = now() - interval '1 second' where request_id = ?", parent);
        worker.processReadySteps();
        worker.processReadySteps();
        var child = requests.getRequestDetail(parent, EMPLOYEE).getActiveSteps().getFirst();
        assertEquals("CHILD", child.kind());
        long childId = Long.parseLong(child.childRequestId());
        approve(pendingTask(childId), MANAGER);
        worker.processReadySteps();
        worker.processReadySteps();
        assertEquals("APPROVED", requestStatus(parent));
        assertEquals(1, jdbc.queryForObject("""
                select count(*) from workflow_activations where request_id = ? and step_key = 'END'
                """, Integer.class, parent));
    }

    @Test
    void approvedRequestHandsOffOnceAndKeepsTheOutcomesSeparate() throws Exception {
        var sourceSchema = mapper.readTree("""
                {"fields":[{"key":"item","label":"Thiết bị","type":"text","required":true}]}
                """);
        var targetSchema = mapper.readTree("""
                {"fields":[{"key":"equipment","label":"Thiết bị nhận","type":"text","required":true}]}
                """);
        long targetDefinition = workspaceDefinition(WorkflowKind.WORKFLOW);
        long targetVersion = handoffVersion(targetDefinition, targetSchema, """
                {"nodes":{"START":{"kind":"WORK","checklist":["Kiểm tra"],"workItems":["Bàn giao"],
                  "outputSchema":{"fields":[{"key":"result","label":"Kết quả","type":"text","required":true}]},
                  "edges":[{"to":"END"}]},"END":{"kind":"END","edges":[]}}}
                """, IT, null);
        long sourceDefinition = workspaceDefinition(WorkflowKind.REQUEST);
        long sourceVersion = handoffVersion(sourceDefinition, sourceSchema, """
                {"nodes":{"START":{"kind":"APPROVAL","edges":[{"to":"END"}]},
                  "END":{"kind":"END","edges":[]}}}
                """, MANAGER, new WorkflowCommands.Handoff(targetVersion, Map.of("equipment", "item")));
        var form = "{\"item\":\"Màn hình\"}";

        long rejected = send(sourceVersion, form);
        var reject = decision(pendingTask(rejected));
        reject.setAction(TaskAction.REJECT);
        reject.setReason("Không còn nhu cầu");
        tasks.decideTask(pendingTask(rejected), reject, MANAGER, UUID.randomUUID());
        assertNull(handoffs.forRequest(rejected, EMPLOYEE));

        long source = send(sourceVersion, form);
        approve(pendingTask(source), MANAGER);
        assertEquals("APPROVED", requestStatus(source));
        assertEquals("PENDING", handoffs.forRequest(source, EMPLOYEE).status());

        jdbc.update("UPDATE workflow_definitions SET is_active = false WHERE id = ?", targetDefinition);
        handoffs.processBatch();
        assertEquals("WORKFLOW_DISABLED", handoffs.forRequest(source, EMPLOYEE).errorCode());
        assertEquals("APPROVED", requestStatus(source));
        assertThrows(ForbiddenActionException.class, () -> handoffs.retry(source, EMPLOYEE));

        jdbc.update("UPDATE workflow_definitions SET is_active = true WHERE id = ?", targetDefinition);
        handoffs.retry(source, 1L);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var a = executor.submit(handoffs::processBatch);
            var b = executor.submit(handoffs::processBatch);
            a.get(10, TimeUnit.SECONDS);
            b.get(10, TimeUnit.SECONDS);
        }
        var transferred = handoffs.forRequest(source, EMPLOYEE);
        assertEquals("DONE", transferred.status());
        long work = Long.parseLong(transferred.targetRequestId());
        assertEquals("PENDING", transferred.targetStatus());
        assertEquals(1, count("tasks", work));
        assertEquals("Màn hình", jdbc.queryForObject("""
                SELECT v.form_data->>'equipment' FROM request_revisions v WHERE v.request_id = ?
                """, String.class, work));
        assertThrows(EntityNotFoundException.class, () -> handoffs.forRequest(source, FINANCE));
        assertNull(handoffs.forRequest(work, IT), "The assignee cannot see the linked source without its read permission");
        assertEquals(1, workflowPermissions.stages(targetDefinition, IT).getFirst().active());
        assertTrue(workflowPermissions.stageTasks(targetDefinition, "START", IT, 0, 20).getItems().getFirst().canOpenTask());
        assertTrue(workflowPermissions.stageTasks(targetDefinition, "START", FINANCE, 0, 20).getItems().isEmpty());

        long task = pendingFor(work, IT);
        var incomplete = decision(task);
        incomplete.setWork(new WorkCompletion(List.of("Kiểm tra"), null, null));
        assertThrows(BusinessRuleException.class, () -> tasks.decideTask(task, incomplete, IT, UUID.randomUUID()));
        tasks.updateWorkItem(task, 1, new TaskService.WorkItemCommand(true, incomplete.getTaskVersion(),
                incomplete.getRequestVersion()), IT, UUID.randomUUID());
        var completion = decision(task);
        completion.setWork(new WorkCompletion(List.of("Kiểm tra"), null, null));
        assertThrows(WorkflowValidationException.class, () -> tasks.decideTask(task, completion, IT, UUID.randomUUID()));
        completion.setWork(new WorkCompletion(List.of("Kiểm tra"), null, mapper.readTree("{\"result\":\"Đã bàn giao\"}")));
        tasks.decideTask(task, completion, IT, UUID.randomUUID());
        assertEquals("APPROVED", handoffs.forRequest(source, EMPLOYEE).targetStatus());
        assertEquals("Đã bàn giao", requests.getExecution(work, EMPLOYEE).getFirst().results().getFirst().value().asText());

        var start = new WorkflowHandoffs.StartCommand(
                targetVersion, "Bàn giao thủ công", mapper.readTree("{\"equipment\":\"Máy tính\"}"));
        var key = UUID.randomUUID();
        assertThrows(ForbiddenActionException.class, () -> handoffs.start(start, EMPLOYEE, key));
        var manual = handoffs.start(start, 1L, key);
        assertEquals(manual, handoffs.start(start, 1L, key));
        assertEquals("PENDING", requestStatus(Long.parseLong(manual.id())));
    }

    private long workspaceDefinition(WorkflowKind kind) {
        return Long.parseLong(configurations.createDefinition(
                new WorkflowCommands.CreateDefinition("SPACE-" + UUID.randomUUID(), "Workspace test", null, kind), 1L).getId());
    }

    private long handoffVersion(long definition, JsonNode schema, String graphJson, long assignee,
                                WorkflowCommands.Handoff handoff) throws Exception {
        var draft = configurations.createDraft(definition, new WorkflowCommands.CreateVersion(null), 1L);
        var graph = mapper.readValue(graphJson, com.flowops.workflowconfig.api.dto.ExecutionGraph.class);
        var steps = List.of("START", "END").stream().map(key -> new WorkflowCommands.Step(key, key,
                "START".equals(key) ? 1 : 2, AssigneeType.USER, assignee, null, 24, true)).toList();
        long id = Long.parseLong(draft.getId());
        var saved = configurations.updateDraft(id, new WorkflowCommands.Draft(draft.getLockVersion(), schema,
                "START", null, steps, List.of(), graph, handoff));
        configurations.publishVersion(id, saved.getLockVersion(), 1L);
        return id;
    }

    private long publishGraph(String graphJson) throws Exception {
        String code = "V2-" + UUID.randomUUID();
        var definition = configurations.createDefinition(new WorkflowCommands.CreateDefinition(code, "Graph test", null), 1L);
        var draft = configurations.createDraft(Long.valueOf(definition.getId()), new WorkflowCommands.CreateVersion(null), 1L);
        var graph = mapper.readValue(graphJson, com.flowops.workflowconfig.api.dto.ExecutionGraph.class);
        var schema = mapper.readTree("""
                {"fields":[{"key":"item","label":"Thiết bị","type":"text","required":true},
                {"key":"quantity","label":"Số lượng","type":"number","required":true},
                {"key":"amount","label":"Số tiền","type":"vnd","required":true}]}
                """);
        var order = new java.util.concurrent.atomic.AtomicInteger();
        var steps = graph.nodes().keySet().stream().map(key -> new WorkflowCommands.Step(key, key, order.incrementAndGet(),
                com.flowops.workflowconfig.domain.AssigneeType.REQUESTER_MANAGER, null, null, 24, true)).toList();
        long versionId = Long.parseLong(draft.getId());
        var saved = configurations.updateDraft(versionId, new WorkflowCommands.Draft(draft.getLockVersion(), schema,
                "START", null, steps, List.of(), graph));
        configurations.publishVersion(versionId, saved.getLockVersion(), 1L);
        return versionId;
    }

    private long pendingFor(long request, long user) {
        return jdbc.queryForObject("select id from tasks where request_id = ? and assignee_id = ? and status = 'PENDING'",
                Long.class, request, user);
    }

    private DecisionTaskRequest decision(long task) {
        var snapshot = claim(task);
        var command = new DecisionTaskRequest();
        command.setAction(TaskAction.APPROVE);
        command.setTaskVersion(snapshot.getTaskVersion());
        command.setRequestVersion(snapshot.getRequestVersion());
        command.setRevisionId(snapshot.getRevisionId());
        return command;
    }

    @Test
    void concurrentSubmitAndHttpReplayHaveOneSetOfEffects() throws Exception {
        var draft = draft(1, procurement("10000000"));
        long id = Long.parseLong(draft.getId());
        UUID key = UUID.randomUUID();
        var command = command(draft);
        var barrier = new CyclicBarrier(2);
        String employeeToken = employeeToken();

        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = executor.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                return requests.submitRequest(id, command, EMPLOYEE, key);
            });
            var second = executor.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                return requests.submitRequest(id, command, EMPLOYEE, key);
            });
            var response = first.get(20, TimeUnit.SECONDS);
            var replay = second.get(20, TimeUnit.SECONDS);
            assertEquals(mapper.valueToTree(response), mapper.valueToTree(replay));
            assertNotNull(response.getFirstSubmittedAt());
            assertEquals(response.getFirstSubmittedAt(), response.getLastSubmittedAt());
            mvc.perform(submitHttp(id, key, command, employeeToken)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.currentRevisionNo").value(1))
                    .andExpect(jsonPath("$.requestCode").value(response.getRequestCode()));
        }

        command.setEditVersion(draft.getEditVersion() + 1);
        mvc.perform(submitHttp(id, key, command, employeeToken)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REUSED"));
        mvc.perform(submitHttp(id, UUID.randomUUID(), command(draft), employeeToken)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("REQUEST_STALE"));
        assertEquals(0, count("request_edits", id));
        for (String table : List.of("request_revisions", "tasks", "request_events", "audit_logs",
                "notifications", "command_receipts")) {
            assertEquals(1, count(table, id), table);
        }
    }

    @Test
    void failureAfterTaskAndNotificationWriteRollsBackEverythingAndAllowsRetry() throws Exception {
        var draft = draft(1, procurement("10000001"));
        long id = Long.parseLong(draft.getId());
        UUID key = UUID.randomUUID();
        doAnswer(invocation -> {
            invocation.callRealMethod();
            throw new IllegalStateException("injected persistence failure");
        }).doCallRealMethod().when(taskWriter).openTask(any(), any(), any(), any(), any());

        assertThrows(IllegalStateException.class, () -> requests.submitRequest(id, command(draft), EMPLOYEE, key));
        assertEquals("DRAFT", requestStatus(id));
        assertNull(jdbc.queryForObject("select first_submitted_at from requests where id = ?", Object.class, id));
        assertEquals(1, count("request_edits", id));
        for (String table : List.of("request_revisions", "tasks", "request_events", "audit_logs",
                "notifications", "command_receipts", "workflow_incidents")) {
            assertEquals(0, count(table, id), table);
        }
        assertNotNull(requests.submitRequest(id, command(draft), EMPLOYEE, key).getFirstSubmittedAt());
    }

    @Test
    void runsThreeSeedWorkflowsAndProcurementBoundaries() throws Exception {
        for (String amount : List.of("9999999", "10000000", "10000001")) {
            long id = send(1, procurement(amount));
            approve(pendingTask(id), MANAGER);
            if (!amount.equals("9999999")) finishGroup(id, FINANCE);
            assertEquals("APPROVED", requestStatus(id));
        }
        long expense = send(2, """
                {"expenseDate":"2026-11-01","purpose":"Travel","amount":"100000","receiptUrl":"https://example.com/r"}
                """);
        approve(pendingTask(expense), MANAGER);
        finishGroup(expense, FINANCE);
        assertEquals("APPROVED", requestStatus(expense));

        long access = send(3, """
                {"systemName":"Portal","accessLevel":"Read","justification":"Work"}
                """);
        approve(pendingTask(access), MANAGER);
        finishGroup(access, IT);
        assertEquals("APPROVED", requestStatus(access));
    }

    @Test
    void missingManagerOrEmptyGroupCreatesIncidentWithoutAssigningAnAdmin() throws Exception {
        try {
            jdbc.update("update users set manager_id = null where id = ?", EMPLOYEE);
            long withoutManager = send(1, procurement("10000000"));
            assertNeedsAssignment(withoutManager);
            assertNull(jdbc.queryForObject("select source_manager_id from requests where id = ?",
                    Long.class, withoutManager));
        } finally {
            jdbc.update("update users set manager_id = ? where id = ?", MANAGER, EMPLOYEE);
        }
        try {
            jdbc.update("update users set manager_id = 1 where id = ?", EMPLOYEE);
            long withoutApproverRole = send(1, procurement("10000000"));
            assertNeedsAssignment(withoutApproverRole);
            assertEquals(1L, jdbc.queryForObject("select source_manager_id from requests where id = ?",
                    Long.class, withoutApproverRole));
        } finally {
            jdbc.update("update users set manager_id = ? where id = ?", MANAGER, EMPLOYEE);
        }
        try {
            jdbc.update("delete from approval_group_members where group_id = 1 and user_id = ?", FINANCE);
            long withoutGroup = send(1, procurement("10000000"));
            approve(pendingTask(withoutGroup), MANAGER);
            assertNeedsAssignment(withoutGroup);
        } finally {
            jdbc.update("insert into approval_group_members (group_id, user_id, assigned_by) values (1, ?, 1)", FINANCE);
        }
    }

    @Test
    void routingFailureRollsBackDecisionAndRecordsIncidentInSeparateTransaction() throws Exception {
        long id = send(1, procurement("10000000"));
        long task = pendingTask(id);
        doThrow(new IllegalArgumentException("invalid typed rule")).when(rules).evaluate(anyString(), anyString(), anyString());
        assertEquals("ROUTING_ERROR",
                assertThrows(BusinessRuleException.class, () -> approve(task, MANAGER)).getCode());
        assertEquals("PENDING", requestStatus(id));
        assertEquals(task, pendingTask(id));
        assertEquals(0, count("revision_approvals", id));
        assertEquals(1, count("workflow_incidents", id));
        assertEquals("ROUTING_ERROR", jdbc.queryForObject(
                "select incident_type from workflow_incidents where request_id = ?", String.class, id));
        assertEquals(1, jdbc.queryForObject("""
                select count(*) from notifications where request_id = ? and notification_type = 'ROUTING_ERROR'
                """, Integer.class, id));
    }

    @Test
    void skipsStaleRoutingIncidentWhenRequestWasCancelledAfterRollback() throws Exception {
        long id = send(1, procurement("10000000"));
        long task = pendingTask(id);
        doAnswer(invocation -> {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    assertEquals(STATUS_ROLLED_BACK, status);
                    try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
                        var cancel = new CancelRequestDto();
                        cancel.setReason("No longer needed");
                        cancel.setRequestVersion(version(id));
                        executor.submit(() -> requests.cancelRequest(id, cancel, EMPLOYEE, UUID.randomUUID()))
                                .get(10, TimeUnit.SECONDS);
                    } catch (Exception ex) {
                        throw new AssertionError("Could not cancel between transactions", ex);
                    }
                }
            });
            throw new IllegalArgumentException("invalid typed rule");
        }).when(rules).evaluate(anyString(), anyString(), anyString());

        assertThrows(BusinessRuleException.class, () -> approve(task, MANAGER));
        assertEquals("CANCELLED", requestStatus(id));
        assertEquals(0, count("workflow_incidents", id));
        assertEquals(0, count("revision_approvals", id));
    }

    @Test
    void oneHundredDecisionsCommitOnceThenRetryReplaysOnlyTheWinner() throws Exception {
        String approver = login(MANAGER, "manager_alice");
        String employee = employeeToken();
        long id = send(1, procurement("9999999"));
        long task = pendingTask(id);
        var snapshot = claim(task);
        var body = decisionBody(snapshot, "APPROVE", null);
        String path = "/api/v1/tasks/" + task + "/decisions";
        var keys = java.util.stream.IntStream.range(0, 100).mapToObj(index -> UUID.randomUUID()).toList();
        assertEquals(100, java.util.Set.copyOf(keys).size());
        assertEquals(403, command(path, employee, UUID.randomUUID(), body));
        var before = effects(id);

        long start = System.nanoTime();
        var results = race(keys.stream().<java.util.concurrent.Callable<Integer>>map(
                key -> () -> command(path, approver, key, body)).toList());
        var histogram = new TreeMap<Integer, Integer>();
        results.forEach(status -> histogram.merge(status, 1, Integer::sum));
        assertEquals(Map.of(200, 1, 409, 99), histogram);
        assertEquals("APPROVED", requestStatus(id));
        var after = effects(id);
        assertEquals(before.get("tasks"), after.get("tasks"));
        for (String table : List.of("revision_approvals", "request_events", "audit_logs", "notifications", "command_receipts")) {
            assertEquals(before.get(table) + 1, after.get(table), table);
        }
        UUID winner = keys.get(results.indexOf(200));
        assertEquals(200, command(path, approver, winner, body));
        assertEquals(409, command(path, approver, winner, decisionBody(snapshot, "REJECT", "Changed")));
        assertEquals(after, effects(id));
        System.out.printf("SPRINT3_RACE db=%s commands=%d http=%s durationMs=%d before=%s after=%s%n",
                jdbc.queryForObject("show server_version", String.class), keys.size(), histogram,
                TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start), before, after);
    }

    @Test
    void twoClaimsAndReassignVersusDecisionUseSameSnapshotSafely() throws Exception {
        String finance = login(FINANCE, "finance_bob");
        String other = login(2L, "approver");
        String admin = login(1L, "admin");
        jdbc.update("insert into approval_group_members (group_id, user_id, assigned_by) values (1, 2, 1)");
        try {
            long id = send(1, procurement("10000000"));
            approve(pendingTask(id), MANAGER);
            long task = pendingTask(id);
            String url = "/api/v1/tasks/" + task;
            var snapshot = claim(task);
            var body = mapper.valueToTree(snapshot);
            UUID firstKey = UUID.randomUUID();
            UUID secondKey = UUID.randomUUID();
            var outcomes = race(List.of(
                    () -> command(url + "/claim", finance, firstKey, body),
                    () -> command(url + "/claim", other, secondKey, body)));
            assertEquals(List.of(200, 409), outcomes.stream().sorted().toList());
            boolean financeWon = outcomes.get(0) == 200;
            assertEquals(200, command(url + "/claim", financeWon ? finance : other,
                    financeWon ? firstKey : secondKey, body));
            assertEquals(1, countAction("request_events", "event_type", "CLAIMED", id));

            var claimed = claim(task);
            jdbc.update("update tasks set due_at = now() - interval '1 minute' where id = ?", task);
            var due = jdbc.queryForObject("select due_at from tasks where id = ?", java.sql.Timestamp.class, task);
            var move = mapper.createObjectNode().put("newAssigneeId", financeWon ? "2" : "5")
                    .put("reason", "Coverage").put("requestVersion", claimed.getRequestVersion())
                    .put("taskVersion", claimed.getTaskVersion());
            UUID moveKey = UUID.randomUUID();
            var contested = race(List.of(
                    () -> command(url + "/reassign", admin, moveKey, move),
                    () -> command(url + "/decisions", financeWon ? finance : other, UUID.randomUUID(),
                            decisionBody(claimed, "APPROVE", null))));
            assertEquals(1, contested.stream().filter(status -> status == 200).count());
            assertEquals(due, jdbc.queryForObject("select due_at from tasks where id = ?", java.sql.Timestamp.class, task));
            assertEquals(1L, jdbc.queryForObject("select candidate_group_id from tasks where id = ?", Long.class, task));
            if (contested.get(0) == 200) {
                assertEquals(List.of(200, 403), contested);
                assertEquals(200, command(url + "/reassign", admin, moveKey, move));
                assertEquals(1, countAction("audit_logs", "action", "REASSIGNED", id));
                assertEquals(1, countAction("notifications", "notification_type", "TASK_OVERDUE", id));
            } else {
                assertEquals(List.of(409, 200), contested);
            }
            System.out.printf("SPRINT3_RACE claim=%s reassign-vs-decision=%s%n", outcomes, contested);
        } finally {
            jdbc.update("delete from approval_group_members where group_id = 1 and user_id = 2");
        }
    }

    @Test
    void cancelAndTerminalApproveHaveMutuallyExclusiveResults() throws Exception {
        String employee = employeeToken();
        String approver = login(MANAGER, "manager_alice");
        long id = send(1, procurement("9999999"));
        long task = pendingTask(id);
        var snapshot = claim(task);
        var cancelBody = mapper.createObjectNode().put("requestVersion", snapshot.getRequestVersion()).put("reason", "Cancelled");
        UUID cancelKey = UUID.randomUUID();
        String cancelUrl = "/api/v1/requests/" + id + "/cancel";
        var outcomes = race(List.of(
                () -> command(cancelUrl, employee, cancelKey, cancelBody),
                () -> command("/api/v1/tasks/" + task + "/decisions", approver, UUID.randomUUID(),
                        decisionBody(snapshot, "APPROVE", null))));
        assertEquals(List.of(200, 409), outcomes.stream().sorted().toList());
        assertEquals(outcomes.get(0) == 200 ? "CANCELLED" : "APPROVED", requestStatus(id));
        if (outcomes.get(0) == 200) assertEquals(200, command(cancelUrl, employee, cancelKey, cancelBody));
        assertEquals(1, countAction("request_events", "event_type", "CANCELLED", id)
                + countAction("request_events", "event_type", "APPROVE", id));
        System.out.printf("SPRINT3_RACE cancel-vs-approve=%s%n", outcomes);
    }

    @Test
    void recoveryOnlyReopensTheSameDecisionContextAndCanBeReplayed() throws Exception {
        String admin = login(1L, "admin");
        String approver = login(MANAGER, "manager_alice");
        String employee = employeeToken();
        long id = send(1, procurement("9999999"));
        long task = pendingTask(id);
        var before = claim(task);
        String decideUrl = "/api/v1/tasks/" + task + "/decisions";
        var decision = decisionBody(before, "APPROVE", null);
        doThrow(new IllegalArgumentException("invalid typed rule")).when(rules).evaluate(anyString(), anyString(), anyString());
        assertEquals(422, command(decideUrl, approver, UUID.randomUUID(), decision));
        assertEquals(409, command(decideUrl, approver, UUID.randomUUID(), decision));
        Long incident = jdbc.queryForObject("select id from workflow_incidents where request_id = ? and status = 'OPEN'",
                Long.class, id);
        String recoverUrl = "/api/v1/incidents/" + incident + "/recover";
        var recover = mapper.createObjectNode().put("requestVersion", before.getRequestVersion()).put("reason", "Routing service restored");
        UUID recoveryKey = UUID.randomUUID();
        assertEquals(403, command(recoverUrl, employee, UUID.randomUUID(), recover));
        assertEquals(422, command(recoverUrl, admin, recoveryKey, recover));
        assertEquals("PENDING", requestStatus(id));
        doCallRealMethod().when(rules).evaluate(anyString(), anyString(), anyString());
        assertEquals(204, command(recoverUrl, admin, recoveryKey, recover));
        assertEquals(204, command(recoverUrl, admin, recoveryKey, recover));
        assertEquals(409, command(recoverUrl, admin, UUID.randomUUID(), recover));
        assertEquals(0, count("revision_approvals", id));
        assertEquals(1, countAction("audit_logs", "action", "ROUTING_RECOVERED", id));
        assertEquals(task, pendingTask(id));
        assertEquals(before.getRevisionId(), claim(task).getRevisionId());
        assertEquals(409, command(decideUrl, approver, UUID.randomUUID(), decision));
        assertEquals(200, command(decideUrl, approver, UUID.randomUUID(), decisionBody(claim(task), "APPROVE", null)));
        assertEquals("APPROVED", requestStatus(id));
    }

    @Test
    void organizationRoleRevocationReconcilesTaskAndBlocksDecision() throws Exception {
        String admin = login(1L, "admin");
        String approver = login(MANAGER, "manager_alice");
        long id = send(1, procurement("9999999"));
        long task = pendingTask(id);
        var snapshot = claim(task);
        Long userVersion = jdbc.queryForObject("select lock_version from users where id = ?", Long.class, MANAGER);
        try {
            mvc.perform(patch("/api/v1/users/{id}", MANAGER).header("Authorization", "Bearer " + admin)
                    .contentType("application/json").content("""
                            {"lockVersion":%d,"roles":["ROLE_EMPLOYEE"]}
                            """.formatted(userVersion))).andExpect(status().isOk());
            assertNeedsAssignment(id);
            assertEquals(403, command("/api/v1/tasks/" + task + "/decisions", approver, UUID.randomUUID(),
                    decisionBody(snapshot, "APPROVE", null)));
            assertEquals(1, countAction("audit_logs", "action", "ASSIGNMENT_REVOKED", id));
        } finally {
            jdbc.update("insert into user_roles (user_id, role_id, assigned_by) values (?, 3, 1) on conflict do nothing", MANAGER);
        }
    }

    @Test
    void adminCannotReplaceSnapshotManagerAndReturnNeedsReason() throws Exception {
        String admin = login(1L, "admin");
        String approver = login(MANAGER, "manager_alice");
        long id = send(1, procurement("9999999"));
        long task = pendingTask(id);
        var snapshot = claim(task);
        String url = "/api/v1/tasks/" + task;
        var move = mapper.createObjectNode().put("newAssigneeId", "5").put("reason", "Coverage")
                .put("requestVersion", snapshot.getRequestVersion()).put("taskVersion", snapshot.getTaskVersion());
        assertEquals(422, command(url + "/reassign", admin, UUID.randomUUID(), move));
        assertEquals(403, command(url + "/decisions", admin, UUID.randomUUID(), decisionBody(snapshot, "APPROVE", null)));
        assertEquals(422, command(url + "/decisions", approver, UUID.randomUUID(),
                decisionBody(snapshot, "REQUEST_CHANGES", " ")));
        assertEquals(200, command(url + "/decisions", approver, UUID.randomUUID(),
                decisionBody(snapshot, "REQUEST_CHANGES", "Update budget")));
        assertEquals("RETURNED", requestStatus(id));
        assertEquals(1, count("request_edits", id));
    }

    @Test
    void groupReconciliationPreservesDueAtAndNotifiesOverdueReassignmentOnce() throws Exception {
        String admin = login(1L, "admin");
        String finance = login(FINANCE, "finance_bob");
        long id = send(1, procurement("10000000"));
        approve(pendingTask(id), MANAGER);
        long task = pendingTask(id);
        jdbc.update("update tasks set due_at = now() - interval '1 minute' where id = ?", task);
        var due = jdbc.queryForObject("select due_at from tasks where id = ?", java.sql.Timestamp.class, task);
        String url = "/api/v1/tasks/" + task;
        var open = claim(task);
        String groupUrl = "/api/v1/approval-groups/1";
        try {
            mvc.perform(patch(groupUrl).header("Authorization", "Bearer " + admin)
                    .contentType("application/json").content("{\"isActive\":false}")).andExpect(status().isOk());
            assertNeedsAssignment(id);
            assertEquals(403, command(url + "/claim", finance, UUID.randomUUID(), mapper.valueToTree(open)));
            mvc.perform(patch(groupUrl).header("Authorization", "Bearer " + admin)
                    .contentType("application/json").content("{\"isActive\":true}")).andExpect(status().isOk());
            var current = claim(task);
            var move = mapper.createObjectNode().put("newAssigneeId", "5").put("reason", "SLA coverage")
                    .put("requestVersion", current.getRequestVersion()).put("taskVersion", current.getTaskVersion());
            UUID key = UUID.randomUUID();
            assertEquals(200, command(url + "/reassign", admin, key, move));
            assertEquals(200, command(url + "/reassign", admin, key, move));
            assertEquals(due, jdbc.queryForObject("select due_at from tasks where id = ?", java.sql.Timestamp.class, task));
            assertEquals(1, countAction("notifications", "notification_type", "TASK_OVERDUE", id));
            assertEquals(1, countAction("audit_logs", "action", "GROUP_ASSIGNMENT_REOPENED", id));
            assertEquals(1, countAction("audit_logs", "action", "REASSIGNED", id));
            assertEquals(200, command(url + "/decisions", finance, UUID.randomUUID(),
                    decisionBody(claim(task), "REJECT", "Budget exhausted")));
            assertEquals("REJECTED", requestStatus(id));
        } finally {
            jdbc.update("update approval_groups set is_active = true where id = 1");
        }
    }

    private List<Integer> race(List<java.util.concurrent.Callable<Integer>> participants) throws Exception {
        var barrier = new CyclicBarrier(participants.size());
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var futures = participants.stream().map(command -> executor.submit(() -> {
                barrier.await(20, TimeUnit.SECONDS);
                return command.call();
            })).toList();
            var results = new java.util.ArrayList<Integer>();
            for (var future : futures) results.add(future.get(90, TimeUnit.SECONDS));
            return results;
        }
    }

    private int command(String path, String token, UUID key, com.fasterxml.jackson.databind.JsonNode body) throws Exception {
        return mvc.perform(post(path).header("Authorization", "Bearer " + token)
                .header("Idempotency-Key", key.toString()).contentType("application/json")
                .content(body.toString())).andReturn().getResponse().getStatus();
    }

    private com.fasterxml.jackson.databind.JsonNode decisionBody(ClaimTaskRequest snapshot, String action, String reason) {
        return mapper.createObjectNode().put("taskVersion", snapshot.getTaskVersion())
                .put("requestVersion", snapshot.getRequestVersion()).put("revisionId", snapshot.getRevisionId())
                .put("action", action).put("reason", reason);
    }

    private Map<String, Integer> effects(long id) {
        Map<String, Integer> result = new TreeMap<>();
        for (String table : List.of("tasks", "revision_approvals", "request_events", "audit_logs", "notifications", "command_receipts")) {
            result.put(table, count(table, id));
        }
        return result;
    }

    private int countAction(String table, String column, String action, long id) {
        return jdbc.queryForObject("select count(*) from " + table + " where request_id = ? and " + column + " = ?",
                Integer.class, id, action);
    }

    private void assertNeedsAssignment(long id) {
        assertEquals("PENDING", requestStatus(id));
        assertEquals("NEEDS_ASSIGNMENT", jdbc.queryForObject(
                "select assignment_state from tasks where id = ?", String.class, pendingTask(id)));
        assertNull(jdbc.queryForObject("select assignee_id from tasks where id = ?", Long.class, pendingTask(id)));
        assertEquals("ASSIGNMENT_REQUIRED", jdbc.queryForObject(
                "select incident_type from workflow_incidents where request_id = ? and status = 'OPEN'", String.class, id));
    }

    private String employeeToken() throws Exception {
        return login(EMPLOYEE, "employee");
    }

    private String login(long userId, String username) throws Exception {
        String password = UUID.randomUUID().toString();
        jdbc.update("update users set password_hash = ? where id = ?", passwords.encode(password), userId);
        var response = mvc.perform(post("/api/v1/auth/login")
                        .header("Origin", "http://localhost:5173")
                        .header("X-FlowOps-CSRF", "1").contentType("application/json")
                        .content(mapper.createObjectNode().put("username", username).put("password", password).toString()))
                .andExpect(status().isOk()).andReturn().getResponse();
        return mapper.readTree(response.getContentAsString()).get("accessToken").asText();
    }

    private org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder submitHttp(
            long id, UUID key, SubmitRequestDto dto, String token) throws Exception {
        return post("/api/v1/requests/{id}/submit", id).header("Authorization", "Bearer " + token)
                .header("Idempotency-Key", key.toString()).contentType("application/json")
                .content(mapper.writeValueAsString(dto));
    }

    private RequestDetailDto draft(long version, String data) throws Exception {
        var create = new CreateDraftRequest();
        create.setTitle("Runtime " + UUID.randomUUID());
        create.setWorkflowVersionId(Long.toString(version));
        var draft = requests.createDraft(create, EMPLOYEE);
        var edit = new UpdateDraftDto();
        edit.setFormData(mapper.readTree(data));
        edit.setRequestVersion(draft.getRequestVersion());
        edit.setEditVersion(draft.getEditVersion());
        requests.updateDraft(Long.parseLong(draft.getId()), edit, EMPLOYEE);
        return requests.getRequestDetail(Long.parseLong(draft.getId()), EMPLOYEE);
    }

    private SubmitRequestDto command(RequestDetailDto draft) {
        var command = new SubmitRequestDto();
        command.setRequestVersion(draft.getRequestVersion());
        command.setEditVersion(draft.getEditVersion());
        return command;
    }

    private long send(long version, String data) throws Exception {
        var draft = draft(version, data);
        long id = Long.parseLong(draft.getId());
        requests.submitRequest(id, command(draft), EMPLOYEE, UUID.randomUUID());
        return id;
    }

    private void finishGroup(long id, long approver) {
        long taskId = pendingTask(id);
        assertThrows(ForbiddenActionException.class, () -> tasks.claimTask(taskId, claim(taskId), EMPLOYEE, UUID.randomUUID()));
        tasks.claimTask(taskId, claim(taskId), approver, UUID.randomUUID());
        approve(taskId, approver);
    }

    private void approve(long taskId, long approver) {
        var decision = new DecisionTaskRequest();
        decision.setAction(TaskAction.APPROVE);
        var snapshot = claim(taskId);
        decision.setTaskVersion(snapshot.getTaskVersion());
        decision.setRequestVersion(snapshot.getRequestVersion());
        decision.setRevisionId(snapshot.getRevisionId());
        tasks.decideTask(taskId, decision, approver, UUID.randomUUID());
    }

    private Long version(long requestId) {
        return jdbc.queryForObject("select lock_version from requests where id = ?", Long.class, requestId);
    }

    private ClaimTaskRequest claim(long taskId) {
        return jdbc.queryForObject("""
                select t.lock_version, r.lock_version, t.revision_id from tasks t
                join requests r on r.id = t.request_id where t.id = ?
                """, (row, index) -> {
            var command = new ClaimTaskRequest();
            command.setTaskVersion(row.getLong(1));
            command.setRequestVersion(row.getLong(2));
            command.setRevisionId(row.getString(3));
            return command;
        }, taskId);
    }

    private long pendingTask(long requestId) {
        return jdbc.queryForObject("select id from tasks where request_id = ? and status = 'PENDING'", Long.class, requestId);
    }

    private String requestStatus(long id) {
        return jdbc.queryForObject("select status from requests where id = ?", String.class, id);
    }

    private int count(String table, long requestId) {
        return jdbc.queryForObject("select count(*) from " + table + " where request_id = ?", Integer.class, requestId);
    }

    private String procurement(String amount) {
        return """
                {"item":"Monitor","quantity":1,"amount":"%s"}
                """.formatted(amount);
    }
}
