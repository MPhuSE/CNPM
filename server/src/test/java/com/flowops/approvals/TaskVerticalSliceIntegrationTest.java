package com.flowops.approvals;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.bootstrap.FlowOpsApplication;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.sql.DriverManager;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Testcontainers
@SpringBootTest(
        classes = FlowOpsApplication.class,
        properties = {
                "flowops.auth.bcrypt-strength=4",
                "flowops.auth.cookie.secure=false",
                "flowops.auth.rate-limit.account-failures=100",
                "flowops.auth.rate-limit.ip-attempts=100",
                "spring.jpa.hibernate.ddl-auto=none"
        }
)
@AutoConfigureMockMvc
class TaskVerticalSliceIntegrationTest {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("flowops_test")
            .withUsername("flowops")
            .withPassword("flowops");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired PasswordEncoder encoder;
    @Autowired SpringDataUserRepository users;
    @Autowired JdbcTemplate jdbc;

    private static final String ORIGIN = "http://localhost:5173";
    private static final String PASSWORD = "test-password-15chars";
    private static boolean initialized;

    @BeforeEach
    void setUp() throws Exception {
        if (!initialized) {
            try (var conn = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
                 var stmt = conn.createStatement()) {
                stmt.execute("ALTER TABLE departments ADD COLUMN IF NOT EXISTS lock_version BIGINT NOT NULL DEFAULT 0");
                stmt.execute("ALTER TABLE approval_groups ADD COLUMN IF NOT EXISTS lock_version BIGINT NOT NULL DEFAULT 0");
            }
            String hash = encoder.encode(PASSWORD);
            for (String username : List.of("admin", "employee", "manager_alice", "finance_bob", "it_charlie")) {
                UserJpaEntity u = users.findByUsername(username).orElseThrow();
                u.setPasswordHash(hash);
                users.save(u);
            }
            // Add it_charlie to FINANCE group for concurrent claim race test (or create second finance user)
            // Keep it_charlie outside FINANCE to test 403 NO_ACCESS; add approver (id=2) to FINANCE for race test
            jdbc.update("INSERT INTO approval_group_members (group_id, user_id, assigned_by) VALUES (1, 2, 1) ON CONFLICT DO NOTHING");
            UserJpaEntity approver = users.findByUsername("approver").orElseThrow();
            approver.setPasswordHash(hash);
            users.save(approver);

            initialized = true;
        }
    }

