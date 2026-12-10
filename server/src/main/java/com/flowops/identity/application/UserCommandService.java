package com.flowops.identity.application;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.persistence.EntityManager;
import com.flowops.identity.api.dto.UserDto;
import com.flowops.identity.infrastructure.persistence.*;
import com.flowops.organization.application.*;
import com.flowops.organization.infrastructure.persistence.DepartmentJpaEntity;
import com.flowops.organization.infrastructure.persistence.SpringDataDepartmentRepository;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

@Service
public class UserCommandService {
    private static final Set<String> CODES = Set.of("ROLE_ADMIN", "ROLE_EMPLOYEE", "ROLE_APPROVER");
    private final SpringDataUserRepository users;
    private final SpringDataUserRoleRepository links;
    private final SpringDataRoleRepository roles;
    private final SpringDataDepartmentRepository departments;
    private final SpringDataUserSessionRepository sessions;
    private final GroupMembershipService memberships;
    private final OrganizationPolicyLock policy;
    private final OrganizationAuditWriter audit;
    private final TaskImpactGate impact;
    private final PasswordEncoder encoder;
    private final UserService queries;
    private final EntityManager entityManager;

    public UserCommandService(SpringDataUserRepository users, SpringDataUserRoleRepository links,
                              SpringDataRoleRepository roles, SpringDataDepartmentRepository departments,
                              SpringDataUserSessionRepository sessions, GroupMembershipService memberships,
                              OrganizationPolicyLock policy, OrganizationAuditWriter audit, TaskImpactGate impact,
                              PasswordEncoder encoder, UserService queries, EntityManager entityManager) {
        this.users = users; this.links = links; this.roles = roles; this.departments = departments;
        this.sessions = sessions; this.memberships = memberships; this.policy = policy;
        this.audit = audit; this.impact = impact; this.encoder = encoder; this.queries = queries;
        this.entityManager = entityManager;
    }

    @Transactional
    public UserDto create(JsonNode body, Long actorId) {
        OrganizationInput.fields(body, "username", "email", "fullName", "password", "departmentId", "managerId", "roles", "isActive");
        String username = OrganizationInput.text(body, "username", true, 100);
        String email = email(body);
        String name = OrganizationInput.text(body, "fullName", true, 200);
        String password = OrganizationInput.text(body, "password", true, 1024);
        NewPasswordPolicy.requireValid(password);
        Set<String> desiredRoles = roleCodes(body);
        Boolean active = OrganizationInput.bool(body, "isActive");
        Long departmentId = OrganizationInput.id(body, "departmentId");
        Long managerId = OrganizationInput.id(body, "managerId");
        UserJpaEntity actor = policy.lockAndRequireAdmin(actorId);
        if (users.existsByUsername(username)) throw conflict("DUPLICATE_USERNAME", "Username already exists");
        if (users.existsByEmailIgnoreCase(email)) throw conflict("DUPLICATE_EMAIL", "Email already exists");
        UserJpaEntity user = new UserJpaEntity();
        user.setUsername(username); user.setEmail(email); user.setFullName(name);
        user.setPasswordHash(encoder.encode(password)); user.setIsActive(active == null || active);
        user.setDepartment(department(departmentId)); user.setManager(manager(managerId, null));
        entityManager.persist(user);
        entityManager.flush();
        for (String code : desiredRoles) links.save(new UserRoleJpaEntity(user, role(code), actor));
        links.flush();
        audit.write(actor, "USER_CREATED", "USER", user.getId(),
                OrganizationAuditWriter.change(null, snapshot(user, desiredRoles, Set.of())));
        return dto(user, desiredRoles);
    }

