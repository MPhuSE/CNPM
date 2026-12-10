package com.flowops.organization;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.bootstrap.FlowOpsApplication;
import com.flowops.identity.api.dto.UserDto;
import com.flowops.identity.application.UserCommandService;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.organization.application.ApprovalGroupService;
import com.flowops.organization.application.DepartmentService;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.ForbiddenActionException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import jakarta.servlet.http.Cookie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import com.flowops.organization.application.TaskImpactPort;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;

@Testcontainers
@SpringBootTest(classes = FlowOpsApplication.class, properties = {
        "spring.jpa.hibernate.ddl-auto=validate", "flowops.auth.bcrypt-strength=4",
        "flowops.auth.cookie.secure=false", "flowops.auth.rate-limit.account-failures=100",
        "flowops.auth.rate-limit.ip-attempts=100"})
@AutoConfigureMockMvc
class OrganizationIntegrationTest {
    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("flowops_org_test").withUsername("flowops").withPassword("flowops");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    @Autowired ObjectMapper mapper;
    @Autowired UserCommandService users;
    @Autowired DepartmentService departments;
    @Autowired ApprovalGroupService groups;
    @Autowired SpringDataUserRepository userRepository;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @MockBean TaskImpactPort taskImpact;

    @BeforeEach
    void adminPassword() {
        UserJpaEntity admin = userRepository.findByUsername("admin").orElseThrow();
        admin.setPasswordHash(encoder.encode("org-test-password"));
        userRepository.saveAndFlush(admin);
    }

    @Test
    void userCrudMetadataUniquenessAndVersion() throws Exception {
        String suffix = unique();
        UserDto created = users.create(json("""
                {"username":"u%s","email":"u%s@example.test","fullName":"Tester",
                 "password":"a-long-new-password","roles":["ROLE_EMPLOYEE","ROLE_APPROVER"]}
                """.formatted(suffix, suffix)), 1L);
        long id = Long.parseLong(created.getId());
        assertEquals(List.of("ROLE_APPROVER", "ROLE_EMPLOYEE").stream().sorted().toList(),
                created.getRoles().stream().sorted().toList());
        assertEquals(2, jdbc.queryForObject("select count(*) from user_roles where user_id = ? and assigned_by = 1 and assigned_at is not null",
                Integer.class, id));
        assertThrows(ConcurrencyConflictException.class, () -> users.create(json("""
                {"username":"other%s","email":"U%s@EXAMPLE.TEST","fullName":"Duplicate",
                 "password":"a-long-new-password","roles":["ROLE_EMPLOYEE"]}
                """.formatted(suffix, suffix)), 1L));
        UserDto updated = users.patch(id, json("""
                {"lockVersion":%d,"fullName":"Changed","managerId":null}
                """.formatted(created.getLockVersion())), 1L);
        assertEquals("Changed", updated.getFullName());
        assertThrows(ConcurrencyConflictException.class, () -> users.patch(id,
                json("{\"lockVersion\":" + created.getLockVersion() + ",\"fullName\":\"Stale\"}"), 1L));
        assertTrue(jdbc.queryForObject("select count(*) from audit_logs where entity_type = 'USER' and entity_id = ?",
                Integer.class, created.getId()) >= 2);
        var filtered = mvc.perform(get("/api/v1/users").header("Authorization", "Bearer " + loginToken("admin"))
                .param("search", "U" + suffix).param("role", "ROLE_APPROVER").param("isActive", "true"))
                .andReturn().getResponse();
        assertEquals(200, filtered.getStatus());
        assertEquals(1, mapper.readTree(filtered.getContentAsString()).path("total").asInt());
    }

