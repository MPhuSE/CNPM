package com.flowops.notifications;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.bootstrap.FlowOpsApplication;
import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.notifications.application.OverdueNotificationWriter;
import com.flowops.notifications.application.SlaNotificationScheduler;
import com.flowops.notifications.infrastructure.persistence.SlaReminderRepository;
import com.flowops.shared.application.ClockPort;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(classes = FlowOpsApplication.class, properties = {
        "flowops.scheduler.cron=-",
        "flowops.workflow.handoff-worker-enabled=false",
        "flowops.workflow.worker-delay-ms=3600000",
        "flowops.auth.bcrypt-strength=4",
        "spring.jpa.show-sql=false",
        "logging.level.org.hibernate.SQL=WARN"
})
@AutoConfigureMockMvc
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class SlaNotificationIntegrationTest {
    private static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    private static final String NOTIFICATIONS = "/api/v1/notifications";
    private static final String EMPLOYEE = "employee";
    private static final String MANAGER = "manager_alice";
    private static final String ADMIN = "admin";

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        postgres.start();
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    @AfterAll
    static void stopDatabase() {
        postgres.stop();
    }

    @Autowired JdbcTemplate jdbc;
    @Autowired NamedParameterJdbcTemplate named;
    @Autowired PlatformTransactionManager transactionManager;
    @Autowired OrganizationPolicyLock policy;
    @Autowired SpringDataTaskRepository tasks;
    @Autowired SlaReminderRepository reminders;
    @Autowired OverdueNotificationWriter writer;
    @Autowired PasswordEncoder passwords;
    @Autowired ObjectMapper mapper;
    @Autowired MockMvc mvc;

    private Instant cutoff;
    private final Map<String, String> tokens = new HashMap<>();

    @BeforeAll
    void loginFixtures() throws Exception {
        String password = UUID.randomUUID().toString();
        String hash = passwords.encode(password);
        for (String actor : List.of(EMPLOYEE, MANAGER, ADMIN)) {
            jdbc.update("update users set password_hash=? where username=?", hash, actor);
            var body = mapper.createObjectNode().put("username", actor).put("password", password);
            var result = mvc.perform(post("/api/v1/auth/login").header("Origin", "http://localhost:5173")
                    .header("X-FlowOps-CSRF", "1").contentType(MediaType.APPLICATION_JSON).content(body.toString()))
                    .andExpect(status().isOk());
            tokens.put(actor, read(result).path("accessToken").asText());
        }
    }

    @AfterEach
    void closeRemainingFixtureTasks() {
        jdbc.update("update tasks set status='CANCELLED', completed_at=now() where status='PENDING'");
    }

    @BeforeEach
    void captureCutoff() {
        cutoff = Instant.now().truncatedTo(ChronoUnit.SECONDS);
    }

    @Test
    void realSubmissionStartsSlaEvenWhenTheManagerIsInactive() throws Exception {
        var draft = read(authenticated(post("/api/v1/requests").contentType(MediaType.APPLICATION_JSON)
                .content("{\"workflowVersionId\":\"1\",\"title\":\"Missing assignee SLA\"}"), EMPLOYEE)
                .andExpect(status().isCreated()));
        String path = "/api/v1/requests/" + draft.path("id").asText();
        var form = mapper.createObjectNode().put("requestVersion", draft.path("requestVersion").asLong())
                .put("editVersion", draft.path("editVersion").asLong());
        form.set("formData", mapper.readTree("{\"item\":\"Fixture\",\"quantity\":1,\"amount\":\"5000000\"}"));
        var saved = read(authenticated(patch(path + "/draft").contentType(MediaType.APPLICATION_JSON)
                .content(form.toString()), EMPLOYEE).andExpect(status().isOk()));
        jdbc.update("update users set is_active=false where id=4");
        try {
            var submitted = read(command(path + "/submit", EMPLOYEE,
                    mapper.createObjectNode().put("requestVersion", saved.path("requestVersion").asLong())
                            .put("editVersion", saved.path("editVersion").asLong()), UUID.randomUUID())
                    .andExpect(status().isOk()));
            assertEquals("NEEDS_ASSIGNMENT", submitted.path("currentTask").path("assignmentState").asText());
            assertTrue(jdbc.queryForObject("""
                    select due_at = created_at + interval '24 hours' from tasks where id=?
                    """, Boolean.class, submitted.path("currentTask").path("id").asLong()));
        } finally {
            jdbc.update("update users set is_active=true where id=4");
        }
    }

    @Test
    void cutoffRevisionAndRecipientScopeAreRecheckedWithoutChangingTasks() {
        Instant overdue = cutoff.minusSeconds(1);
        var direct = task("ASSIGNED", 2L, null, overdue);
        var group = task("GROUP_OPEN", null, 1L, overdue);
        var needs = task("NEEDS_ASSIGNMENT", null, null, overdue);
        var notDue = task("ASSIGNED", 2L, null, cutoff.plusSeconds(1));
        var equal = task("ASSIGNED", 2L, null, cutoff);
        var noDeadline = task("ASSIGNED", 2L, null, null);
        var terminalTask = task("ASSIGNED", 2L, null, overdue);
        var terminalRequest = task("ASSIGNED", 2L, null, overdue);
        var oldRevision = task("ASSIGNED", 2L, null, overdue);
        var self = task("ASSIGNED", 3L, null, overdue);
        var inactive = task("ASSIGNED", 6L, null, overdue);
        var lostRole = task("ASSIGNED", 4L, null, overdue);
        var lostMembership = task("ASSIGNED", 5L, 2L, overdue);
        var inactiveGroup = task("GROUP_OPEN", null, 3L, overdue);
        jdbc.update("update tasks set status='CANCELLED' where id=?", terminalTask.taskId());
        jdbc.update("update requests set status='CANCELLED' where id=?", terminalRequest.requestId());
        jdbc.update("update requests set current_revision_id=? where id=?",
                revision(oldRevision.requestId(), 2), oldRevision.requestId());
        jdbc.update("insert into user_roles(user_id,role_id,assigned_by) values (3,3,1)");
        jdbc.update("insert into approval_group_members(group_id,user_id,assigned_by) values (1,2,1),(1,3,1),(1,4,1),(1,6,1)");
        jdbc.update("delete from user_roles where user_id=4 and role_id=3");
        jdbc.update("update users set is_active=false where id=6");
        jdbc.update("update approval_groups set is_active=false where id=3");
        jdbc.update("delete from approval_group_members where group_id=2 and user_id=5");
        try {
            assertEquals(4, worker(100).runTick().sent());
            assertEquals(List.of(2L), recipients(direct));
            assertEquals(List.of(2L, 5L), recipients(group));
            assertEquals(List.of(1L), recipients(needs));
            for (var excluded : List.of(notDue, equal, noDeadline, terminalTask, terminalRequest, oldRevision,
                    self, inactive, lostRole, lostMembership, inactiveGroup)) assertTrue(recipients(excluded).isEmpty());
            assertEquals(Timestamp.from(overdue), jdbc.queryForObject("select due_at from tasks where id=?",
                    Timestamp.class, direct.taskId()));
            assertEquals("PENDING", jdbc.queryForObject("select status from tasks where id=?", String.class, direct.taskId()));
            assertEquals(2, linkedSystemEvents(group));
            assertEquals(0, worker(100).runTick().attempted());
        } finally {
            jdbc.update("delete from approval_group_members where group_id=1 and user_id in (2,3,4,6)");
            jdbc.update("delete from user_roles where user_id=3 and role_id=3");
            jdbc.update("insert into user_roles(user_id,role_id,assigned_by) values (4,3,1)");
            jdbc.update("update users set is_active=true where id=6");
            jdbc.update("update approval_groups set is_active=true where id=3");
            jdbc.update("insert into approval_group_members(group_id,user_id,assigned_by) values (2,5,1)");
        }
    }

    @Test
    void lockedRequestDoesNotBlockLaterWorkAndTwoWorkersAndRestartDoNotDuplicate() throws Exception {
        var locked = task("ASSIGNED", 2L, null, cutoff.minusSeconds(3));
        var later = task("ASSIGNED", 2L, null, cutoff.minusSeconds(2));
        var laterAgain = task("NEEDS_ASSIGNMENT", null, null, cutoff.minusSeconds(1));
        var tx = new TransactionTemplate(transactionManager);
        tx.executeWithoutResult(status -> {
            jdbc.queryForObject("select id from requests where id=? for update", Long.class, locked.requestId());
            assertEquals(2, worker(2).runTick().sent());
            assertTrue(recipients(locked).isEmpty());
            assertEquals(List.of(2L), recipients(later));
            assertEquals(List.of(1L), recipients(laterAgain));
        });
        var results = race(() -> worker(2).runTick(), () -> worker(2).runTick());
        assertEquals(1, results.stream().mapToInt(SlaNotificationScheduler.TickResult::sent).sum());
        assertEquals(List.of(2L), recipients(locked));
        assertEquals(1, linkedSystemEvents(locked));
        assertEquals(0, worker(2).runTick().attempted());
    }

    @ParameterizedTest
    @ValueSource(strings = {"audit_logs", "request_events"})
    void failedHistoryWriteRollsBackReminderAndAttemptBudgetLetsBacklogAdvance(String table) {
        var first = task("ASSIGNED", 2L, null, cutoff.minusSeconds(3));
        var second = task("ASSIGNED", 2L, null, cutoff.minusSeconds(2));
        var third = task("ASSIGNED", 2L, null, cutoff.minusSeconds(1));
        String guard = table.equals("audit_logs")
                ? "action <> 'TASK_OVERDUE' or entity_id <> '%d'".formatted(first.taskId())
                : "event_type <> 'TASK_OVERDUE' or task_id <> %d".formatted(first.taskId());
        jdbc.execute("alter table " + table + " add constraint test_reject_overdue_history check (" + guard + ")");
        try {
            var run = worker(2).runTick();
            assertEquals(new SlaNotificationScheduler.TickResult(2, 1, 1, 0, 1), run);
            assertTrue(recipients(first).isEmpty());
            assertEquals(0, events(first));
            assertEquals(List.of(2L), recipients(second));
            assertTrue(recipients(third).isEmpty());
        } finally {
            jdbc.execute("alter table " + table + " drop constraint test_reject_overdue_history");
        }
        assertEquals(2, worker(2).runTick().sent());
        assertEquals(1, linkedSystemEvents(first));
        assertEquals(1, linkedSystemEvents(second));
        assertEquals(1, linkedSystemEvents(third));
    }

    @Test
    void existingDedupRowsDoNotConsumeBudgetAndBacklogCanBeMeasured() {
        final int dedup = 64;
        final int backlog = 160;
        final int future = 5_000;
        var runner = worker(40);
        for (int i = 0; i < dedup; i++) task("ASSIGNED", 2L, null, cutoff.minusSeconds(2));
        assertEquals(dedup, worker(100).runTick().sent());
        for (int i = 0; i < backlog; i++) {
            if (i % 2 == 0) task("GROUP_OPEN", null, 1L, cutoff.minusSeconds(1));
            else task("NEEDS_ASSIGNMENT", null, null, cutoff.minusSeconds(1));
        }
        futureTasks(future);
        jdbc.execute("analyze tasks");
        jdbc.execute("analyze notifications");
        String select = (String) ReflectionTestUtils.getField(SlaReminderRepository.class, "NEXT_TASK");
        var plan = named.queryForList("EXPLAIN (ANALYZE, BUFFERS) " + select,
                Map.of("cutoff", Timestamp.from(cutoff), "attempted", List.of(0L)), String.class);
        assertTrue(plan.stream().anyMatch(line -> line.contains("LockRows")));

        long started = System.nanoTime();
        for (int i = 0; i < backlog / 40; i++) assertEquals(40, runner.runTick().sent());
        long durationMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started);
        assertEquals(0, runner.runTick().attempted());
        double maxLatencyMs = jdbc.queryForObject("""
                select max(extract(epoch from n.created_at - t.due_at)) * 1000
                from notifications n join tasks t on t.id=n.task_id
                where n.notification_type='TASK_OVERDUE' and t.due_at=?
                """, Double.class, Timestamp.from(cutoff.minusSeconds(1)));
        assertTrue(maxLatencyMs >= 0 && maxLatencyMs < 300_000);
        System.out.printf("SCRUM24_BACKLOG tasks=%d recipients=%d alreadyNotified=%d notYetDue=%d batch=40 workers=1 processingMs=%d maxDueToNotificationMs=%.1f%n",
                backlog, backlog, dedup, future, durationMs, maxLatencyMs);
        System.out.println("SCRUM24_EXPLAIN\n" + String.join("\n", plan));
    }

    @Test
    void reassignRollsBackOnNotificationFailureAndRaceAndRoundTripKeepOneReminderPerPerson() throws Exception {
        var fixture = task("ASSIGNED", 5L, 1L, cutoff.minusSeconds(1));
        jdbc.update("insert into approval_group_members(group_id,user_id,assigned_by) values (1,2,1)");
        try {
            String path = "/api/v1/tasks/" + fixture.taskId() + "/reassign";
            var change = snapshot(fixture).put("newAssigneeId", "2").put("reason", "Coverage");
            UUID key = UUID.randomUUID();
            jdbc.execute("""
                    alter table notifications add constraint test_reject_reassign_reminder
                    check (notification_type <> 'TASK_OVERDUE' or task_id <> %d)
                    """.formatted(fixture.taskId()));
            try {
                command(path, ADMIN, change, key).andExpect(status().isInternalServerError());
                assertEquals(5L, assignee(fixture));
                assertTrue(recipients(fixture).isEmpty());
                assertEquals(0, jdbc.queryForObject("select count(*) from request_events where task_id=?", Integer.class, fixture.taskId()));
                assertEquals(0, jdbc.queryForObject("select count(*) from command_receipts where client_key=?", Integer.class, key));
            } finally {
                jdbc.execute("alter table notifications drop constraint test_reject_reassign_reminder");
            }

            race(() -> {
                command(path, ADMIN, change, key).andExpect(status().isOk());
                return true;
            }, () -> { worker(20).runTick(); return true; });
            assertEquals(2L, assignee(fixture));
            assertTrue(recipients(fixture).contains(2L));
            command(path, ADMIN, change, key).andExpect(status().isOk());
            command(path, ADMIN, snapshot(fixture).put("newAssigneeId", "5").put("reason", "Coverage ended"),
                    UUID.randomUUID()).andExpect(status().isOk());
            assertEquals(List.of(2L, 5L), recipients(fixture));
            assertEquals(2, linkedSystemEvents(fixture));
            assertEquals(2, jdbc.queryForObject("""
                    select count(*) from notifications where task_id=? and notification_type='TASK_REASSIGNED'
                    """, Integer.class, fixture.taskId()));
            assertEquals(Timestamp.from(cutoff.minusSeconds(1)), jdbc.queryForObject(
                    "select due_at from tasks where id=?", Timestamp.class, fixture.taskId()));
        } finally {
            jdbc.update("delete from approval_group_members where group_id=1 and user_id=2");
        }
    }

    @Test
    void schedulerRacesWithApproveAndCancelAndNeverResendsAfterClosure() throws Exception {
        for (boolean approve : List.of(true, false)) {
            var fixture = task("ASSIGNED", 4L, null, cutoff.minusSeconds(1));
            var versions = snapshot(fixture);
            race(() -> {
                if (approve) command("/api/v1/tasks/" + fixture.taskId() + "/decisions", MANAGER,
                        versions.put("action", "APPROVE"), UUID.randomUUID()).andExpect(status().isOk());
                else command("/api/v1/requests/" + fixture.requestId() + "/cancel", EMPLOYEE,
                        versions.put("reason", "Withdraw"), UUID.randomUUID()).andExpect(status().isOk());
                return true;
            }, () -> { worker(20).runTick(); return true; });
            assertEquals(approve ? "APPROVED" : "CANCELLED", jdbc.queryForObject(
                    "select status from requests where id=?", String.class, fixture.requestId()));
            int originalNotices = recipients(fixture).size();
            assertTrue(originalNotices <= 1);
            assertEquals(originalNotices, linkedSystemEvents(fixture));
            assertEquals(0, worker(20).runTick().sent());
            assertEquals(originalNotices, recipients(fixture).size());
        }
    }

    @Test
    void paginationValidationAndConcurrentMarkReadRespectOwnershipAndFirstTimestamp() throws Exception {
        mvc.perform(get(NOTIFICATIONS)).andExpect(status().isUnauthorized());
        for (var parameter : List.of(Map.entry("page", "-1"), Map.entry("page", "bad"),
                Map.entry("size", "0"), Map.entry("size", "101"), Map.entry("unread", "bad"))) {
            authenticated(get(NOTIFICATIONS).param(parameter.getKey(), parameter.getValue()), EMPLOYEE)
                    .andExpect(status().isBadRequest());
        }

        int initial = read(authenticated(get(NOTIFICATIONS).param("unread", "true"), EMPLOYEE)
                .andExpect(status().isOk())).path("total").asInt();
        var fixtureTime = Timestamp.from(Instant.now().plusSeconds(60));
        long first = notice(3L, fixtureTime);
        long second = notice(3L, fixtureTime);
        long foreign = notice(4L, fixtureTime);
        var page = read(authenticated(get(NOTIFICATIONS).param("unread", "true").param("size", "1"), EMPLOYEE)
                .andExpect(status().isOk()));
        assertEquals(initial + 2, page.path("total").asInt());
        assertEquals(second, page.path("items").get(0).path("id").asLong());
        var distant = read(authenticated(get(NOTIFICATIONS).param("unread", "true")
                .param("page", String.valueOf(Integer.MAX_VALUE)).param("size", "100"), EMPLOYEE)
                .andExpect(status().isOk()));
        assertEquals(initial + 2, distant.path("total").asInt());
        assertTrue(distant.path("items").isEmpty());
        String read = NOTIFICATIONS + "/" + second + "/read";
        authenticated(post(NOTIFICATIONS + "/" + foreign + "/read"), EMPLOYEE).andExpect(status().isNotFound());
        authenticated(post(NOTIFICATIONS + "/999999/read"), EMPLOYEE).andExpect(status().isNotFound());
        Timestamp readAt;
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var tx = new TransactionTemplate(transactionManager);
            var pending = tx.execute(status -> {
                assertEquals(200, assertDoesNotThrow(() -> mark(read)));
                var firstReadAt = jdbc.queryForObject("select read_at from notifications where id=?", Timestamp.class, second);
                int pid = jdbc.queryForObject("select pg_backend_pid()", Integer.class);
                var retry = executor.submit(() -> mark(read));
                assertDoesNotThrow(() -> awaitBlockedBy(pid));
                return new ReadRace(firstReadAt, retry);
            });
            assertEquals(200, pending.retry().get(10, TimeUnit.SECONDS));
            readAt = pending.firstReadAt();
        }
        authenticated(post(read), EMPLOYEE).andExpect(status().isOk());
        assertEquals(readAt, jdbc.queryForObject("select read_at from notifications where id=?", Timestamp.class, second));
        var readPage = read(authenticated(get(NOTIFICATIONS).param("unread", "false").param("size", "1"), EMPLOYEE)
                .andExpect(status().isOk()));
        assertEquals(second, readPage.path("items").get(0).path("id").asLong());
        var unread = read(authenticated(get(NOTIFICATIONS).param("unread", "true").param("size", "1"), EMPLOYEE)
                .andExpect(status().isOk()));
        assertEquals(initial + 1, unread.path("total").asInt());
        assertEquals(first, unread.path("items").get(0).path("id").asLong());
    }

    @Test
    void rejectsInvalidWorkBudgets() {
        assertThrows(IllegalArgumentException.class, () -> worker(0));
        assertThrows(IllegalArgumentException.class, () -> worker(1001));
    }

    private SlaNotificationScheduler worker(int budget) {
        ClockPort fixed = new ClockPort() {
            @Override public Instant now() { return cutoff; }
            @Override public LocalDate today() { return cutoff.atZone(ZoneOffset.UTC).toLocalDate(); }
        };
        return new SlaNotificationScheduler(tasks, reminders, writer, policy, fixed, transactionManager, budget);
    }

    private Fixture task(String assignment, Long assignee, Long group, Instant due) {
        long step = group == null ? 1L : 2L;
        long id = jdbc.queryForObject("""
                insert into requests(workflow_version_id, requester_id, title, status, source_manager_id,
                    current_step_id, first_submitted_at, last_submitted_at, request_code, source_context)
                values (1,3,'SLA fixture','PENDING',4,?,now(),now(),?,'{}') returning id
                """, Long.class, step, "REQ-FIXTURE-" + UUID.randomUUID());
        long revision = revision(id, 1);
        jdbc.update("update requests set current_revision_id=? where id=?", revision, id);
        long taskId = jdbc.queryForObject("""
                insert into tasks(request_id,workflow_version_id,workflow_step_id,revision_id,assignment_state,
                    assignee_id,candidate_group_id,due_at,created_at)
                values (?,1,?,?,?,?,?,?,?) returning id
                """, Long.class, id, step, revision, assignment, assignee, group,
                due == null ? null : Timestamp.from(due), Timestamp.from(cutoff.minusSeconds(3600)));
        return new Fixture(id, taskId, revision);
    }

    private long revision(long id, int number) {
        return jdbc.queryForObject("""
                insert into request_revisions(request_id,revision_no,form_data,restart_required,resume_step_id,submitted_by)
                values (?,?,'{"item":"Fixture","quantity":1,"amount":"5000000"}',true,1,3) returning id
                """, Long.class, id, number);
    }

    private List<Long> recipients(Fixture fixture) {
        return jdbc.queryForList("""
                select user_id from notifications where task_id=? and notification_type='TASK_OVERDUE' order by user_id
                """, Long.class, fixture.taskId());
    }

    private int linkedSystemEvents(Fixture fixture) {
        return jdbc.queryForObject("""
                select count(*) from notifications n join request_events e on e.event_key=n.event_key
                join audit_logs a on a.event_key=n.event_key
                where n.task_id=? and n.notification_type='TASK_OVERDUE' and a.action='TASK_OVERDUE'
                  and e.event_type='TASK_OVERDUE' and a.actor_id is null and e.actor_id is null
                  and n.message is null and e.details='{}'::jsonb
                """, Integer.class, fixture.taskId());
    }

    private int events(Fixture fixture) {
        return jdbc.queryForObject("select count(*) from request_events where task_id=? and event_type='TASK_OVERDUE'",
                Integer.class, fixture.taskId());
    }

    private long assignee(Fixture fixture) {
        return jdbc.queryForObject("select assignee_id from tasks where id=?", Long.class, fixture.taskId());
    }

    private ObjectNode snapshot(Fixture fixture) {
        return jdbc.queryForObject("""
                select r.lock_version request_version,t.lock_version task_version from tasks t
                join requests r on r.id=t.request_id where t.id=?
                """, (rs, n) -> mapper.createObjectNode().put("requestVersion", rs.getLong("request_version"))
                .put("taskVersion", rs.getLong("task_version")).put("revisionId", Long.toString(fixture.revisionId())),
                fixture.taskId());
    }

    private long notice(long recipient, Timestamp created) {
        return jdbc.queryForObject("""
                insert into notifications(event_key,user_id,notification_type,title,created_at)
                values (?,?,'TASK_ASSIGNED','SLA API fixture',?) returning id
                """, Long.class, UUID.randomUUID(), recipient, created);
    }

    private void futureTasks(int count) {
        String label = "SLA cold plan " + UUID.randomUUID();
        jdbc.update("""
                insert into requests(workflow_version_id,requester_id,title,status,current_step_id,
                    first_submitted_at,last_submitted_at,request_code,source_context)
                select 1,3,?,'PENDING',1,now(),now(),? || n,'{}' from generate_series(1,?) n
                """, label, label + "-", count);
        jdbc.update("""
                insert into request_revisions(request_id,revision_no,form_data,restart_required,resume_step_id,submitted_by)
                select id,1,'{}',true,1,3 from requests where title=?
                """, label);
        jdbc.update("""
                update requests r set current_revision_id=v.id from request_revisions v
                where r.id=v.request_id and r.title=?
                """, label);
        jdbc.update("""
                insert into tasks(request_id,workflow_version_id,workflow_step_id,revision_id,assignment_state,assignee_id,due_at)
                select id,1,1,current_revision_id,'ASSIGNED',2,? from requests where title=?
                """, Timestamp.from(cutoff.plusSeconds(3600)), label);
    }

    private void awaitBlockedBy(int pid) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (System.nanoTime() < deadline) {
            jdbc.execute("select pg_stat_clear_snapshot()");
            if (Boolean.TRUE.equals(jdbc.queryForObject("""
                    select exists(select 1 from pg_stat_activity a where ? = any(pg_blocking_pids(a.pid)))
                    """, Boolean.class, pid))) return;
            Thread.sleep(10);
        }
        fail("The concurrent read request did not wait for the first UPDATE");
    }

    private int mark(String url) throws Exception {
        return authenticated(post(url), EMPLOYEE).andReturn().getResponse().getStatus();
    }

    private ResultActions command(String path, String actor, JsonNode command, UUID key) throws Exception {
        return authenticated(post(path).header("Idempotency-Key", key.toString()).contentType(MediaType.APPLICATION_JSON)
                .content(command.toString()), actor);
    }

    private ResultActions authenticated(MockHttpServletRequestBuilder request, String actor) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + tokens.get(actor)));
    }

    private JsonNode read(ResultActions response) throws Exception {
        return mapper.readTree(response.andReturn().getResponse().getContentAsByteArray());
    }

    private <T> List<T> race(Callable<T> left, Callable<T> right) throws Exception {
        var barrier = new CyclicBarrier(2);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var a = executor.submit(() -> { barrier.await(5, TimeUnit.SECONDS); return left.call(); });
            var b = executor.submit(() -> { barrier.await(5, TimeUnit.SECONDS); return right.call(); });
            return List.of(a.get(20, TimeUnit.SECONDS), b.get(20, TimeUnit.SECONDS));
        }
    }

    private record Fixture(long requestId, long taskId, long revisionId) {}
    private record ReadRace(Timestamp firstReadAt, java.util.concurrent.Future<Integer> retry) {}
}
