package com.flowops.identity.application;

import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.shared.domain.ForbiddenActionException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.Set;

//Đồng bộ các transaction thay đổi quyền và dữ liệu tổ chức.
//Kiểm tra lại quyền Admin sau khi đã lấy được khóa.
//Bảo đảm quyền không bị thay đổi giữa lúc kiểm tra và thực hiện command
// khoias quyền: shared lock, exclusive lock
@Component
public class OrganizationPolicyLock {
    private static final Set<String> SYSTEM_ROLES = Set.of("ROLE_ADMIN", "ROLE_EMPLOYEE", "ROLE_APPROVER");
    private final JdbcTemplate jdbc;
    private final SpringDataUserRepository users;

    public OrganizationPolicyLock(JdbcTemplate jdbc, SpringDataUserRepository users) {
        this.jdbc = jdbc;
        this.users = users;
    }

    //Lấy exclusive lock, khóa tài khoản Admin và kiểm tra lại quyền Admin
    /** Stable exclusive policy guard; all organization mutations acquire it before entity locks. */
    public UserJpaEntity lockAndRequireAdmin(Long actorId) {
        requireTransaction();
        validateRoles(jdbc.queryForList("SELECT code FROM roles ORDER BY id FOR UPDATE", String.class));

        // Khóa tài khoản thực hiện thao tác
        UserJpaEntity actor = users.findByIdForUpdate(actorId)
                .orElseThrow(() -> new ForbiddenActionException("ACCESS_DENIED", "Admin access required"));

        // Kiểm tra lại trạng thái và quyền hiện tại sau khi lấy khóa.
        if (!Boolean.TRUE.equals(actor.getIsActive()) || actor.getRoles().stream()
                .noneMatch(role -> "ROLE_ADMIN".equals(role.getCode())))
            throw new ForbiddenActionException("ACCESS_DENIED", "Admin access required");

        return actor;
    }

    //Lấy shared lock để bảo vệ command nghiệp vụ
    /** Hold alongside a protected command; conflicts with the exclusive organization guard. */
    public void lockShared() {
        requireTransaction();
        validateRoles(jdbc.queryForList("SELECT code FROM roles ORDER BY id FOR SHARE", String.class));
    }

    //Bắt buộc phải có transaction đang hoạt động để khóa không bị giải phóng ngay sau câu SQL
    private static void requireTransaction() {
        if (!TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Policy lock needs a transaction");
    }

    private static void validateRoles(java.util.List<String> rows) {
        if (rows.size() != 3 || !SYSTEM_ROLES.equals(Set.copyOf(rows)))
            throw new IllegalStateException("System roles must contain exactly three fixed codes");
    }
}