    @Test
    void departmentCycleAndGroupMembershipVersion() throws Exception {
        String suffix = unique();
        String first = departments.create(json("""
                {"code":"D%s","name":"First"}""".formatted(suffix)), 1L).getId();
        String second = departments.create(json("""
                {"code":"E%s","name":"Second","parentId":"%s"}""".formatted(suffix, first)), 1L).getId();
        assertThrows(BusinessRuleException.class, () -> departments.patch(Long.valueOf(first),
                json("{\"parentId\":\"" + second + "\"}"), 1L));

        String groupId = groups.create(json("""
                {"code":"G%s","name":"Reviewers"}""".formatted(suffix)), 1L).getId();
        assertEquals("Renamed", groups.patch(Long.valueOf(groupId),
                json("{\"code\":\"G" + suffix + "\",\"name\":\"Renamed\"}"), 1L).getName());
        UserDto approver = users.create(json("""
                {"username":"a%s","email":"a%s@example.test","fullName":"Approver",
                 "password":"a-long-new-password","roles":["ROLE_APPROVER"]}
                """.formatted(suffix, suffix)), 1L);
        String id = approver.getId();
        assertEquals(1, groups.patch(Long.valueOf(groupId), json("""
                {"memberIds":["%s"],"memberVersions":{"%s":%d}}
                """.formatted(id, id, approver.getLockVersion())), 1L).getMemberCount());
        assertEquals(1, jdbc.queryForObject("select count(*) from approval_group_members where group_id = ? and user_id = ?",
                Integer.class, Long.valueOf(groupId), Long.valueOf(id)));
        UserDto current = users.patch(Long.valueOf(id), json("""
                {"lockVersion":%d,"roles":["ROLE_EMPLOYEE"]}
                """.formatted(userRepository.findById(Long.valueOf(id)).orElseThrow().getLockVersion())), 1L);
        assertEquals(List.of("ROLE_EMPLOYEE"), current.getRoles());
        assertEquals(0, jdbc.queryForObject("select count(*) from approval_group_members where group_id = ? and user_id = ?",
                Integer.class, Long.valueOf(groupId), Long.valueOf(id)));
    }

    @Test
    void lastAdminAndAdminOnlyApi() throws Exception {
        long version = userRepository.findById(1L).orElseThrow().getLockVersion();
        assertThrows(BusinessRuleException.class, () -> users.patch(1L,
                json("{\"lockVersion\":" + version + ",\"roles\":[\"ROLE_EMPLOYEE\"]}"), 1L));
        assertEquals(401, mvc.perform(get("/api/v1/users")).andReturn().getResponse().getStatus());
        assertEquals(401, mvc.perform(post("/api/v1/departments").contentType(MediaType.APPLICATION_JSON)
                .content("{}")).andReturn().getResponse().getStatus());
        UserJpaEntity employee = userRepository.findByUsername("employee").orElseThrow();
        employee.setPasswordHash(encoder.encode("org-test-password"));
        userRepository.saveAndFlush(employee);
        String employeeToken = loginToken("employee");
        assertEquals(403, mvc.perform(get("/api/v1/users").header("Authorization", "Bearer " + employeeToken))
                .andReturn().getResponse().getStatus());
        assertEquals(200, mvc.perform(get("/api/v1/users").header("Authorization", "Bearer " + loginToken("admin")))
                .andReturn().getResponse().getStatus());
    }

    @Test
    void createdAdminCanUseApiAndInactiveUserCannotJoinGroup() throws Exception {
        String suffix = unique();
        UserDto employee = users.create(json("""
                {"username":"e%s","email":"e%s@example.test","fullName":"Employee",
                 "password":"a-long-new-password","roles":["ROLE_EMPLOYEE"]}
                """.formatted(suffix, suffix)), 1L);
        String groupId = groups.create(json("""
                {"code":"H%s","name":"Team"}""".formatted(suffix)), 1L).getId();
        assertThrows(BusinessRuleException.class, () -> groups.patch(Long.valueOf(groupId), json("""
                {"memberIds":["%s"],"memberVersions":{"%s":%d}}
                """.formatted(employee.getId(), employee.getId(), employee.getLockVersion())), 1L));
        assertEquals(0, jdbc.queryForObject("select count(*) from approval_group_members where group_id = ?",
                Integer.class, Long.valueOf(groupId)));
    }

