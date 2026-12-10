package com.flowops.organization;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.bootstrap.FlowOpsApplication;
import com.flowops.identity.api.dto.UserDto;
import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.identity.application.UserCommandService;
import com.flowops.identity.domain.RoleCode;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.organization.application.ApprovalGroupService;
import com.flowops.organization.application.ContextualAuthorizationPolicy;
import com.flowops.organization.application.DepartmentService;
import com.flowops.organization.application.TaskImpactPort;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.doAnswer;

@Testcontainers
@SpringBootTest(classes = FlowOpsApplication.class, properties = {
        "spring.jpa.hibernate.ddl-auto=validate", "flowops.auth.bcrypt-strength=4",
        "flowops.auth.cookie.secure=false", "flowops.auth.rate-limit.account-failures=100",
        "flowops.auth.rate-limit.ip-attempts=100"})
class ContextualAuthorizationIntegrationTest {
    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("flowops_policy_test").withUsername("flowops").withPassword("flowops");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    @Autowired ObjectMapper mapper;
    @Autowired JdbcTemplate jdbc;
    @Autowired PlatformTransactionManager transactionManager;
    @Autowired UserCommandService users;
    @Autowired SpringDataUserRepository userRepository;
    @Autowired DepartmentService departments;
    @Autowired ApprovalGroupService groups;
    @Autowired OrganizationPolicyLock lock;
    @Autowired ContextualAuthorizationPolicy policy;
    @MockBean TaskImpactPort taskImpact;

