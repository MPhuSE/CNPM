package com.flowops.requests;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.flowops.bootstrap.FlowOpsApplication;
import com.flowops.requests.api.dto.DeleteDraftDto;
import com.flowops.requests.application.RequestService;
import com.flowops.workflowconfig.api.dto.ExecutionGraph;
import com.flowops.workflowconfig.api.dto.WorkflowCommands;
import com.flowops.workflowconfig.api.dto.WorkflowVersionDetailDto;
import com.flowops.workflowconfig.application.WorkflowConfigService;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowruntime.application.ExecutionRuntime;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(classes = FlowOpsApplication.class, properties = {
        "flowops.auth.bcrypt-strength=4",
        "flowops.auth.rate-limit.ip-attempts=100",
        "flowops.scheduler.sla-check-enabled=false",
        "flowops.workflow.handoff-worker-enabled=false",
        "flowops.workflow.worker-delay-ms=3600000",
        "spring.jpa.show-sql=false",
        "logging.level.org.hibernate.SQL=WARN"
})
@AutoConfigureMockMvc
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class RequestApiIntegrationTest {
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");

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

    private static final String API = "/api/v1/requests";
    private static final String EMPLOYEE = "employee";
    private static final String ADMIN = "admin";
    private static final String MANAGER = "manager_alice";
    private static final String FINANCE = "finance_bob";
    private static final String OTHER = "it_charlie";
    private static final String APPROVER = "approver";
    private static final String BASIC_GRAPH = """
            {"nodes":{
              "START":{"kind":"APPROVAL","approvalMode":"ANY","approverIds":[4],"edges":[{"to":"END"}]},
              "END":{"kind":"END","edges":[]}
            }}
            """;
    private static final String PROCUREMENT = """
            {"item":"Fixture","quantity":1,"amount":"5000000","receiptUrl":"https://evidence.invalid/document"}
            """;

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;
    @Autowired PasswordEncoder passwords;
    @Autowired WorkflowConfigService workflows;
    @Autowired RequestService requests;
    @Autowired TransactionTemplate transactions;
    @SpyBean ExecutionRuntime execution;

    private final Map<String, String> tokens = new HashMap<>();

    @BeforeAll
    void loginFixtures() throws Exception {
        // Install a random password only in this suite's disposable database.
        String password = UUID.randomUUID().toString();
        String hash = passwords.encode(password);
        for (String user : List.of(EMPLOYEE, ADMIN, MANAGER, FINANCE, OTHER, APPROVER)) {
            jdbc.update("update users set password_hash = ? where username = ?", hash, user);
            var credentials = mapper.createObjectNode().put("username", user).put("password", password);
            var login = mvc.perform(post("/api/v1/auth/login")
                    .header("Origin", "http://localhost:5173")
                    .header("X-FlowOps-CSRF", "1")
                    .contentType(MediaType.APPLICATION_JSON).content(credentials.toString()))
                    .andExpect(status().isOk());
            tokens.put(user, read(login).path("accessToken").asText());
        }
    }

    @Test
    void draftVersionsRejectTwoTabsAndDeleteUsesRootVersionForFormOnlySave() throws Exception {
        mvc.perform(get(API)).andExpect(status().isUnauthorized());
        call(post(API), FINANCE, draftBody("1", "Approver-only"), null).andExpect(status().isForbidden());
        call(post(API), EMPLOYEE, draftBody("99999999999999999999", "Invalid ID"), null)
                .andExpect(status().isBadRequest());
        UUID key = UUID.randomUUID();
        ObjectNode body = draftBody("1", "Concurrent draft");
        JsonNode draft = read(call(post(API), EMPLOYEE, body, key).andExpect(status().isCreated()));
        String id = draft.path("id").asText();
        var snapshot = versions(draft).set("formData", mapper.readTree("{\"item\":\"Incomplete\"}"));
        assertTrue(draft.path("requestCode").isNull());
        assertTrue(draft.path("currentRevisionId").isNull());
        assertTrue(draft.path("currentTask").isNull());
        assertEquals(0, count("request_revisions", id));
        assertEquals(0, count("tasks", id));

        call(patch(path(id, "/draft")), EMPLOYEE, mapper.readTree("{\"formData\":{}}"), null)
                .andExpect(status().isBadRequest());
        call(patch(path(id, "/edit")), EMPLOYEE, snapshot, null).andExpect(status().isConflict());
        call(patch(path(id, "/draft")), ADMIN, snapshot, null).andExpect(status().isForbidden());
        call(get(path(id, "")), ADMIN, null, null).andExpect(status().isNotFound());

        var results = race(
                () -> http(patch(path(id, "/draft")), EMPLOYEE, snapshot, null),
                () -> http(patch(path(id, "/draft")), EMPLOYEE, snapshot, null));
        assertEquals(Set.of(200, 409), Set.copyOf(results));
        JsonNode updated = read(call(get(path(id, "")), EMPLOYEE, null, null).andExpect(status().isOk()));
        assertEquals(draft.path("requestVersion").asLong() + 1, updated.path("requestVersion").asLong());
        assertEquals(draft.path("editVersion").asLong() + 1, updated.path("editVersion").asLong());
        assertEquals("Incomplete", updated.path("workingCopyData").path("item").asText());

        call(delete(path(id, "")), EMPLOYEE, deletion(draft), null).andExpect(status().isConflict());
        call(delete(path(id, "")), ADMIN, deletion(updated), null).andExpect(status().isForbidden());
        call(delete(path(id, "")), EMPLOYEE, deletion(updated), null).andExpect(status().isNoContent())
                .andExpect(content().string(""));
        call(get(path(id, "")), EMPLOYEE, null, null).andExpect(status().isNotFound());
        call(post(API), EMPLOYEE, body, key).andExpect(status().isNotFound());
        call(post(API), EMPLOYEE, draftBody("1", "Other input"), key)
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REUSED"));
        assertTombstone(key);
        assertEquals(0, count("request_edits", id));
        assertEquals(1, jdbc.queryForObject("""
                select count(*) from audit_logs where action = 'REQUEST_DRAFT_DELETED'
                and entity_type = 'REQUEST' and entity_id = ? and request_id is null
                """, Integer.class, id));
        assertEquals(3, jdbc.queryForObject("""
                select count(*) from audit_logs where action = 'AUTHORIZATION_DENIED' and entity_id = ?
                """, Integer.class, id));
    }

    @Test
    void deleteRollsBackOnForeignKeyAndLeavesWorkingCopyAndReplayIntact() throws Exception {
        UUID key = UUID.randomUUID();
        var body = draftBody("1", "FK rollback");
        var draft = read(call(post(API), EMPLOYEE, body, key).andExpect(status().isCreated()));
        String id = draft.path("id").asText();
        UUID event = UUID.randomUUID();
        jdbc.update("""
                insert into audit_logs(event_key, actor_id, request_id, action, entity_type, entity_id)
                values (?, 3, ?, 'FIXTURE_REFERENCE', 'REQUEST', ?)
                """, event, Long.valueOf(id), id);
        call(delete(path(id, "")), EMPLOYEE, deletion(draft), null).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DRAFT_HAS_DEPENDENCIES"));
        assertEquals(1, count("request_edits", id));
        assertEquals(draft, read(call(post(API), EMPLOYEE, body, key).andExpect(status().isCreated())));
        // The FK fixture is append-only and stays in the disposable database.
        assertEquals(1, count("audit_logs", id));
        assertEquals(0, jdbc.queryForObject("""
                select count(*) from audit_logs where action = 'REQUEST_DRAFT_DELETED' and entity_id = ?
                """, Integer.class, id));
    }

    @Test
    void deleteRacesCreateReplayAndFreshMigrationAgainstTheSameDraft() throws Exception {
        UUID key = UUID.randomUUID();
        var body = draftBody("1", "Replay race");
        var draft = read(call(post(API), EMPLOYEE, body, key).andExpect(status().isCreated()));
        String id = draft.path("id").asText();
        var createReplay = whileTransactionBlocks(
                () -> requests.deleteDraft(Long.valueOf(id), new DeleteDraftDto(draft.path("requestVersion").asLong()), 3L),
                () -> http(post(API), EMPLOYEE, body, key));
        assertEquals(404, createReplay);
        assertTombstone(key);

        long workflow = definition();
        long original = publish(workflow, BASIC_GRAPH);
        var secondDraft = draft(EMPLOYEE, original);
        String secondId = secondDraft.path("id").asText();
        long next = publish(workflow, BASIC_GRAPH);
        UUID migrateKey = UUID.randomUUID();
        var command = versions(secondDraft).put("targetVersionId", next);
        var migration = whileTransactionBlocks(
                () -> requests.deleteDraft(Long.valueOf(secondId), new DeleteDraftDto(secondDraft.path("requestVersion").asLong()), 3L),
                () -> http(post(path(secondId, "/draft-version")), EMPLOYEE, command, migrateKey));
        assertEquals(404, migration);
        assertEquals(0, jdbc.queryForObject("select count(*) from command_receipts where client_key = ?", Integer.class, migrateKey));
    }

    @Test
    void confirmedMigrationKeepsFormAndDeletedMigrationReceiptRemainsReplayableAs404() throws Exception {
        long workflow = definition();
        long original = publish(workflow, BASIC_GRAPH);
        var draft = save(draft(EMPLOYEE, original), EMPLOYEE, "{\"item\":\"Preserved\"}");
        String id = draft.path("id").asText();
        var premature = versions(draft).put("targetVersionId", original);
        call(post(path(id, "/draft-version")), EMPLOYEE, premature, UUID.randomUUID())
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("WORKFLOW_VERSION_STILL_OPEN"));
        long next = publish(workflow, BASIC_GRAPH);
        UUID key = UUID.randomUUID();
        var migration = versions(draft).put("targetVersionId", next);
        var changed = read(call(post(path(id, "/draft-version")), EMPLOYEE, migration, key)
                .andExpect(status().isOk()));
        assertEquals(Long.toString(next), changed.path("workflowVersionId").asText());
        assertEquals("Preserved", changed.path("workingCopyData").path("item").asText());
        assertEquals(changed, read(call(post(path(id, "/draft-version")), EMPLOYEE, migration, key)
                .andExpect(status().isOk())));
        call(delete(path(id, "")), EMPLOYEE, deletion(draft), null).andExpect(status().isConflict());

        int replay = whileTransactionBlocks(
                () -> requests.deleteDraft(Long.valueOf(id), new DeleteDraftDto(changed.path("requestVersion").asLong()), 3L),
                () -> http(post(path(id, "/draft-version")), EMPLOYEE, migration, key));
        assertEquals(404, replay);
        call(post(path(id, "/draft-version")), EMPLOYEE, migration, key).andExpect(status().isNotFound());
        call(post(path(id, "/draft-version")), EMPLOYEE, migration.deepCopy().put("editVersion", 49L), key)
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REUSED"));
        assertTombstone(key);
    }

    @Test
    void publishWinsRaceWithSubmitAndMakesExplicitMigrationAvailable() throws Exception {
        long workflow = definition();
        long original = publish(workflow, BASIC_GRAPH);
        var draft = save(draft(EMPLOYEE, original), EMPLOYEE, PROCUREMENT);
        String id = draft.path("id").asText();
        var candidate = configuredVersion(workflow, BASIC_GRAPH);
        UUID key = UUID.randomUUID();
        int submit = whileTransactionBlocks(
                () -> workflows.publishVersion(Long.valueOf(candidate.getId()), candidate.getLockVersion(), 1L),
                () -> http(post(path(id, "/submit")), EMPLOYEE, versions(draft), key));
        assertEquals(409, submit);
        assertEquals(0, count("request_revisions", id));
        call(post(path(id, "/submit")), EMPLOYEE, versions(draft), key).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("WORKFLOW_VERSION_CLOSED"));

        var replacement = configuredVersion(workflow, BASIC_GRAPH);
        var command = versions(draft).put("targetVersionId", Long.parseLong(replacement.getId()));
        int migrated = whileTransactionBlocks(
                () -> workflows.publishVersion(Long.valueOf(replacement.getId()), replacement.getLockVersion(), 1L),
                () -> http(post(path(id, "/draft-version")), EMPLOYEE, command, UUID.randomUUID()));
        assertEquals(200, migrated);
        assertEquals(replacement.getId(), read(call(get(path(id, "")), EMPLOYEE, null, null)
                .andExpect(status().isOk())).path("workflowVersionId").asText());
    }

    @Test
    void submitValidatesPersistedFormByPinnedSchemaAndHasNoEffectsOnRejection() throws Exception {
        var draft = draft(EMPLOYEE, 1);
        String id = draft.path("id").asText();
        var payload = versions(draft);
        call(post(path(id, "/submit")), EMPLOYEE, payload, null).andExpect(status().isBadRequest());
        call(post(path(id, "/submit")).header("Idempotency-Key", "bad-uuid"), EMPLOYEE, payload, null)
                .andExpect(status().isBadRequest());
        var missingVersion = payload.deepCopy();
        missingVersion.remove("editVersion");
        call(post(path(id, "/submit")), EMPLOYEE, missingVersion, UUID.randomUUID())
                .andExpect(status().isBadRequest());
        var cases = Map.of(
                "item", "{}",
                "unknown", PROCUREMENT.replace("\"item\":", "\"unknown\":"),
                "receiptUrl-http", PROCUREMENT.replace("https:", "http:"),
                "receiptUrl-credentials", PROCUREMENT.replace("https://", "https://test-user:test-value@"));
        for (var entry : cases.entrySet()) {
            UUID key = UUID.randomUUID();
            // As if a legacy working copy or a later schema migration left invalid data on disk.
            jdbc.update("update request_edits set form_data = cast(? as jsonb) where request_id = ?",
                    entry.getValue(), Long.valueOf(id));
            String field = entry.getKey().split("-")[0];
            call(post(path(id, "/submit")), EMPLOYEE, payload, key).andExpect(status().isUnprocessableEntity())
                    .andExpect(jsonPath("$.details[?(@.field == 'formData." + field + "')]").isNotEmpty());
            assertEquals(0, jdbc.queryForObject("select count(*) from command_receipts where client_key = ?", Integer.class, key));
        }
        assertUntouchedDraft(id);
        var valid = save(draft, EMPLOYEE, PROCUREMENT);
        var submitted = submit(valid, EMPLOYEE, UUID.randomUUID());
        assertEquals("https://evidence.invalid/document", submitted.path("formData").path("receiptUrl").asText());
        assertEquals(1, submitted.path("currentRevisionNo").asInt());
    }

    @Test
    void deleteAndSubmitWithSameRootVersionHaveOneWinner() throws Exception {
        var draft = save(draft(EMPLOYEE, 1), EMPLOYEE, PROCUREMENT);
        String id = draft.path("id").asText();
        var result = race(
                () -> http(delete(path(id, "")), EMPLOYEE, deletion(draft), null),
                () -> http(post(path(id, "/submit")), EMPLOYEE, versions(draft), UUID.randomUUID()));
        if (result.getFirst() == 204) {
            assertEquals(List.of(204, 404), result);
            assertEquals(0, count("request_revisions", id));
        } else {
            assertEquals(List.of(409, 200), result);
            assertEquals(1, count("request_revisions", id));
            assertEquals(1, count("tasks", id));
        }
        assertEquals(0, count("request_edits", id));
    }

    @Test
    void v2RuntimeFailureRollsBackThenConcurrentRetryStartsParallelTasksExactlyOnce() throws Exception {
        long version = publish(definition(), parallelGraph());
        var draft = save(draft(EMPLOYEE, version), EMPLOYEE, PROCUREMENT);
        String id = draft.path("id").asText();
        UUID key = UUID.randomUUID();
        doAnswer(invocation -> {
            invocation.callRealMethod();
            throw new IllegalStateException("Injected after V2 activation and task writes");
        }).doCallRealMethod().when(execution).start(any(), any(), any());
        call(post(path(id, "/submit")), EMPLOYEE, versions(draft), key).andExpect(status().isInternalServerError());
        assertUntouchedDraft(id);
        assertEquals(0, count("workflow_activations", id));
        var statuses = race(
                () -> http(post(path(id, "/submit")), EMPLOYEE, versions(draft), key),
                () -> http(post(path(id, "/submit")), EMPLOYEE, versions(draft), key));
        assertEquals(List.of(200, 200), statuses);
        var replay = submit(draft, EMPLOYEE, key);
        assertEquals(2, replay.path("modelVersion").asInt());
        assertTrue(replay.path("currentTask").isNull());
        assertEquals(2, replay.path("activeSteps").size());
        assertEquals(1, count("request_revisions", id));
        assertEquals(4, count("tasks", id));
        assertEquals(1, count("command_receipts", id));
        assertEquals(0, count("request_edits", id));

        var manager = read(call(get(path(id, "")), MANAGER, null, null).andExpect(status().isOk()));
        assertTrue(manager.path("currentTask").isNull());
        assertEquals(2, manager.path("activeSteps").size());
        assertFalse(manager.has("editVersion"));
        assertEquals(List.of("VIEW"), mapper.convertValue(manager.path("allowedActions"), List.class));
        call(get(path(id, "")), FINANCE, null, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.currentTask.assignmentState").value("ASSIGNED"));
        call(get(path(id, "")), ADMIN, null, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.currentTask").isEmpty());
        var page = list(MANAGER, workflowCode(version), "VISIBLE", 0);
        assertEquals(1, page.path("total").asInt());
        assertEquals(Set.of(id), ids(page));
    }

    @Test
    void visibilityFiltersBeforePageAndCountAndUsesCurrentGroupAndRole() throws Exception {
        long version = publish(definition(), BASIC_GRAPH);
        String workflow = workflowCode(version);
        for (int index = 0; index < 22; index++) {
            var draft = save(draft(EMPLOYEE, version), EMPLOYEE, PROCUREMENT);
            submit(draft, EMPLOYEE, UUID.randomUUID());
        }
        // Add newer drafts that the Approver must not see or count.
        for (int index = 0; index < 3; index++) draft(EMPLOYEE, version);
        var own = draft(MANAGER, version);
        var first = list(MANAGER, workflow, "VISIBLE", 0);
        var second = list(MANAGER, workflow, "VISIBLE", 1);
        assertEquals(23, first.path("total").asInt());
        assertEquals(23, second.path("total").asInt());
        assertEquals(20, first.path("size").asInt());
        assertEquals(20, first.path("items").size());
        assertEquals(3, second.path("items").size());
        assertEquals(own.path("id"), first.path("items").get(0).path("id"));
        var unique = new HashSet<String>();
        for (var page : List.of(first, second)) for (var item : page.path("items")) assertTrue(unique.add(item.path("id").asText()));
        assertEquals(1, list(MANAGER, workflow, null, 0).path("total").asInt());
        assertEquals(22, list(ADMIN, workflow, "VISIBLE", 0).path("total").asInt());
        assertEquals(25, list(EMPLOYEE, workflow, null, 0).path("total").asInt());

        var groupDraft = save(draft(EMPLOYEE, 1), EMPLOYEE, PROCUREMENT.replace("5000000", "15000000"));
        var grouped = submit(groupDraft, EMPLOYEE, UUID.randomUUID());
        String id = grouped.path("id").asText();
        decide(grouped, MANAGER, "APPROVE", null);
        call(get(path(id, "")), FINANCE, null, null).andExpect(status().isOk());
        assertTrue(ids(list(FINANCE, "PROCUREMENT", "VISIBLE", 0)).contains(id));
        jdbc.update("delete from approval_group_members where user_id=5 and group_id=1");
        try {
            call(get(path(id, "")), FINANCE, null, null).andExpect(status().isNotFound());
            assertFalse(ids(list(FINANCE, "PROCUREMENT", "VISIBLE", 0)).contains(id));
        } finally {
            jdbc.update("insert into approval_group_members(user_id, group_id, assigned_by) values (5,1,1)");
        }
        jdbc.update("delete from user_roles where user_id=4 and role_id=3");
        try {
            assertEquals(1, list(MANAGER, workflow, "VISIBLE", 0).path("total").asInt());
        } finally {
            jdbc.update("insert into user_roles(user_id, role_id, assigned_by) values (4,3,1)");
        }
    }

    @Test
    void returnedEditAndResubmitPreserveSnapshotAndKeepWorkingCopyPrivate() throws Exception {
        var draft = save(draft(EMPLOYEE, 1), EMPLOYEE, PROCUREMENT);
        var submitted = submit(draft, EMPLOYEE, UUID.randomUUID());
        String id = submitted.path("id").asText();
        String revisionId = submitted.path("currentRevisionId").asText();
        decide(submitted, MANAGER, "REQUEST_CHANGES", "Bổ sung chứng từ");
        var edit = read(call(get(path(id, "/edit")), EMPLOYEE, null, null).andExpect(status().isOk()));
        var patchBody = versions(edit).set("formData", mapper.readTree(PROCUREMENT.replace("Fixture", "Amended")));
        call(patch(path(id, "/draft")), EMPLOYEE, patchBody, null).andExpect(status().isConflict());
        var titleChange = ((ObjectNode) patchBody).deepCopy().put("title", "This title would leak");
        call(patch(path(id, "/edit")), EMPLOYEE, titleChange, null).andExpect(status().isUnprocessableEntity());
        var edited = read(call(patch(path(id, "/edit")), EMPLOYEE, patchBody, null).andExpect(status().isOk()));
        assertEquals("Amended", edited.path("workingCopyData").path("item").asText());

        var admin = read(call(get(path(id, "")), ADMIN, null, null).andExpect(status().isOk()));
        assertFalse(admin.has("editVersion"));
        assertTrue(admin.path("workingCopyData").isNull());
        assertEquals("Fixture", admin.path("formData").path("item").asText());
        assertEquals(List.of("VIEW"), mapper.convertValue(admin.path("allowedActions"), List.class));
        call(get(path(id, "/edit")), ADMIN, null, null).andExpect(status().isNotFound());
        call(get(path(id, "/revisions/" + revisionId)), ADMIN, null, null)
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(revisionId))
                .andExpect(jsonPath("$.formData.item").value("Fixture"))
                .andExpect(jsonPath("$.formSchema.fields").isArray());
        call(get(path(id, "/revisions/" + revisionId)), MANAGER, null, null).andExpect(status().isNotFound());
        call(delete(path(id, "")), EMPLOYEE, deletion(edited), null).andExpect(status().isConflict());

        call(post(path(id, "/resubmit")), EMPLOYEE, versions(edited).put("baseRevisionId", revisionId), UUID.randomUUID())
                .andExpect(status().isOk()).andExpect(jsonPath("$.currentRevisionNo").value(2))
                .andExpect(jsonPath("$.formData.item").value("Amended"));
        call(get(path(id, "/revisions")), EMPLOYEE, null, null)
                .andExpect(status().isOk()).andExpect(jsonPath("$[1].id").value(revisionId));
    }

    @Test
    void swaggerShowsDeleteBodyAndTypedRevisionResponse() throws Exception {
        var swagger = read(mvc.perform(get("/v3/api-docs")).andExpect(status().isOk()));
        var paths = swagger.path("paths");
        assertTrue(paths.path(API + "/{id}").path("delete").path("requestBody").path("required").asBoolean());
        var revision = paths.path(API + "/{id}/revisions/{revisionId}").path("get")
                .path("responses").path("200").path("content").path("*/*").path("schema");
        assertEquals("#/components/schemas/RequestRevisionDetail", revision.path("$ref").asText());
        var schema = swagger.path("components").path("schemas").path("RequestRevisionDetail").path("properties");
        assertTrue(schema.has("id"));
        assertTrue(schema.has("effectiveApprovals"));
    }

    @Test
    void revisionProvenanceAndV2GrantsDoNotExpandTaskOrListPermission() throws Exception {
        long definition = definition();
        long version = publish(definition, BASIC_GRAPH);
        var ownOnly = draft(EMPLOYEE, version);
        var submitted = submit(save(draft(EMPLOYEE, version), EMPLOYEE, PROCUREMENT), EMPLOYEE, UUID.randomUUID());
        String id = submitted.path("id").asText();
        String revisionId = submitted.path("currentRevisionId").asText();
        call(get(path(ownOnly.path("id").asText(), "/revisions/" + revisionId)), EMPLOYEE, null, null)
                .andExpect(status().isNotFound());
        call(get(path(id, "/revisions")), OTHER, null, null).andExpect(status().isNotFound());

        jdbc.update("insert into request_followers(request_id,user_id) values (?,6)", Long.valueOf(id));
        jdbc.update("insert into workflow_permissions(workflow_id,user_id,step_key) values (?,2,'START')", definition);
        jdbc.update("insert into workflow_permissions(workflow_id,user_id,step_key) values (?,5,'')", definition);
        call(get(path(id, "")), OTHER, null, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.currentTask").isEmpty());
        call(get(path(id, "")), APPROVER, null, null).andExpect(status().isOk());
        call(get(path(id, "")), FINANCE, null, null).andExpect(status().isOk());
        call(get(path(ownOnly.path("id").asText(), "")), FINANCE, null, null).andExpect(status().isNotFound());
        assertFalse(ids(list(OTHER, null, "VISIBLE", 0)).contains(id));
        assertFalse(ids(list(FINANCE, null, "VISIBLE", 0)).contains(id));
        var owner = read(call(get(path(id, "")), EMPLOYEE, null, null).andExpect(status().isOk()));
        call(get("/api/v1/tasks/" + owner.path("currentTask").path("id").asText()), OTHER, null, null)
                .andExpect(status().isNotFound());

        var legacy = submit(save(draft(EMPLOYEE, 1), EMPLOYEE, PROCUREMENT), EMPLOYEE, UUID.randomUUID());
        String legacyId = legacy.path("id").asText();
        String legacyRev = legacy.path("currentRevisionId").asText();
        String task = legacy.path("currentTask").path("id").asText();
        decide(legacy, MANAGER, "APPROVE", null);
        call(get(path(legacyId, "/revisions/" + legacyRev)), EMPLOYEE, null, null)
                .andExpect(status().isOk()).andExpect(jsonPath("$.effectiveApprovals[0].sourceTaskId").value(task))
                .andExpect(jsonPath("$.effectiveApprovals[0].isInherited").value(false));
        call(get(path(legacyId, "/revisions/" + legacyRev)), MANAGER, null, null).andExpect(status().isNotFound());
        assertFalse(ids(list(MANAGER, "PROCUREMENT", "VISIBLE", 0)).contains(legacyId));
    }

    private JsonNode draft(String user, long version) throws Exception {
        return read(call(post(API), user, draftBody(Long.toString(version), "Request fixture " + UUID.randomUUID()), null)
                .andExpect(status().isCreated()));
    }

    private JsonNode save(JsonNode draft, String user, String data) throws Exception {
        return read(call(patch(path(draft.path("id").asText(), "/draft")), user,
                versions(draft).set("formData", mapper.readTree(data)), null).andExpect(status().isOk()));
    }

    private JsonNode submit(JsonNode draft, String user, UUID key) throws Exception {
        return read(call(post(path(draft.path("id").asText(), "/submit")), user, versions(draft), key)
                .andExpect(status().isOk()));
    }

    private void decide(JsonNode request, String user, String action, String reason) throws Exception {
        var task = request.path("currentTask");
        var body = mapper.createObjectNode().put("requestVersion", request.path("requestVersion").asLong())
                .put("taskVersion", task.path("taskVersion").asLong()).put("revisionId", request.path("currentRevisionId").asText())
                .put("action", action).put("reason", reason);
        call(post("/api/v1/tasks/" + task.path("id").asText() + "/decisions"), user, body, UUID.randomUUID())
                .andExpect(status().isOk());
    }

    private JsonNode list(String user, String workflow, String scope, int page) throws Exception {
        var request = get(API).param("page", Integer.toString(page));
        if (workflow != null) request.param("workflow", workflow);
        if (scope != null) request.param("scope", scope);
        return read(call(request, user, null, null).andExpect(status().isOk()));
    }

    private Set<String> ids(JsonNode page) {
        var ids = new HashSet<String>();
        page.path("items").forEach(item -> ids.add(item.path("id").asText()));
        return ids;
    }

    private void assertUntouchedDraft(String id) {
        assertEquals("DRAFT", jdbc.queryForObject("select status from requests where id = ?", String.class, Long.valueOf(id)));
        assertNull(jdbc.queryForObject("select request_code from requests where id = ?", String.class, Long.valueOf(id)));
        assertEquals(1, count("request_edits", id));
        for (String table : List.of("request_revisions", "tasks", "request_events", "audit_logs",
                "notifications", "command_receipts", "workflow_incidents")) {
            assertEquals(0, count(table, id), table);
        }
    }

    private int count(String table, String id) {
        return jdbc.queryForObject("select count(*) from " + table + " where request_id = ?", Integer.class, Long.valueOf(id));
    }

    private void assertTombstone(UUID key) {
        assertTrue(Boolean.TRUE.equals(jdbc.queryForObject("""
                select request_id is null and response_code=404 and completed_at is not null
                   and response_body = '{"draftDeleted":true}'::jsonb and length(payload_hash) = 64
                from command_receipts where client_key=?
                """, Boolean.class, key)));
    }

    private long definition() {
        return Long.parseLong(workflows.createDefinition(new WorkflowCommands.CreateDefinition(
                "REQUEST-TEST-" + UUID.randomUUID(), "Request fixture", null), 1L).getId());
    }

    private String workflowCode(long version) {
        return jdbc.queryForObject("""
                select d.code from workflow_definitions d join workflow_versions v on v.workflow_definition_id=d.id
                where v.id=?
                """, String.class, version);
    }

    private long publish(long definition, String graph) throws Exception {
        var version = configuredVersion(definition, graph);
        workflows.publishVersion(Long.valueOf(version.getId()), version.getLockVersion(), 1L);
        return Long.parseLong(version.getId());
    }

    private WorkflowVersionDetailDto configuredVersion(long definition, String graphJson) throws Exception {
        var version = workflows.createDraft(definition, new WorkflowCommands.CreateVersion(null), 1L);
        var graph = mapper.readValue(graphJson, ExecutionGraph.class);
        var schema = mapper.readTree("""
                {"fields":[
                 {"key":"item","label":"Device","type":"text","required":true},
                 {"key":"quantity","label":"Quantity","type":"number","required":true},
                 {"key":"amount","label":"Amount","type":"vnd","required":true},
                 {"key":"receiptUrl","label":"Evidence","type":"url","required":false}
                ]}
                """);
        var order = new AtomicInteger();
        var steps = graph.nodes().keySet().stream().map(key -> new WorkflowCommands.Step(key, key,
                order.incrementAndGet(), AssigneeType.REQUESTER_MANAGER, null, null, 24, true)).toList();
        return workflows.updateDraft(Long.valueOf(version.getId()), new WorkflowCommands.Draft(version.getLockVersion(),
                schema, "START", null, steps, List.of(), graph));
    }

    private String parallelGraph() {
        return """
                {"nodes":{
                  "START":{"kind":"FORK","joinKey":"JOIN","edges":[{"to":"FIN"},{"to":"IT"}]},
                  "FIN":{"kind":"APPROVAL","approvalMode":"ALL","approverIds":[4,5],"edges":[{"to":"JOIN"}]},
                  "IT":{"kind":"APPROVAL","approvalMode":"ANY","approverIds":[4,6],"edges":[{"to":"JOIN"}]},
                  "JOIN":{"kind":"JOIN","edges":[{"to":"END"}]},
                  "END":{"kind":"END","edges":[]}
                }}
                """;
    }

    private List<Integer> race(Callable<Integer> first, Callable<Integer> second) throws Exception {
        var barrier = new CyclicBarrier(2);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var a = executor.submit(() -> { barrier.await(5, TimeUnit.SECONDS); return first.call(); });
            var b = executor.submit(() -> { barrier.await(5, TimeUnit.SECONDS); return second.call(); });
            return List.of(a.get(15, TimeUnit.SECONDS), b.get(15, TimeUnit.SECONDS));
        }
    }

    private int whileTransactionBlocks(Runnable change, Callable<Integer> competingRequest) throws Exception {
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var result = transactions.execute(tx -> {
                change.run();
                int pid = jdbc.queryForObject("select pg_backend_pid()", Integer.class);
                var future = executor.submit(competingRequest);
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(8);
                while (System.nanoTime() < deadline && !future.isDone()) {
                    boolean blocked = Boolean.TRUE.equals(jdbc.queryForObject("""
                            select exists(select 1 from pg_stat_activity a where ? = any(pg_blocking_pids(a.pid)))
                            """, Boolean.class, pid));
                    if (blocked) return future;
                    try {
                        Thread.sleep(10);
                    } catch (InterruptedException ex) {
                        Thread.currentThread().interrupt();
                        throw new AssertionError(ex);
                    }
                }
                fail("Competing request did not wait on the transaction lock");
                return future;
            });
            return result.get(15, TimeUnit.SECONDS);
        }
    }

    private ObjectNode draftBody(String version, String title) {
        return mapper.createObjectNode().put("workflowVersionId", version).put("title", title);
    }

    private ObjectNode versions(JsonNode source) {
        return deletion(source).put("editVersion", source.path("editVersion").asLong());
    }

    private ObjectNode deletion(JsonNode source) {
        return mapper.createObjectNode().put("requestVersion", source.path("requestVersion").asLong());
    }

    private String path(String id, String suffix) {
        return API + "/" + id + suffix;
    }

    private ResultActions call(MockHttpServletRequestBuilder request, String user, JsonNode body, UUID key) throws Exception {
        request.header("Authorization", "Bearer " + tokens.get(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(body.toString());
        if (key != null) request.header("Idempotency-Key", key.toString());
        return mvc.perform(request);
    }

    private int http(MockHttpServletRequestBuilder request, String user, JsonNode body, UUID key) throws Exception {
        return call(request, user, body, key).andReturn().getResponse().getStatus();
    }

    private JsonNode read(ResultActions response) throws Exception {
        return mapper.readTree(response.andReturn().getResponse().getContentAsByteArray());
    }
}