    @Test
    void failedTaskImpactRollsBackDisableAndAudit() throws Exception {
        String suffix = unique();
        UserDto created = users.create(json("""
                {"username":"r%s","email":"r%s@example.test","fullName":"Rollback",
                 "password":"a-long-new-password","roles":["ROLE_APPROVER"]}
                """.formatted(suffix, suffix)), 1L);
        long id = Long.parseLong(created.getId());
        int auditBefore = jdbc.queryForObject("select count(*) from audit_logs where entity_type = 'USER' and entity_id = ?",
                Integer.class, created.getId());
        doThrow(new IllegalStateException("task impact failed")).when(taskImpact)
                .reconcileUser(eq(id), eq(true), anyBoolean(), anySet(), eq(1L));
        assertThrows(IllegalStateException.class, () -> users.patch(id,
                json("{\"lockVersion\":" + created.getLockVersion() + ",\"isActive\":false}"), 1L));
        assertTrue(userRepository.findById(id).orElseThrow().getIsActive());
        assertEquals(auditBefore, jdbc.queryForObject(
                "select count(*) from audit_logs where entity_type = 'USER' and entity_id = ?",
                Integer.class, created.getId()));
    }

    @Test
    void concurrentAdminRemovalPreservesOneActiveAdmin() throws Exception {
        String suffix = unique();
        UserDto second = users.create(json("""
                {"username":"z%s","email":"z%s@example.test","fullName":"Second Admin",
                 "password":"a-long-new-password","roles":["ROLE_ADMIN"]}
                """.formatted(suffix, suffix)), 1L);
        long secondId = Long.parseLong(second.getId());
        long firstVersion = userRepository.findById(1L).orElseThrow().getLockVersion();
        CountDownLatch start = new CountDownLatch(1);
        try {
            try (var pool = Executors.newFixedThreadPool(2)) {
                Future<Boolean> one = pool.submit(() -> removeAdmin(1L, firstVersion, start));
                Future<Boolean> two = pool.submit(() -> removeAdmin(secondId, second.getLockVersion(), start));
                start.countDown();
                assertEquals(1, List.of(one.get(), two.get()).stream().filter(Boolean::booleanValue).count());
            }
            assertEquals(1, userRepository.countActiveAdmins());
        } finally {
            jdbc.update("INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES (1, 1, 1) ON CONFLICT DO NOTHING");
            jdbc.update("DELETE FROM user_roles WHERE user_id = ? AND role_id = 1", secondId);
        }
    }