    @Test
    void currentRolesMultiRoleRequestIdorAndDenialAudit() throws Exception {
        UserDto owner = createUser("owner", "ROLE_EMPLOYEE");
        UserDto approver = createUser("approver", "ROLE_APPROVER");
        UserDto multi = createUser("multi", "ROLE_ADMIN", "ROLE_EMPLOYEE", "ROLE_APPROVER");
        long ownerId = Long.parseLong(owner.getId());
        var ownerActor = policy.currentActor(ownerId);
        var approverActor = policy.currentActor(Long.parseLong(approver.getId()));
        var adminActor = policy.currentActor(1L);
        var multiActor = policy.currentActor(Long.parseLong(multi.getId()));
        assertEquals(Set.of(RoleCode.ROLE_ADMIN, RoleCode.ROLE_EMPLOYEE, RoleCode.ROLE_APPROVER), multiActor.roles());

        var draft = new ContextualAuthorizationPolicy.RequestContext(ownerId, false, null);
        assertTrue(policy.canReadRequest(ownerActor, draft));
        assertTrue(policy.canReadWorkingCopy(ownerActor, draft));
        assertFalse(policy.canReadRequest(adminActor, draft));
        assertFalse(policy.canReadRequest(approverActor, draft));
        assertFalse(policy.canReadWorkingCopy(adminActor, draft));
        assertThrows(EntityNotFoundException.class, () -> policy.requireRequestRead(adminActor, 987654L, draft));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM audit_logs WHERE action = 'AUTHORIZATION_DENIED' "
                + "AND actor_id = 1 AND entity_type = 'REQUEST' AND entity_id = '987654' "
                + "AND details ->> 'operation' = 'REQUEST_READ' AND details ->> 'status' = '404'", Integer.class));

        var submitted = new ContextualAuthorizationPolicy.RequestContext(ownerId, true, null);
        assertTrue(policy.canReadRequest(adminActor, submitted));
        assertFalse(policy.canReadWorkingCopy(adminActor, submitted));
        assertFalse(policy.canReadRequest(approverActor, submitted));
        assertThrows(ForbiddenActionException.class, () -> policy.requireEmployeeOwner(adminActor, 111L, ownerId));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM audit_logs WHERE action = 'AUTHORIZATION_DENIED' "
                + "AND actor_id = 1 AND entity_type = 'REQUEST' AND entity_id = '111' "
                + "AND details ->> 'status' = '403'", Integer.class));
        assertTrue(policy.requestListScope(multiActor.id()).ownerEmployee());
        assertTrue(policy.requestListScope(multiActor.id()).submittedAdmin());
        assertThrows(ForbiddenActionException.class, () -> policy.taskListScope(1L));
        var unrelatedTask = new ContextualAuthorizationPolicy.TaskContext(ownerId,
                Long.parseLong(approver.getId()), null, true, false, true);
        assertThrows(EntityNotFoundException.class,
                () -> policy.requireTaskRead(adminActor, 778899L, unrelatedTask));
    }

    @Test
    void activeMembershipAndSelfApprovalOverrideCombinedRoles() throws Exception {
        UserDto requester = createUser("requester", "ROLE_EMPLOYEE");
        UserDto approver = createUser("candidate", "ROLE_APPROVER");
        UserDto multi = createUser("combined", "ROLE_ADMIN", "ROLE_EMPLOYEE", "ROLE_APPROVER");
        long requesterId = Long.parseLong(requester.getId());
        long approverId = Long.parseLong(approver.getId());
        long multiId = Long.parseLong(multi.getId());
        long groupId = Long.parseLong(groups.create(mapper.readTree("{\"code\":\"G" + unique()
                + "\",\"name\":\"Reviewers\"}"), 1L).getId());
        var before = policy.currentActor(approverId);
        assertFalse(before.belongsTo(groupId));
        assertThrows(ForbiddenActionException.class,
                () -> policy.requireClaimCandidate(before, 201L, requesterId, groupId));

        addMember(groupId, approverId);
        var member = policy.currentActor(approverId);
        assertTrue(member.belongsTo(groupId));
        policy.requireClaimCandidate(member, 201L, requesterId, groupId);
        policy.requireDecisionAssignee(member, 201L, requesterId, approverId, groupId);
        var groupTask = new ContextualAuthorizationPolicy.TaskContext(requesterId, null, groupId, false, true, true);
        assertTrue(policy.canReadTask(member, groupTask));
        var directTask = new ContextualAuthorizationPolicy.TaskContext(requesterId, approverId, null, true, false, true);
        var assignedFromGroup = new ContextualAuthorizationPolicy.TaskContext(requesterId, approverId, groupId, true, false, true);
        assertTrue(policy.canReadTask(member, directTask));
        assertTrue(policy.canReadTask(member, assignedFromGroup));
        assertFalse(policy.canReadTask(member,
                new ContextualAuthorizationPolicy.TaskContext(requesterId, approverId, null, true, false, false)));
        assertFalse(policy.canReadTask(member,
                new ContextualAuthorizationPolicy.TaskContext(requesterId, null, groupId, false, false, true)));
        assertTrue(policy.canReadRequest(member,
                new ContextualAuthorizationPolicy.RequestContext(requesterId, true, groupTask)));
        assertFalse(policy.canReadRequest(member,
                new ContextualAuthorizationPolicy.RequestContext(requesterId, false, groupTask)));

        addMember(groupId, multiId);
        var multiActor = policy.currentActor(multiId);
        var selfTask = new ContextualAuthorizationPolicy.TaskContext(multiId, null, groupId, false, true, true);
        assertFalse(policy.canReadTask(multiActor, selfTask));
        assertThrows(ForbiddenActionException.class,
                () -> policy.requireClaimCandidate(multiActor, 202L, multiId, groupId));
        assertThrows(ForbiddenActionException.class,
                () -> policy.requireDecisionAssignee(multiActor, 202L, multiId, multiId, groupId));

        removeMember(groupId, approverId, multiId);
        var removed = policy.currentActor(approverId);
        assertFalse(removed.belongsTo(groupId));
        assertFalse(policy.canReadTask(removed, groupTask));
        assertFalse(policy.canReadTask(removed, assignedFromGroup));
        assertTrue(policy.canReadTask(removed, directTask));
        assertThrows(ForbiddenActionException.class,
                () -> policy.requireDecisionAssignee(removed, 201L, requesterId, approverId, groupId));
        groups.patch(groupId, mapper.readTree("{\"isActive\":false}"), 1L);
        assertFalse(policy.currentActor(multiId).belongsTo(groupId));
    }

    @Test
    void sharedPolicyGuardBlocksExclusiveOrganizationMutation() throws Exception {
        UserDto approver = createUser("locker", "ROLE_APPROVER");
        long actorId = Long.parseLong(approver.getId());
        long departmentId = Long.parseLong(departments.create(mapper.readTree("{\"code\":\"D" + unique()
                + "\",\"name\":\"Before\"}"), 1L).getId());
        CountDownLatch sharedHeld = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<?> reader = pool.submit(() -> {
                transaction().executeWithoutResult(status -> {
                    assertTrue(policy.lockForCommand(actorId).has(RoleCode.ROLE_APPROVER));
                    sharedHeld.countDown();
                    await(release);
                });
            });
            assertTrue(sharedHeld.await(10, TimeUnit.SECONDS));
            Future<?> writer = pool.submit(() -> {
                try { departments.patch(departmentId, mapper.readTree("{\"name\":\"After\"}"), 1L); }
                catch (Exception ex) { throw new RuntimeException(ex); }
            });
            try {
                assertThrows(TimeoutException.class, () -> writer.get(250, TimeUnit.MILLISECONDS));
            } finally {
                release.countDown();
            }
            reader.get(10, TimeUnit.SECONDS);
            writer.get(10, TimeUnit.SECONDS);
        }
        assertEquals("After", jdbc.queryForObject("SELECT name FROM departments WHERE id = ?", String.class, departmentId));
    }

    @Test
    void exclusiveRoleRemovalWinsBeforeSharedGuardAndPolicyRechecks() throws Exception {
        UserDto approver = createUser("revoked", "ROLE_APPROVER");
        long actorId = Long.parseLong(approver.getId());
        CountDownLatch exclusiveHeld = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        doAnswer(invocation -> {
            exclusiveHeld.countDown();
            await(release);
            return null;
        }).when(taskImpact).reconcileUser(eq(actorId), eq(false), eq(true), anySet(), eq(1L));
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<?> writer = pool.submit(() -> {
                try {
                    users.patch(actorId, mapper.readTree("{\"lockVersion\":" + approver.getLockVersion()
                            + ",\"roles\":[\"ROLE_EMPLOYEE\"]}"), 1L);
                } catch (Exception ex) { throw new RuntimeException(ex); }
            });
            assertTrue(exclusiveHeld.await(10, TimeUnit.SECONDS));
            Future<Boolean> reader = pool.submit(() -> transaction().execute(status ->
                    policy.lockForCommand(actorId).has(RoleCode.ROLE_APPROVER)));
            try {
                assertThrows(TimeoutException.class, () -> reader.get(250, TimeUnit.MILLISECONDS));
            } finally {
                release.countDown();
            }
            writer.get(10, TimeUnit.SECONDS);
            assertFalse(reader.get(10, TimeUnit.SECONDS));
        }
        assertThrows(ForbiddenActionException.class,
                () -> policy.requireClaimCandidate(policy.currentActor(actorId), 301L, 1L, 1L));
    }

    @Test
    void disabledActorIsRejectedAndDeniedCommandAuditSurvivesRollback() throws Exception {
        UserDto employee = createUser("disabled", "ROLE_EMPLOYEE");
        long actorId = Long.parseLong(employee.getId());
        var actor = policy.currentActor(actorId);
        long deniedId = 400000L + actorId;
        transaction().executeWithoutResult(status -> {
            var protectedActor = policy.lockForCommand(actorId);
            assertThrows(ForbiddenActionException.class,
                    () -> policy.requireEmployeeOwner(protectedActor, deniedId, 1L));
            status.setRollbackOnly();
        });
        String details = jdbc.queryForObject("SELECT details::text FROM audit_logs WHERE actor_id = ? "
                + "AND entity_id = ? AND action = 'AUTHORIZATION_DENIED' ORDER BY id DESC LIMIT 1",
                String.class, actorId, String.valueOf(deniedId));
        assertTrue(details.contains("REQUEST_WRITE"));
        assertFalse(details.matches("(?is).*(password|hash|token).*"));
        users.patch(actorId, mapper.readTree("{\"lockVersion\":" + employee.getLockVersion()
                + ",\"isActive\":false}"), 1L);
        assertThrows(InsufficientAuthenticationException.class, () -> policy.currentActor(actorId));
    }

    private TransactionTemplate transaction() { return new TransactionTemplate(transactionManager); }

    private UserDto createUser(String prefix, String... roles) throws Exception {
        String suffix = unique();
        var body = mapper.createObjectNode();
        body.put("username", prefix + suffix);
        body.put("email", prefix + suffix + "@example.test");
        body.put("fullName", prefix);
        body.put("password", "policy-test-password");
        var requestedRoles = body.putArray("roles");
        for (String role : roles) requestedRoles.add(role);
        return users.create(body, 1L);
    }

    private void addMember(long groupId, long userId) throws Exception {
        long version = userRepository.findById(userId).orElseThrow().getLockVersion();
        var body = mapper.createObjectNode();
        var ids = body.putArray("memberIds");
        jdbc.queryForList("SELECT user_id FROM approval_group_members WHERE group_id = ?", Long.class, groupId)
                .forEach(id -> ids.add(String.valueOf(id)));
        ids.add(String.valueOf(userId));
        body.putObject("memberVersions").put(String.valueOf(userId), version);
        groups.patch(groupId, body, 1L);
    }

    private void removeMember(long groupId, long removedId, long retainedId) throws Exception {
        long version = userRepository.findById(removedId).orElseThrow().getLockVersion();
        groups.patch(groupId, mapper.readTree("{\"memberIds\":[\"" + retainedId
                + "\"],\"memberVersions\":{\"" + removedId + "\":" + version + "}}"), 1L);
    }

    private static void await(CountDownLatch latch) {
        try {
            if (!latch.await(10, TimeUnit.SECONDS)) throw new AssertionError("Timed out waiting for lock test");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new AssertionError(ex);
        }
    }

    private static String unique() { return UUID.randomUUID().toString().replace("-", "").substring(0, 10); }
}
