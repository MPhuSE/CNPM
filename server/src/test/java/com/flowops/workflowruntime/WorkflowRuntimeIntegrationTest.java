package com.flowops.workflowruntime;

import com.fasterxml.jackson.databind.ObjectMapper;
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
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.workflowruntime.application.RuleEvaluator;
import com.flowops.workflowruntime.application.WorkflowTaskWriter;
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
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(classes = FlowOpsApplication.class, properties = {
        "flowops.scheduler.sla-check-enabled=false",
        "flowops.auth.bcrypt-strength=4",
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
    @SpyBean WorkflowTaskWriter taskWriter;
    @SpyBean RuleEvaluator rules;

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
                        executor.submit(() -> requests.cancelRequest(id, cancel, EMPLOYEE))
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

    private void assertNeedsAssignment(long id) {
        assertEquals("PENDING", requestStatus(id));
        assertEquals("NEEDS_ASSIGNMENT", jdbc.queryForObject(
                "select assignment_state from tasks where id = ?", String.class, pendingTask(id)));
        assertNull(jdbc.queryForObject("select assignee_id from tasks where id = ?", Long.class, pendingTask(id)));
        assertEquals("ASSIGNMENT_REQUIRED", jdbc.queryForObject(
                "select incident_type from workflow_incidents where request_id = ? and status = 'OPEN'", String.class, id));
    }

    private String employeeToken() throws Exception {
        String password = UUID.randomUUID().toString();
        jdbc.update("update users set password_hash = ? where id = ?", passwords.encode(password), EMPLOYEE);
        var response = mvc.perform(post("/api/v1/auth/login")
                        .header("Origin", "http://localhost:5173")
                        .header("X-FlowOps-CSRF", "1").contentType("application/json")
                        .content(mapper.createObjectNode().put("username", "employee").put("password", password).toString()))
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
        assertThrows(ForbiddenActionException.class, () -> tasks.claimTask(taskId, new ClaimTaskRequest(), EMPLOYEE));
        tasks.claimTask(taskId, new ClaimTaskRequest(), approver);
        approve(taskId, approver);
    }

    private void approve(long taskId, long approver) {
        var decision = new DecisionTaskRequest();
        decision.setAction(TaskAction.APPROVE);
        tasks.decideTask(taskId, decision, approver);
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