    @Test
    void concurrentDepartmentParentChangesCannotCreateCycle() throws Exception {
        String suffix = unique();
        long first = Long.parseLong(departments.create(json("""
                {"code":"P%s","name":"Parent A"}""".formatted(suffix)), 1L).getId());
        long second = Long.parseLong(departments.create(json("""
                {"code":"Q%s","name":"Parent B"}""".formatted(suffix)), 1L).getId());
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<Boolean> a = pool.submit(() -> setParent(first, second, start));
            Future<Boolean> b = pool.submit(() -> setParent(second, first, start));
            start.countDown();
            assertEquals(1, List.of(a.get(), b.get()).stream().filter(Boolean::booleanValue).count());
        }
    }

    @Test
    void concurrentManagerChangesCannotCreateCycle() throws Exception {
        String suffix = unique();
        UserDto first = users.create(json("""
                {"username":"m%s","email":"m%s@example.test","fullName":"Manager A",
                 "password":"a-long-new-password","roles":["ROLE_EMPLOYEE"]}
                """.formatted(suffix, suffix)), 1L);
        UserDto second = users.create(json("""
                {"username":"n%s","email":"n%s@example.test","fullName":"Manager B",
                 "password":"a-long-new-password","roles":["ROLE_EMPLOYEE"]}
                """.formatted(suffix, suffix)), 1L);
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<Boolean> a = pool.submit(() -> setManager(first, second, start));
            Future<Boolean> b = pool.submit(() -> setManager(second, first, start));
            start.countDown();
            assertEquals(1, List.of(a.get(), b.get()).stream().filter(Boolean::booleanValue).count());
        }
    }

    @Test
    void disableRacingWithRefreshLeavesNoUsableSession() throws Exception {
        String suffix = unique();
        UserDto created = users.create(json("""
                {"username":"s%s","email":"s%s@example.test","fullName":"Session",
                 "password":"a-long-new-password","roles":["ROLE_EMPLOYEE"]}
                """.formatted(suffix, suffix)), 1L);
        long id = Long.parseLong(created.getId());
        var login = mvc.perform(post("/api/v1/auth/login")
                .header("Origin", "http://localhost:5173").header("X-FlowOps-CSRF", "1")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"s" + suffix + "\",\"password\":\"a-long-new-password\"}"))
                .andReturn().getResponse();
        assertEquals(200, login.getStatus());
        String token = mapper.readTree(login.getContentAsString()).path("accessToken").asText();
        String cookie = login.getHeader("Set-Cookie").split(";", 2)[0].split("=", 2)[1];
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<Integer> refreshed = pool.submit(() -> {
                start.await();
                return mvc.perform(post("/api/v1/auth/refresh")
                        .header("Origin", "http://localhost:5173").header("X-FlowOps-CSRF", "1")
                        .cookie(new Cookie("flowops_refresh", cookie)))
                        .andReturn().getResponse().getStatus();
            });
            Future<?> disabled = pool.submit(() -> {
                start.await();
                users.patch(id, json("{\"lockVersion\":" + created.getLockVersion() + ",\"isActive\":false}"), 1L);
                return null;
            });
            start.countDown();
            disabled.get();
            assertTrue(List.of(200, 401).contains(refreshed.get()));
        }
        assertEquals(401, mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + token))
                .andReturn().getResponse().getStatus());
        assertFalse(userRepository.findById(id).orElseThrow().getIsActive());
        assertEquals(0, jdbc.queryForObject("select count(*) from user_sessions where user_id = ? and revoked_at is null",
                Integer.class, id));
    }

    @Test
    void duplicateCodesAndUsernameReturnConflict() throws Exception {
        String suffix = unique();
        String token = loginToken("admin");
        String userBody = "{\"username\":\"u" + suffix + "\",\"email\":\"u" + suffix
                + "@example.test\",\"fullName\":\"Test\",\"password\":\"a-long-new-password\",\"roles\":[\"ROLE_EMPLOYEE\"]}";
        assertEquals(201, postAsAdmin("/api/v1/users", token, userBody).getStatus());
        assertEquals(409, postAsAdmin("/api/v1/users", token, userBody).getStatus());
        String departmentBody = "{\"code\":\"D" + suffix + "\",\"name\":\"Dept\"}";
        assertEquals(201, postAsAdmin("/api/v1/departments", token, departmentBody).getStatus());
        assertEquals(409, postAsAdmin("/api/v1/departments", token, departmentBody).getStatus());
        String groupBody = "{\"code\":\"G" + suffix + "\",\"name\":\"Group\"}";
        assertEquals(201, postAsAdmin("/api/v1/approval-groups", token, groupBody).getStatus());
        assertEquals(409, postAsAdmin("/api/v1/approval-groups", token, groupBody).getStatus());
    }

    @Test
    void adminCreatePasswordIsNotTrimmedAndEnforcesUtf8Boundary() throws Exception {
        String suffix = unique();
        String token = loginToken("admin");
        assertEquals(400, postAsAdmin("/api/v1/users", token, userBody(suffix, "short")).getStatus());
        assertEquals(400, postAsAdmin("/api/v1/users", token,
                userBody(suffix, "é".repeat(37))).getStatus()); // 74 UTF-8 bytes
        String exact = "  long-password-12345  ";
        assertEquals(201, postAsAdmin("/api/v1/users", token, userBody(suffix, exact)).getStatus());
        assertEquals(200, login("u" + suffix, exact).getStatus());
        assertEquals(401, login("u" + suffix, exact.strip()).getStatus());
        assertEquals(201, postAsAdmin("/api/v1/users", token,
                userBody("x" + suffix, "é".repeat(36))).getStatus()); // exactly 72 UTF-8 bytes
    }

    @Test
    void httpPostPatchAndExplicitNullBoolean() throws Exception {
        String suffix = unique();
        String token = loginToken("admin");
        var user = postAsAdmin("/api/v1/users", token, userBody(suffix, "a-long-new-password"));
        assertEquals(201, user.getStatus());
        JsonNode createdUser = mapper.readTree(user.getContentAsString());
        assertEquals(200, patchAsAdmin("/api/v1/users/" + createdUser.path("id").asText(), token,
                "{\"lockVersion\":" + createdUser.path("lockVersion").asLong() + ",\"fullName\":\"Updated\"}").getStatus());
        assertEquals(400, patchAsAdmin("/api/v1/users/" + createdUser.path("id").asText(), token,
                "{\"lockVersion\":" + userRepository.findById(createdUser.path("id").asLong()).orElseThrow().getLockVersion()
                        + ",\"isActive\":null}").getStatus());
        var dept = postAsAdmin("/api/v1/departments", token,
                "{\"code\":\"D" + suffix + "\",\"name\":\"Dept\"}");
        assertEquals(201, dept.getStatus());
        String deptId = mapper.readTree(dept.getContentAsString()).path("id").asText();
        assertEquals(200, patchAsAdmin("/api/v1/departments/" + deptId, token,
                "{\"name\":\"Updated\"}").getStatus());
        assertEquals(400, patchAsAdmin("/api/v1/departments/" + deptId, token,
                "{\"isActive\":null}").getStatus());
        var group = postAsAdmin("/api/v1/approval-groups", token,
                "{\"code\":\"G" + suffix + "\",\"name\":\"Group\"}");
        assertEquals(201, group.getStatus());
        String groupId = mapper.readTree(group.getContentAsString()).path("id").asText();
        assertEquals(200, patchAsAdmin("/api/v1/approval-groups/" + groupId, token,
                "{\"name\":\"Updated\"}").getStatus());
        assertEquals(400, patchAsAdmin("/api/v1/approval-groups/" + groupId, token,
                "{\"isActive\":null}").getStatus());
    }

    @Test
    void lastAdminCannotBeDisabled() throws Exception {
        long version = userRepository.findById(1L).orElseThrow().getLockVersion();
        assertThrows(BusinessRuleException.class, () -> users.patch(1L,
                json("{\"lockVersion\":" + version + ",\"isActive\":false}"), 1L));
        assertTrue(userRepository.findById(1L).orElseThrow().getIsActive());
    }

    @Test
    void groupReplacementReconcilesOnlyFinalDeltaAndAuditsBeforeAfter() throws Exception {
        String suffix = unique();
        UserDto first = users.create(json("""
                {"username":"a%s","email":"a%s@example.test","fullName":"First",
                 "password":"a-long-new-password","roles":["ROLE_APPROVER"]}
                """.formatted(suffix, suffix)), 1L);
        UserDto second = users.create(json("""
                {"username":"b%s","email":"b%s@example.test","fullName":"Second",
                 "password":"a-long-new-password","roles":["ROLE_APPROVER"]}
                """.formatted(suffix, suffix)), 1L);
        long groupId = Long.parseLong(groups.create(json("""
                {"code":"G%s","name":"Group"}""".formatted(suffix)), 1L).getId());
        long firstId = Long.parseLong(first.getId());
        long secondId = Long.parseLong(second.getId());
        groups.patch(groupId, json("{\"memberIds\":[\"" + firstId + "\"],\"memberVersions\":{\""
                + firstId + "\":" + first.getLockVersion() + "}}"), 1L);
        clearInvocations(taskImpact);
        doAnswer(call -> {
            assertEquals(Set.of(secondId), Set.copyOf(jdbc.queryForList(
                    "select user_id from approval_group_members where group_id = ?", Long.class, groupId)));
            return null;
        }).when(taskImpact).reconcileGroup(eq(groupId), eq(false), eq(Set.of(firstId)), eq(Set.of(secondId)), eq(1L));
        long firstVersion = userRepository.findById(firstId).orElseThrow().getLockVersion();
        groups.patch(groupId, json("{\"memberIds\":[\"" + secondId + "\"],\"memberVersions\":{\""
                + firstId + "\":" + firstVersion + ",\"" + secondId + "\":" + second.getLockVersion() + "}}"), 1L);
        verify(taskImpact, times(1)).reconcileGroup(eq(groupId), eq(false), eq(Set.of(firstId)), eq(Set.of(secondId)), eq(1L));
        assertEquals(2, jdbc.queryForObject("select count(*) from audit_logs where action = 'APPROVAL_GROUP_UPDATED' "
                + "and entity_id = ? and details::text like '%\"before\"%' and details::text like '%\"after\"%'",
                Integer.class, String.valueOf(groupId)));
        String details = jdbc.queryForObject("select details::text from audit_logs where action = 'APPROVAL_GROUP_UPDATED' "
                + "and entity_id = ? order by id desc limit 1", String.class, String.valueOf(groupId));
        JsonNode audit = mapper.readTree(details);
        assertEquals(firstId, audit.path("before").path("memberIds").get(0).asLong());
        assertEquals(secondId, audit.path("after").path("memberIds").get(0).asLong());
        assertFalse(details.matches("(?is).*(password|hash|token).*"));
    }

    @Test
    void groupCodeVersionAndDeactivationRules() throws Exception {
        String suffix = unique();
        long groupId = Long.parseLong(groups.create(json("{\"code\":\"G" + suffix + "\",\"name\":\"Group\"}"), 1L).getId());
        assertThrows(BusinessRuleException.class, () -> groups.patch(groupId,
                json("{\"code\":\"changed\"}"), 1L));
        UserDto approver = users.create(json("""
                {"username":"a%s","email":"a%s@example.test","fullName":"Approver",
                 "password":"a-long-new-password","roles":["ROLE_APPROVER"]}
                """.formatted(suffix, suffix)), 1L);
        assertThrows(ConcurrencyConflictException.class, () -> groups.patch(groupId, json("{\"memberIds\":[\""
                + approver.getId() + "\"],\"memberVersions\":{\"" + approver.getId() + "\":999999}}"), 1L));
        assertEquals(0, jdbc.queryForObject("select count(*) from approval_group_members where group_id = ?",
                Integer.class, groupId));
        assertFalse(groups.patch(groupId, json("{\"isActive\":false}"), 1L).getIsActive());
        verify(taskImpact).reconcileGroup(eq(groupId), eq(true), eq(Set.of()), eq(Set.of()), eq(1L));
    }

    @Test
    void userAndDepartmentAuditCaptureSanitizedBeforeAfter() throws Exception {
        String suffix = unique();
        UserDto user = users.create(json(userBody(suffix, "a-long-new-password")), 1L);
        long userId = Long.parseLong(user.getId());
        users.patch(userId, json("{\"lockVersion\":" + user.getLockVersion()
                + ",\"fullName\":\"Renamed\"}"), 1L);
        String userAudit = jdbc.queryForObject("select details::text from audit_logs where action = 'USER_UPDATED' "
                + "and entity_id = ? order by id desc limit 1", String.class, user.getId());
        JsonNode userState = mapper.readTree(userAudit);
        assertEquals("Test", userState.path("before").path("fullName").asText());
        assertEquals("Renamed", userState.path("after").path("fullName").asText());
        assertFalse(userAudit.matches("(?is).*(password|hash|token).*"));
        String userCreatedAudit = jdbc.queryForObject("select details::text from audit_logs where action = 'USER_CREATED' "
                + "and entity_id = ? order by id desc limit 1", String.class, user.getId());
        assertTrue(mapper.readTree(userCreatedAudit).path("before").isNull());
        assertFalse(userCreatedAudit.matches("(?is).*(password|hash|token).*"));

        String departmentId = departments.create(json("{\"code\":\"D" + suffix
                + "\",\"name\":\"Original\"}"), 1L).getId();
        departments.patch(Long.valueOf(departmentId), json("{\"name\":\"Changed\"}"), 1L);
        String departmentAudit = jdbc.queryForObject("select details::text from audit_logs where action = 'DEPARTMENT_UPDATED' "
                + "and entity_id = ? order by id desc limit 1", String.class, departmentId);
        JsonNode departmentState = mapper.readTree(departmentAudit);
        assertEquals("Original", departmentState.path("before").path("name").asText());
        assertEquals("Changed", departmentState.path("after").path("name").asText());
        assertTrue(mapper.readTree(jdbc.queryForObject("select details::text from audit_logs where action = 'DEPARTMENT_CREATED' "
                + "and entity_id = ? order by id desc limit 1", String.class, departmentId)).path("before").isNull());
    }

    @Test
    void loginRacingWithDisableLeavesNoUsableToken() throws Exception {
        String suffix = unique();
        UserDto created = users.create(json(userBody(suffix, "a-long-new-password")), 1L);
        long id = Long.parseLong(created.getId());
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<org.springframework.mock.web.MockHttpServletResponse> loggedIn = pool.submit(() -> {
                start.await();
                return login("u" + suffix, "a-long-new-password");
            });
            Future<?> disabled = pool.submit(() -> {
                start.await();
                users.patch(id, json("{\"lockVersion\":" + created.getLockVersion() + ",\"isActive\":false}"), 1L);
                return null;
            });
            start.countDown();
            disabled.get();
            var response = loggedIn.get();
            assertTrue(List.of(200, 401).contains(response.getStatus()));
            if (response.getStatus() == 200) {
                String accessToken = mapper.readTree(response.getContentAsString()).path("accessToken").asText();
                assertEquals(401, mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + accessToken))
                        .andReturn().getResponse().getStatus());
            }
        }
        assertEquals(0, jdbc.queryForObject("select count(*) from user_sessions where user_id = ? and revoked_at is null",
                Integer.class, id));
    }

    private org.springframework.mock.web.MockHttpServletResponse postAsAdmin(String path, String token, String body) throws Exception {
        return mvc.perform(post(path).header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse();
    }

    private org.springframework.mock.web.MockHttpServletResponse patchAsAdmin(String path, String token, String body) throws Exception {
        return mvc.perform(patch(path).header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse();
    }

    private org.springframework.mock.web.MockHttpServletResponse login(String username, String password) throws Exception {
        return mvc.perform(post("/api/v1/auth/login")
                .header("Origin", "http://localhost:5173").header("X-FlowOps-CSRF", "1")
                .contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(java.util.Map.of("username", username, "password", password))))
                .andReturn().getResponse();
    }

    private static String userBody(String suffix, String password) {
        return "{\"username\":\"u" + suffix + "\",\"email\":\"u" + suffix
                + "@example.test\",\"fullName\":\"Test\",\"password\":\"" + password
                + "\",\"roles\":[\"ROLE_EMPLOYEE\"]}";
    }

    private boolean setParent(long id, long parentId, CountDownLatch start) throws Exception {
        start.await();
        try {
            departments.patch(id, json("{\"parentId\":\"" + parentId + "\"}"), 1L);
            return true;
        } catch (BusinessRuleException ex) {
            return false;
        }
    }

    private boolean setManager(UserDto user, UserDto manager, CountDownLatch start) throws Exception {
        start.await();
        try {
            users.patch(Long.parseLong(user.getId()), json("{\"lockVersion\":" + user.getLockVersion()
                    + ",\"managerId\":\"" + manager.getId() + "\"}"), 1L);
            return true;
        } catch (BusinessRuleException ex) {
            return false;
        }
    }

    private boolean removeAdmin(long id, long version, CountDownLatch start) throws Exception {
        start.await();
        try {
            users.patch(id, json("{\"lockVersion\":" + version + ",\"roles\":[\"ROLE_EMPLOYEE\"]}"), 1L);
            return true;
        } catch (BusinessRuleException | ConcurrencyConflictException | ForbiddenActionException ex) {
            return false;
        }
    }

    private String loginToken(String username) throws Exception {
        var result = mvc.perform(post("/api/v1/auth/login")
                .header("Origin", "http://localhost:5173").header("X-FlowOps-CSRF", "1")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"" + username + "\",\"password\":\"org-test-password\"}"))
                .andReturn();
        assertEquals(200, result.getResponse().getStatus());
        return mapper.readTree(result.getResponse().getContentAsString()).path("accessToken").asText();
    }

    private JsonNode json(String value) throws Exception { return mapper.readTree(value); }
    private static String unique() { return UUID.randomUUID().toString().replace("-", "").substring(0, 10); }
}
