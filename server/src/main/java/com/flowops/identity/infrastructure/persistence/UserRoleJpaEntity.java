package com.flowops.identity.infrastructure.persistence;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MapsId;
import jakarta.persistence.Table;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;

@Entity
@Table(name = "user_roles")
public class UserRoleJpaEntity {
    @EmbeddedId
    private Pk id;

    @MapsId("userId")
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id")
    private UserJpaEntity user;

    @MapsId("roleId")
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "role_id")
    private RoleJpaEntity role;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "assigned_by", nullable = false)
    private UserJpaEntity assignedBy;

    @Column(name = "assigned_at", nullable = false)
    private Instant assignedAt = Instant.now();

    public UserRoleJpaEntity() {}

    public UserRoleJpaEntity(UserJpaEntity user, RoleJpaEntity role, UserJpaEntity actor) {
        this.id = new Pk(user.getId(), role.getId());
        this.user = user;
        this.role = role;
        this.assignedBy = actor;
    }

    public Pk getId() { return id; }
    public RoleJpaEntity getRole() { return role; }
    public UserJpaEntity getUser() { return user; }

    @Embeddable
    public static class Pk implements Serializable {
        @Column(name = "user_id")
        private Long userId;
        @Column(name = "role_id")
        private Long roleId;

        public Pk() {}
        public Pk(Long userId, Long roleId) { this.userId = userId; this.roleId = roleId; }
        @Override public boolean equals(Object other) {
            return other instanceof Pk pk && Objects.equals(userId, pk.userId) && Objects.equals(roleId, pk.roleId);
        }
        @Override public int hashCode() { return Objects.hash(userId, roleId); }
    }
}
