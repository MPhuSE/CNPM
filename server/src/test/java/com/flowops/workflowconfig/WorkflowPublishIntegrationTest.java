package com.flowops.workflowconfig;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.bootstrap.FlowOpsApplication;
import com.flowops.requests.api.dto.CreateDraftRequest;
import com.flowops.requests.application.RequestService;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.*;
import com.flowops.workflowconfig.api.dto.WorkflowVersionDetailDto;
import com.flowops.workflowconfig.application.WorkflowConfigService;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.domain.TargetType;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static com.flowops.workflowconfig.domain.VersionStatus.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(classes = FlowOpsApplication.class, properties = {"spring.jpa.hibernate.ddl-auto=none", "spring.jpa.show-sql=false"})
class WorkflowPublishIntegrationTest {
    private static PostgreSQLContainer<?> postgres;

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        String url = System.getenv("FLOWOPS_TEST_JDBC_URL");
        if (url == null || url.isBlank()) {
            postgres = new PostgreSQLContainer<>("postgres:16-alpine")
                    .withDatabaseName("flowops_test").withUsername("flowops").withPassword("flowops");
            postgres.start();
            registry.add("spring.datasource.url", postgres::getJdbcUrl);
            registry.add("spring.datasource.username", postgres::getUsername);
            registry.add("spring.datasource.password", postgres::getPassword);
        } else {
            // Explicit override for running against a disposable local database without Docker.
            registry.add("spring.datasource.url", () -> url);
        }
    }

    @BeforeAll
    static void baselineCompatibility(@Autowired JdbcTemplate jdbc) {
        jdbc.execute("ALTER TABLE departments ADD COLUMN IF NOT EXISTS lock_version BIGINT NOT NULL DEFAULT 0");
        jdbc.execute("ALTER TABLE approval_groups ADD COLUMN IF NOT EXISTS lock_version BIGINT NOT NULL DEFAULT 0");
    }

    @AfterAll
    static void stopDatabase() {
        if (postgres != null) postgres.stop();
    }

    @Autowired WorkflowConfigService workflows;
    @Autowired RequestService requests;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;

    @Test
    void concurrentPublishExposesExactlyOneVersionAndKeepsExistingRequestsPinned() {
        long workflowId = createWorkflow();
        var old = publishFirst(workflowId);
        var before = requests.createDraft(requestFor(old.getId()), 3L);
        var draft = workflows.createDraft(workflowId, new CreateVersion(id(old)), 1L);

        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var first = pool.submit(() -> publishAfter(start, draft));
            var second = pool.submit(() -> publishAfter(start, draft));
            start.countDown();
            assertEquals(List.of("PUBLISHED", "STALE_WORKFLOW_VERSION"), List.of(
                    first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS)).stream().sorted().toList());
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            fail(ex);
        } catch (Exception ex) {
            fail(ex);
        }

        assertEquals(List.of(draft.getId()), workflows.getAvailableWorkflows().stream()
                .filter(w -> w.getId().equals(Long.toString(workflowId)))
                .map(w -> w.getActiveVersionId()).toList());
        assertEquals(ARCHIVED, workflows.getVersionDetail(id(old)).getStatus());
        assertEquals(PUBLISHED, workflows.getVersionDetail(id(draft)).getStatus());
        assertEquals(old.getId(), requests.getRequestDetail(Long.valueOf(before.getId()), 3L).getWorkflowVersionId());
        assertEquals("WORKFLOW_VERSION_CLOSED", assertThrows(BusinessRuleException.class,
                () -> requests.createDraft(requestFor(old.getId()), 3L)).getCode());
        assertEquals(draft.getId(), requests.createDraft(requestFor(draft.getId()), 3L).getWorkflowVersionId());

        assertThrows(DataAccessException.class, () -> jdbc.update(
                "update workflow_versions set change_note = 'mutated' where id = ?", id(old)));
        assertThrows(DataAccessException.class, () -> jdbc.update(
                "update workflow_steps set step_name = 'mutated' where workflow_version_id = ?", id(draft)));
        assertThrows(DataAccessException.class, () -> jdbc.update(
                "delete from workflow_transitions where workflow_version_id = ?", id(draft)));
    }

    @Test
    void auditInsertFailureRollsBackBothPreviouslyFlushedVersionChanges() {
        long workflowId = createWorkflow();
        var old = publishFirst(workflowId);
        var draft = workflows.createDraft(workflowId, new CreateVersion(id(old)), 1L);
        int oldAuditCount = auditCount(old);

        jdbc.execute("""
                CREATE FUNCTION test_reject_workflow_publish_audit() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN
                    IF NEW.action = 'WORKFLOW_VERSION_PUBLISHED' AND NEW.entity_id = TG_ARGV[0] THEN
                        IF (SELECT status FROM workflow_versions WHERE id = TG_ARGV[0]::bigint) = 'PUBLISHED'
                           AND (SELECT status FROM workflow_versions WHERE id = TG_ARGV[1]::bigint) = 'ARCHIVED' THEN
                            RAISE EXCEPTION 'test audit insert failure after status flushes';
                        END IF;
                        RAISE EXCEPTION 'test expected both status updates before audit';
                    END IF;
                    RETURN NEW;
                END $$;
                """);
        try {
            jdbc.execute("""
                    CREATE TRIGGER test_reject_workflow_publish_audit BEFORE INSERT ON audit_logs
                    FOR EACH ROW EXECUTE FUNCTION test_reject_workflow_publish_audit('%d', '%d')
                    """.formatted(id(draft), id(old)));
            var error = assertThrows(DataAccessException.class,
                    () -> workflows.publishVersion(id(draft), draft.getLockVersion(), 1L));
            assertTrue(error.getMostSpecificCause().getMessage().contains("test audit insert failure after status flushes"));
        } finally {
            jdbc.execute("DROP TRIGGER IF EXISTS test_reject_workflow_publish_audit ON audit_logs");
            jdbc.execute("DROP FUNCTION test_reject_workflow_publish_audit()");
        }

        var current = workflows.getVersionDetail(id(old));
        var retryable = workflows.getVersionDetail(id(draft));
        assertEquals(PUBLISHED, current.getStatus());
        assertEquals(old.getLockVersion(), current.getLockVersion());
        assertEquals(DRAFT, retryable.getStatus());
        assertEquals(draft.getLockVersion(), retryable.getLockVersion());
        assertNull(retryable.getPublishedAt());
        assertEquals(oldAuditCount, auditCount(old));
        assertEquals(0, auditCount(draft));

        workflows.publishVersion(id(draft), draft.getLockVersion(), 1L);
        assertEquals(PUBLISHED, workflows.getVersionDetail(id(draft)).getStatus());
        assertEquals(1, auditCount(draft));
    }

    @Test
    void publishRevalidatesTheStoredDraft() {
        long workflowId = createWorkflow();
        var old = publishFirst(workflowId);
        var incomplete = workflows.createDraft(workflowId, new CreateVersion(null), 1L);

        assertEquals("WORKFLOW_VALIDATION_FAILED", assertThrows(BusinessRuleException.class,
                () -> workflows.publishVersion(id(incomplete), incomplete.getLockVersion(), 1L)).getCode());
        assertEquals(PUBLISHED, workflows.getVersionDetail(id(old)).getStatus());
        assertEquals(DRAFT, workflows.getVersionDetail(id(incomplete)).getStatus());
    }

    private long createWorkflow() {
        var definition = workflows.createDefinition(new CreateDefinition("PUBLISH_TEST_" + UUID.randomUUID(),
                "Workflow publish integration test", null), 1L);
        return Long.parseLong(definition.getId());
    }

    private WorkflowVersionDetailDto publishFirst(long workflowId) {
        var draft = workflows.createDraft(workflowId, new CreateVersion(null), 1L);
        var config = new Draft(draft.getLockVersion(), mapper.createObjectNode().set("fields", mapper.createArrayNode()),
                "review", null, List.of(new Step("review", "Review", 1, AssigneeType.USER, 2L, null, 24, true)),
                List.of(new Transition("review", TargetType.END_APPROVED, null, null, true, 1)));
        var ready = workflows.updateDraft(id(draft), config);
        workflows.publishVersion(id(ready), ready.getLockVersion(), 1L);
        return workflows.getVersionDetail(id(ready));
    }

    private String publishAfter(CountDownLatch start, WorkflowVersionDetailDto draft) throws InterruptedException {
        start.await();
        try {
            workflows.publishVersion(id(draft), draft.getLockVersion(), 1L);
            return "PUBLISHED";
        } catch (ConcurrencyConflictException ex) {
            return ex.getCode();
        }
    }

    private int auditCount(WorkflowVersionDetailDto version) {
        return jdbc.queryForObject("select count(*) from audit_logs where entity_type = 'WORKFLOW_VERSION' and entity_id = ?",
                Integer.class, version.getId());
    }

    private CreateDraftRequest requestFor(String versionId) {
        var request = new CreateDraftRequest();
        request.setWorkflowVersionId(versionId);
        request.setTitle("Workflow publish integration test");
        return request;
    }

    private long id(WorkflowVersionDetailDto version) {
        return Long.parseLong(version.getId());
    }
}
