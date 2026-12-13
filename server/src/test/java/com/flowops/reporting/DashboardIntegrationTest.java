package com.flowops.reporting;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.bootstrap.FlowOpsApplication;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.PostgreSQLContainer;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(
        classes = FlowOpsApplication.class,
        properties = {
                "flowops.auth.bcrypt-strength=4",
                "flowops.auth.cookie.secure=false",
                "flowops.auth.rate-limit.account-failures=100",
                "flowops.auth.rate-limit.ip-attempts=100",
                "spring.jpa.hibernate.ddl-auto=validate"
        }
)
@AutoConfigureMockMvc
class DashboardIntegrationTest {

    static PostgreSQLContainer<?> postgres;

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        postgres = new PostgreSQLContainer<>("postgres:16-alpine");
        postgres.start();
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    @AfterAll
    static void stopPostgres() {
        if (postgres != null) {
            postgres.stop();
        }
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired PasswordEncoder encoder;
    @Autowired SpringDataUserRepository users;

    private static final String ORIGIN = "http://localhost:5173";
    private static final String PASSWORD = "test-password-15chars";
    private static boolean initialized;

    @BeforeEach
    void setUp() {
        if (!initialized) {
            String hash = encoder.encode(PASSWORD);
            for (String username : List.of("admin", "employee", "manager_alice")) {
                UserJpaEntity u = users.findByUsername(username).orElseThrow();
                u.setPasswordHash(hash);
                users.save(u);
            }
            initialized = true;
        }
    }

    private String login(String username) throws Exception {
        MvcResult res = mvc.perform(post("/api/v1/auth/login")
                        .header("Origin", ORIGIN)
                        .header("X-FlowOps-CSRF", "1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("username", username, "password", PASSWORD))))
                .andExpect(status().isOk())
                .andReturn();
        return mapper.readTree(res.getResponse().getContentAsString()).get("accessToken").asText();
    }

    @Test
    void nonAdminForbiddenFromDashboardAndDrillDown() throws Exception {
        String employeeToken = login("employee");
        String managerToken = login("manager_alice");

        for (String token : List.of(employeeToken, managerToken)) {
            mvc.perform(get("/api/v1/dashboard")
                            .header("Authorization", "Bearer " + token))
                    .andExpect(status().isForbidden());
            mvc.perform(get("/api/v1/dashboard/drill-down")
                            .param("metric", "TOTAL_SUBMITTED")
                            .header("Authorization", "Bearer " + token))
                    .andExpect(status().isForbidden());
        }
    }

    @Test
    void dashboardExcludesDraftsCountsResubmitOnceAndMatchesDrillDown() throws Exception {
        String adminToken = login("admin");
        String employeeToken = login("employee");
        String managerToken = login("manager_alice");

        JsonNode before = getMetrics(adminToken);
        long submittedBefore = before.path("totalSubmittedRequests").asLong();
        long pendingBefore = before.path("pendingRequests").asLong();

        // Tìm activeVersionId của PROCUREMENT
        JsonNode workflows = mapper.readTree(mvc.perform(get("/api/v1/workflows/available")
                        .header("Authorization", "Bearer " + employeeToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray());
        String procVersionId = null;
        for (JsonNode wf : workflows) {
            if ("PROCUREMENT".equals(wf.path("code").asText())) {
                procVersionId = wf.path("activeVersionId").asText();
                break;
            }
        }
        assertNotNull(procVersionId, "Seed phải có quy trình PROCUREMENT");

        // 1) Tạo bản nháp DRAFT — không được tính vào Dashboard
        mvc.perform(post("/api/v1/requests")
                        .header("Authorization", "Bearer " + employeeToken)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "workflowVersionId", procVersionId,
                                "title", "Draft không tính Dashboard"
                        ))))
                .andExpect(status().isCreated());

        JsonNode afterDraft = getMetrics(adminToken);
        assertEquals(submittedBefore, afterDraft.path("totalSubmittedRequests").asLong(),
                "DRAFT chưa nộp không được tính vào totalSubmittedRequests");

        // 2) Tạo và nộp hồ sơ thật
        String title = "Dashboard Integration " + UUID.randomUUID();
        JsonNode created = mapper.readTree(mvc.perform(post("/api/v1/requests")
                        .header("Authorization", "Bearer " + employeeToken)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "workflowVersionId", procVersionId,
                                "title", title
                        ))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsByteArray());

        String requestId = created.path("id").asText();
        JsonNode savedDraft = mapper.readTree(mvc.perform(patch("/api/v1/requests/{id}/draft", requestId)
                        .header("Authorization", "Bearer " + employeeToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "requestVersion", created.path("requestVersion").asLong(),
                                "editVersion", created.path("editVersion").asLong(),
                                "formData", Map.of("item", "Laptop QA", "quantity", 1, "amount", "5000000")
                        ))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray());

        mvc.perform(post("/api/v1/requests/{id}/submit", requestId)
                        .header("Authorization", "Bearer " + employeeToken)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "requestVersion", savedDraft.path("requestVersion").asLong(),
                                "editVersion", savedDraft.path("editVersion").asLong()
                        ))))
                .andExpect(status().isOk());

        JsonNode afterSubmit = getMetrics(adminToken);
        assertEquals(submittedBefore + 1, afterSubmit.path("totalSubmittedRequests").asLong());
        assertEquals(pendingBefore + 1, afterSubmit.path("pendingRequests").asLong());

        // 3) Manager yêu cầu bổ sung -> Employee nộp lại (resubmit) -> không được đếm trùng
        JsonNode inbox = mapper.readTree(mvc.perform(get("/api/v1/tasks")
                        .param("scope", "mine")
                        .param("size", "100")
                        .header("Authorization", "Bearer " + managerToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray());
        JsonNode task = null;
        for (JsonNode item : inbox.path("items")) {
            if (requestId.equals(item.path("requestId").asText())) {
                task = item;
                break;
            }
        }
        assertNotNull(task, "Manager phải nhận được task của hồ sơ vừa nộp");

        mvc.perform(post("/api/v1/tasks/{id}/decisions", task.path("id").asText())
                        .header("Authorization", "Bearer " + managerToken)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "action", "REQUEST_CHANGES",
                                "reason", "Bổ sung cấu hình",
                                "taskVersion", task.path("taskVersion").asLong(),
                                "requestVersion", task.path("requestVersion").asLong(),
                                "revisionId", task.path("revisionId").asText()
                        ))))
                .andExpect(status().isOk());

        JsonNode returnedDetail = mapper.readTree(mvc.perform(get("/api/v1/requests/{id}", requestId)
                        .header("Authorization", "Bearer " + employeeToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray());

        JsonNode updatedDraft = mapper.readTree(mvc.perform(patch("/api/v1/requests/{id}/draft", requestId)
                        .header("Authorization", "Bearer " + employeeToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "requestVersion", returnedDetail.path("requestVersion").asLong(),
                                "editVersion", returnedDetail.path("editVersion").asLong(),
                                "formData", Map.of("item", "Laptop QA Pro", "quantity", 1, "amount", "5000000")
                        ))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray());

        mvc.perform(post("/api/v1/requests/{id}/resubmit", requestId)
                        .header("Authorization", "Bearer " + employeeToken)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "requestVersion", updatedDraft.path("requestVersion").asLong(),
                                "editVersion", updatedDraft.path("editVersion").asLong(),
                                "baseRevisionId", task.path("revisionId").asText()
                        ))))
                .andExpect(status().isOk());

        JsonNode afterResubmit = getMetrics(adminToken);
        assertEquals(submittedBefore + 1, afterResubmit.path("totalSubmittedRequests").asLong(),
                "Resubmit không được đếm trùng vào totalSubmittedRequests");

        // 4) Drill-down với cùng referenceTime phải khớp tổng tuyệt đối và chứa hồ sơ vừa nộp
        String asOf = afterResubmit.path("referenceTime").asText();
        JsonNode drillDown = mapper.readTree(mvc.perform(get("/api/v1/dashboard/drill-down")
                        .param("metric", "TOTAL_SUBMITTED")
                        .param("asOf", asOf)
                        .param("page", "0")
                        .param("size", "50")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray());

        assertEquals(afterResubmit.path("totalSubmittedRequests").asLong(), drillDown.path("total").asLong(),
                "Tổng drill-down phải khớp tuyệt đối thẻ metric");
        boolean found = false;
        for (JsonNode row : drillDown.path("items")) {
            if (title.equals(row.path("requestTitle").asText())) {
                found = true;
                break;
            }
        }
        assertTrue(found, "Drill-down TOTAL_SUBMITTED phải chứa hồ sơ vừa nộp");
    }

    @Test
    void dashboardDateRangeUsesUtcPlus7AndRejectsInvalidRange() throws Exception {
        String adminToken = login("admin");

        JsonNode metrics = mapper.readTree(mvc.perform(get("/api/v1/dashboard")
                        .param("fromDate", "2026-12-13")
                        .param("toDate", "2026-12-13")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray());

        assertEquals("2026-12-12T17:00:00Z", metrics.path("appliedFilters").path("fromUtc").asText());
        assertEquals("2026-12-13T17:00:00Z", metrics.path("appliedFilters").path("toExclusiveUtc").asText());

        mvc.perform(get("/api/v1/dashboard")
                        .param("fromDate", "2026-12-14")
                        .param("toDate", "2026-12-13")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().is4xxClientError());
    }

    private JsonNode getMetrics(String adminToken) throws Exception {
        return mapper.readTree(mvc.perform(get("/api/v1/dashboard")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray());
    }
}