    @Transactional
    public UserDto patch(Long id, JsonNode body, Long actorId) {
        OrganizationInput.fields(body, "fullName", "email", "departmentId", "managerId", "roles", "groupIds", "isActive", "lockVersion");
        Long expected = OrganizationInput.version(body);
        UserJpaEntity actor = policy.lockAndRequireAdmin(actorId);
        UserJpaEntity user = users.findByIdForUpdate(id).orElseThrow(() -> new EntityNotFoundException("Người dùng", id));
        if (!expected.equals(user.getLockVersion())) throw conflict("USER_STALE", "User version changed");
        Set<String> beforeRoles = currentRoles(user);
        Map<String, Object> before = snapshot(user, beforeRoles, memberships.groupIdsForUser(id));
        Set<String> afterRoles = body.has("roles") ? roleCodes(body) : beforeRoles;
        boolean beforeActive = Boolean.TRUE.equals(user.getIsActive());
        Boolean requestedActive = body.has("isActive") ? OrganizationInput.bool(body, "isActive") : beforeActive;
        boolean afterActive = requestedActive;
        boolean lostApprover = beforeRoles.contains("ROLE_APPROVER") && !afterRoles.contains("ROLE_APPROVER");
        boolean rolesChanged = !beforeRoles.equals(afterRoles);
        boolean activeChanged = beforeActive != afterActive;
        if (beforeActive && beforeRoles.contains("ROLE_ADMIN") && (!afterActive || !afterRoles.contains("ROLE_ADMIN"))
                && users.countActiveAdmins() <= 1)
            throw new BusinessRuleException("LAST_ADMIN_REQUIRED", "At least one active Admin is required");
        Set<Long> desiredGroups = body.has("groupIds") ? OrganizationInput.ids(body, "groupIds") : null;
        if (desiredGroups != null && !desiredGroups.isEmpty() && (!afterActive || !afterRoles.contains("ROLE_APPROVER")))
            throw new BusinessRuleException("MEMBER_NOT_ELIGIBLE", "Group member must be active with ROLE_APPROVER");
        if (body.has("fullName")) user.setFullName(OrganizationInput.text(body, "fullName", true, 200));
        if (body.has("email")) {
            String value = email(body);
            users.findByEmailIgnoreCase(value).filter(other -> !id.equals(other.getId())).ifPresent(other -> {
                throw conflict("DUPLICATE_EMAIL", "Email already exists");
            });
            user.setEmail(value);
        }
        if (body.has("departmentId")) user.setDepartment(department(OrganizationInput.id(body, "departmentId")));
        if (body.has("managerId")) user.setManager(manager(OrganizationInput.id(body, "managerId"), id));
        if (rolesChanged) {
            for (UserRoleJpaEntity link : links.findByUserId(id))
                if (!afterRoles.contains(link.getRole().getCode())) links.delete(link);
            for (String code : afterRoles)
                if (!beforeRoles.contains(code)) links.save(new UserRoleJpaEntity(user, role(code), actor));
            links.flush();
        }
        if (activeChanged) {
            user.setIsActive(afterActive);
            if (!afterActive) {
                user.setAuthVersion(user.getAuthVersion() + 1);
                Instant now = Instant.now();
                for (UserSessionJpaEntity session : sessions.findByUserIdForUpdate(id))
                    if (session.getRevokedAt() == null) session.setRevokedAt(now);
            }
        }
        user.setUpdatedAt(Instant.now()); // Increment @Version for relation-only changes too.
        users.saveAndFlush(user); links.flush();
        if ((activeChanged && !afterActive) || lostApprover)
            memberships.removeAllForUser(user, actor, !afterActive, lostApprover);
        else if (desiredGroups != null) memberships.replaceForUser(user, desiredGroups, actor);
        if ((activeChanged || rolesChanged) && !((activeChanged && !afterActive) || lostApprover))
            impact.requireAdapter().reconcileUser(id, false, false, Set.of(), actor.getId());
        audit.write(actor, "USER_UPDATED", "USER", id,
                OrganizationAuditWriter.change(before, snapshot(user, afterRoles, memberships.groupIdsForUser(id))));
        return dto(user, afterRoles);
    }

    private UserDto dto(UserJpaEntity user, Set<String> roleCodes) {
        UserDto dto = queries.toDto(user);
        dto.setRoles(new ArrayList<>(roleCodes));
        return dto;
    }

    private static Map<String, Object> snapshot(UserJpaEntity user, Set<String> roleCodes, Set<Long> groupIds) {
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("username", user.getUsername());
        state.put("email", user.getEmail());
        state.put("fullName", user.getFullName());
        state.put("isActive", user.getIsActive());
        state.put("departmentId", user.getDepartment() == null ? null : user.getDepartment().getId());
        state.put("managerId", user.getManager() == null ? null : user.getManager().getId());
        state.put("roles", new TreeSet<>(roleCodes));
        state.put("groupIds", new TreeSet<>(groupIds));
        state.put("authVersion", user.getAuthVersion());
        return state;
    }

    private DepartmentJpaEntity department(Long id) {
        if (id == null) return null;
        return departments.findById(id).orElseThrow(() -> new EntityNotFoundException("Phòng ban", id));
    }

    private UserJpaEntity manager(Long id, Long ownerId) {
        if (id == null) return null;
        UserJpaEntity candidate = users.findById(id).orElseThrow(() -> new EntityNotFoundException("Người quản lý", id));
        if (!Boolean.TRUE.equals(candidate.getIsActive())) throw new BusinessRuleException("INVALID_MANAGER", "Manager must be active");
        Set<Long> visited = new HashSet<>();
        for (UserJpaEntity cursor = candidate; cursor != null; cursor = cursor.getManager()) {
            if (!visited.add(cursor.getId()) || cursor.getId().equals(ownerId))
                throw new BusinessRuleException("MANAGER_CYCLE", "Manager hierarchy has a cycle");
        }
        return candidate;
    }

    private RoleJpaEntity role(String code) {
        return roles.findByCode(code).orElseThrow(() -> new OrganizationInputException("Unknown role"));
    }
    private static Set<String> currentRoles(UserJpaEntity user) {
        Set<String> result = new HashSet<>();
        user.getRoles().forEach(r -> result.add(r.getCode()));
        return result;
    }
    private static Set<String> roleCodes(JsonNode body) {
        JsonNode value = body.get("roles");
        if (value == null || !value.isArray() || value.isEmpty()) throw new OrganizationInputException("Invalid roles");
        Set<String> codes = new HashSet<>();
        for (JsonNode item : value)
            if (!item.isTextual() || !CODES.contains(item.textValue()) || !codes.add(item.textValue()))
                throw new OrganizationInputException("Invalid roles");
        return codes;
    }
    private static String email(JsonNode body) {
        String value = OrganizationInput.text(body, "email", true, 255);
        if (!value.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")) throw new OrganizationInputException("Invalid email");
        return value;
    }
    private static ConcurrencyConflictException conflict(String code, String message) {
        return new ConcurrencyConflictException(code, message);
    }
}