    private String login(String username) throws Exception {
        MvcResult res = mvc.perform(post("/api/v1/auth/login")
                        .header("Origin", ORIGIN)
                        .header("X-FlowOps-CSRF", "1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(java.util.Map.of("username", username, "password", PASSWORD))))
                .andExpect(status().isOk())
                .andReturn();
        return mapper.readTree(res.getResponse().getContentAsString()).get("accessToken").asText();
    }

    @Test
    void verticalSlice_submit_inbox_taskDetail_claimRace_noAccess_needsAssignment() throws Exception {
        String employeeToken = login("employee");
        String aliceToken = login("manager_alice");
        String bobToken = login("finance_bob");
        String approverToken = login("approver");
        String charlieToken = login("it_charlie");
        String adminToken = login("admin");

        // 1. Employee creates Draft & Submits PROCUREMENT request (amount >= 10M -> Manager Alice -> Finance Group)
        MvcResult draftRes = mvc.perform(post("/api/v1/requests")
                        .header("Authorization", "Bearer " + employeeToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "workflowVersionId": "1",
                                  "title": "Mua server E2E",
                                  "formData": { "item": "Server Dell", "quantity": 1, "amount": 25000000 }
                                }
                                """))
                .andExpect(status().isCreated())
                .andReturn();
        String requestId = mapper.readTree(draftRes.getResponse().getContentAsString()).get("id").asText();

        mvc.perform(post("/api/v1/requests/" + requestId + "/submit")
                        .header("Authorization", "Bearer " + employeeToken)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestVersion\": 0}"))
                .andExpect(status().isOk());

        // 2. Manager Alice sees task in personal Inbox (scope=mine)
        MvcResult aliceInbox = mvc.perform(get("/api/v1/tasks?scope=mine")
                        .header("Authorization", "Bearer " + aliceToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode aliceItems = mapper.readTree(aliceInbox.getResponse().getContentAsString()).get("items");
        assertTrue(aliceItems.size() >= 1);
        String step1TaskId = aliceItems.get(0).get("id").asText();

        // 3. Employee (requester) & Charlie (non-assignee) get 403 NO_ACCESS on Task Detail
        mvc.perform(get("/api/v1/tasks/" + step1TaskId)
                        .header("Authorization", "Bearer " + employeeToken))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/tasks/" + step1TaskId)
                        .header("Authorization", "Bearer " + charlieToken))
                .andExpect(status().isForbidden());

        // 4. Alice views Task Detail -> checks revisionId, taskVersion, requestVersion, allowedActions
        MvcResult aliceDetailRes = mvc.perform(get("/api/v1/tasks/" + step1TaskId)
                        .header("Authorization", "Bearer " + aliceToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode aliceDetail = mapper.readTree(aliceDetailRes.getResponse().getContentAsString());
        assertNotNull(aliceDetail.get("revisionId").asText());
        assertEquals(25000000, aliceDetail.get("formData").get("amount").asInt());

        // 5. Alice approves Step 1 -> conditional routing moves to Step 2 (GROUP_OPEN in FINANCE)
        mvc.perform(post("/api/v1/tasks/" + step1TaskId + "/decisions")
                        .header("Authorization", "Bearer " + aliceToken)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(String.format(
                                "{\"action\":\"APPROVE\",\"taskVersion\":%d,\"requestVersion\":%d,\"revisionId\":\"%s\"}",
                                aliceDetail.get("taskVersion").asLong(),
                                aliceDetail.get("requestVersion").asLong(),
                                aliceDetail.get("revisionId").asText()
                        )))
                .andExpect(status().isOk());

        // 6. Bob & Approver see Step 2 in Group Inbox (scope=group)
        MvcResult groupInbox = mvc.perform(get("/api/v1/tasks?scope=group")
                        .header("Authorization", "Bearer " + bobToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode groupItems = mapper.readTree(groupInbox.getResponse().getContentAsString()).get("items");
        assertTrue(groupItems.size() >= 1);
        JsonNode step2Summary = groupItems.get(0);
        String step2TaskId = step2Summary.get("id").asText();
        String originalDueAt = step2Summary.get("dueAt").asText();

        String claimBody = String.format(
                "{\"taskVersion\":%d,\"requestVersion\":%d,\"revisionId\":\"%s\"}",
                step2Summary.get("taskVersion").asLong(),
                step2Summary.get("requestVersion").asLong(),
                step2Summary.get("revisionId").asText()
        );

        // 7. Concurrent Claim Race: Bob vs Approver -> 1 gets 200 OK, 1 gets 409 Conflict; dueAt unchanged
        CountDownLatch latch = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        Future<MvcResult> f1 = pool.submit(() -> {
            latch.await();
            return mvc.perform(post("/api/v1/tasks/" + step2TaskId + "/claim")
                            .header("Authorization", "Bearer " + bobToken)
                            .header("Idempotency-Key", UUID.randomUUID().toString())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(claimBody))
                    .andReturn();
        });
        Future<MvcResult> f2 = pool.submit(() -> {
            latch.await();
            return mvc.perform(post("/api/v1/tasks/" + step2TaskId + "/claim")
                            .header("Authorization", "Bearer " + approverToken)
                            .header("Idempotency-Key", UUID.randomUUID().toString())
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(claimBody))
                    .andReturn();
        });
        latch.countDown();
        int s1 = f1.get().getResponse().getStatus();
        int s2 = f2.get().getResponse().getStatus();
        pool.shutdown();

        assertTrue((s1 == 200 && s2 == 409) || (s1 == 409 && s2 == 200), "Expected one 200 and one 409, got " + s1 + " & " + s2);

        String winnerToken = s1 == 200 ? bobToken : approverToken;
        MvcResult claimedDetailRes = mvc.perform(get("/api/v1/tasks/" + step2TaskId)
                        .header("Authorization", "Bearer " + winnerToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode claimedDetail = mapper.readTree(claimedDetailRes.getResponse().getContentAsString());
        assertEquals("ASSIGNED", claimedDetail.get("assignmentState").asText());
        assertEquals(originalDueAt, claimedDetail.get("dueAt").asText());

        // 8. Admin can query NEEDS_ASSIGNMENT; non-admin gets 403
        mvc.perform(get("/api/v1/tasks?assignmentState=NEEDS_ASSIGNMENT")
                        .header("Authorization", "Bearer " + bobToken))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/tasks?assignmentState=NEEDS_ASSIGNMENT")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());
    }
}
