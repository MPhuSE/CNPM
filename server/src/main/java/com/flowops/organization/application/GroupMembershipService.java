package com.flowops.organization.application;

import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRoleRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupMemberJpaEntity;
import com.flowops.organization.infrastructure.persistence.SpringDataApprovalGroupMemberRepository;
import com.flowops.organization.infrastructure.persistence.SpringDataApprovalGroupRepository;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/** The only writer for approval_group_members, shared by user and group PATCH. */
@Service
public class GroupMembershipService {
    private final SpringDataApprovalGroupMemberRepository members;
    private final SpringDataApprovalGroupRepository groups;
    private final SpringDataUserRepository users;
    private final SpringDataUserRoleRepository roles;
    private final TaskImpactGate taskImpact;
    private final OrganizationAuditWriter audit;

    public GroupMembershipService(SpringDataApprovalGroupMemberRepository members, SpringDataApprovalGroupRepository groups,
                                  SpringDataUserRepository users, SpringDataUserRoleRepository roles,
                                  TaskImpactGate taskImpact, OrganizationAuditWriter audit) {
        this.members = members;
        this.groups = groups;
        this.users = users;
        this.roles = roles;
        this.taskImpact = taskImpact;
        this.audit = audit;
    }

    public Set<Long> groupIdsForUser(Long userId) {
        Set<Long> ids = new HashSet<>();
        members.findByUserId(userId).forEach(m -> ids.add(m.getGroup().getId()));
        return ids;
    }

    public Set<Long> memberIdsForGroup(Long groupId) {
        Set<Long> ids = new HashSet<>();
        members.findByGroupId(groupId).forEach(m -> ids.add(m.getUser().getId()));
        return ids;
    }

    public record MembershipDelta(Set<Long> added, Set<Long> removed) {
        public boolean changed() { return !added.isEmpty() || !removed.isEmpty(); }
    }

    public void replaceForUser(UserJpaEntity user, Set<Long> requested, UserJpaEntity actor) {
        Set<Long> current = groupIdsForUser(user.getId());
        Set<Long> add = difference(requested, current);
        Set<Long> remove = difference(current, requested);
        if (add.isEmpty() && remove.isEmpty()) return;
        TaskImpactPort impact = taskImpact.requireAdapter();
        for (Long groupId : new TreeSet<>(union(add, remove))) {
            ApprovalGroupJpaEntity group = groups.findByIdForUpdate(groupId)
                    .orElseThrow(() -> new EntityNotFoundException("Nhóm duyệt", groupId));
            apply(group, user, actor, add.contains(groupId), impact, true);
        }
    }

    public void removeAllForUser(UserJpaEntity user, UserJpaEntity actor, boolean disabled, boolean lostApprover) {
        Set<Long> groupsToRemove = groupIdsForUser(user.getId());
        TaskImpactPort impact = taskImpact.requireAdapter();
        for (Long groupId : new TreeSet<>(groupsToRemove)) {
            ApprovalGroupJpaEntity group = groups.findByIdForUpdate(groupId)
                    .orElseThrow(() -> new EntityNotFoundException("Nhóm duyệt", groupId));
            apply(group, user, actor, false, impact, false);
        }
        members.flush();
        impact.reconcileUser(user.getId(), disabled, lostApprover, groupsToRemove, actor.getId());
    }

    public MembershipDelta replaceForGroup(ApprovalGroupJpaEntity group, Set<Long> requested,
                                Map<Long, Long> expectedVersions, UserJpaEntity actor) {
        Set<Long> current = memberIdsForGroup(group.getId());
        Set<Long> add = difference(requested, current);
        Set<Long> remove = difference(current, requested);
        if (add.isEmpty() && remove.isEmpty()) return new MembershipDelta(Set.of(), Set.of());
        TaskImpactPort impact = taskImpact.requireAdapter();
        for (Long userId : new TreeSet<>(union(add, remove))) {
            UserJpaEntity user = users.findByIdForUpdate(userId)
                    .orElseThrow(() -> new EntityNotFoundException("Người dùng", userId));
            Long expected = expectedVersions.get(userId);
            if (expected == null || !expected.equals(user.getLockVersion()))
                throw new ConcurrencyConflictException("USER_STALE", "User version changed or was not supplied");
            apply(group, user, actor, add.contains(userId), impact, false);
        }
        return new MembershipDelta(Set.copyOf(add), Set.copyOf(remove));
    }

    private void apply(ApprovalGroupJpaEntity group, UserJpaEntity user, UserJpaEntity actor,
                       boolean add, TaskImpactPort impact, boolean notifyImpact) {
        if (add && (!Boolean.TRUE.equals(group.getIsActive()) || !Boolean.TRUE.equals(user.getIsActive())
                || !roles.existsByUserIdAndRoleCode(user.getId(), "ROLE_APPROVER")))
            throw new BusinessRuleException("MEMBER_NOT_ELIGIBLE", "Group member must be active with ROLE_APPROVER");
        ApprovalGroupMemberJpaEntity.Pk key = new ApprovalGroupMemberJpaEntity.Pk(group.getId(), user.getId());
        if (add) {
            ApprovalGroupMemberJpaEntity member = new ApprovalGroupMemberJpaEntity();
            member.setId(key);
            member.setGroup(group);
            member.setUser(user);
            member.setAssignedBy(actor);
            members.save(member);
        } else {
            members.deleteById(key);
        }
        members.flush();
        user.setUpdatedAt(Instant.now()); // Force user @Version on membership-only updates.
        users.saveAndFlush(user);
        if (notifyImpact) impact.reconcileGroup(group.getId(), false, add ? Set.of() : Set.of(user.getId()),
                add ? Set.of(user.getId()) : Set.of(), actor.getId());
        audit.write(actor, add ? "GROUP_MEMBER_ADDED" : "GROUP_MEMBER_REMOVED", "APPROVAL_GROUP",
                group.getId(), Map.of("userId", String.valueOf(user.getId())));
    }

    private static Set<Long> difference(Set<Long> a, Set<Long> b) {
        Set<Long> result = new HashSet<>(a);
        result.removeAll(b);
        return result;
    }
    private static Set<Long> union(Set<Long> a, Set<Long> b) {
        Set<Long> result = new HashSet<>(a);
        result.addAll(b);
        return result;
    }
}
