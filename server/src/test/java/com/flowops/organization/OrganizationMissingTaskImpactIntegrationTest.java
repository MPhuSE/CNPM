package com.flowops.organization;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.bootstrap.FlowOpsApplication;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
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
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

@Testcontainers
@SpringBootTest(classes = FlowOpsApplication.class, properties = {
        "spring.jpa.hibernate.ddl-auto=validate", "flowops.auth.bcrypt-strength=4",
        "flowops.approvals.reconcile-task-impact=false",
        "flowops.auth.cookie.secure=false", "flowops.auth.rate-limit.account-failures=100",
        "flowops.auth.rate-limit.ip-attempts=100"})
@AutoConfigureMockMvc
class OrganizationMissingTaskImpactIntegrationTest {
    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("flowops_no_impact").withUsername("flowops").withPassword("flowops");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    @Autowired ObjectMapper mapper;
    @Autowired MockMvc mvc;
    @Autowired SpringDataUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate jdbc;

    @BeforeEach
    void adminPassword() {
        var admin = users.findByUsername("admin").orElseThrow();
        admin.setPasswordHash(encoder.encode("org-test-password"));
        users.saveAndFlush(admin);
    }

    @Test
    void missingAdapterReturns503AndRollsBackUserAndGroupMutations() throws Exception {
        var login = mvc.perform(post("/api/v1/auth/login")
                .header("Origin", "http://localhost:5173").header("X-FlowOps-CSRF", "1")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"admin\",\"password\":\"org-test-password\"}"))
                .andReturn().getResponse();
        assertEquals(200, login.getStatus());
        String token = mapper.readTree(login.getContentAsString()).path("accessToken").asText();
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        var created = mvc.perform(post("/api/v1/users").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"u" + suffix + "\",\"email\":\"u" + suffix
                        + "@example.test\",\"fullName\":\"Test\",\"password\":\"a-long-new-password\",\"roles\":[\"ROLE_EMPLOYEE\"]}"))
                .andReturn().getResponse();
        assertEquals(201, created.getStatus());
        JsonNode user = mapper.readTree(created.getContentAsString());
        long userId = user.path("id").asLong();
        int auditBefore = jdbc.queryForObject("select count(*) from audit_logs where entity_type = 'USER' and entity_id = ?",
                Integer.class, String.valueOf(userId));
        var failedUser = mvc.perform(patch("/api/v1/users/" + userId)
                .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"lockVersion\":" + user.path("lockVersion").asLong() + ",\"isActive\":false}"))
                .andReturn().getResponse();
        assertEquals(503, failedUser.getStatus());
        assertEquals("TASK_IMPACT_UNAVAILABLE", mapper.readTree(failedUser.getContentAsString()).path("code").asText());
        assertTrue(users.findById(userId).orElseThrow().getIsActive());
        assertEquals(auditBefore, jdbc.queryForObject("select count(*) from audit_logs where entity_type = 'USER' and entity_id = ?",
                Integer.class, String.valueOf(userId)));

        var group = mvc.perform(post("/api/v1/approval-groups").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"G" + suffix + "\",\"name\":\"Original\"}"))
                .andReturn().getResponse();
        assertEquals(201, group.getStatus());
        long groupId = mapper.readTree(group.getContentAsString()).path("id").asLong();
        var failedGroup = mvc.perform(patch("/api/v1/approval-groups/" + groupId)
                .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Changed\",\"isActive\":false}"))
                .andReturn().getResponse();
        assertEquals(503, failedGroup.getStatus());
        assertEquals("TASK_IMPACT_UNAVAILABLE", mapper.readTree(failedGroup.getContentAsString()).path("code").asText());
        assertEquals("Original", jdbc.queryForObject("select name from approval_groups where id = ?", String.class, groupId));
        assertTrue(jdbc.queryForObject("select is_active from approval_groups where id = ?", Boolean.class, groupId));
        assertEquals(1, jdbc.queryForObject("select count(*) from audit_logs where entity_type = 'APPROVAL_GROUP' and entity_id = ?",
                Integer.class, String.valueOf(groupId)));
    }
}
