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

@Component
public class OrganizationPolicyLock {
    private static final Set<String> SYSTEM_ROLES = Set.of("ROLE_ADMIN", "ROLE_EMPLOYEE", "ROLE_APPROVER");
    private final JdbcTemplate jdbc;
    private final SpringDataUserRepository users;

    public OrganizationPolicyLock(JdbcTemplate jdbc, SpringDataUserRepository users) {
        this.jdbc = jdbc;
        this.users = users;
    }

    public void lockForRuntime() {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Policy lock needs a transaction");
        }
        jdbc.queryForList("SELECT code FROM roles ORDER BY id FOR SHARE", String.class);
    }

    /**
     * Lấy exclusive policy lock và kiểm tra lại quyền Admin.
     * Mọi thao tác thay đổi tổ chức phải lấy khóa này
     * trước khi khóa các entity liên quan.
     */
    /** Stable exclusive policy guard; all organization mutations acquire it before entity locks. */
    public UserJpaEntity lockAndRequireAdmin(Long actorId) {
        // Đảm bảo caller đang chạy trong transaction.
        if (!TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Policy lock needs a transaction");

        // Khóa các role row theo thứ tự ID cố định
        // để đồng bộ những transaction thay đổi quyền.
        var rows = jdbc.queryForList("SELECT code FROM roles ORDER BY id FOR UPDATE", String.class);

        // Kiểm tra danh mục role đúng với mô hình phân quyền hệ thống.
        if (rows.size() != 3 || !SYSTEM_ROLES.equals(Set.copyOf(rows)))
            throw new IllegalStateException("System roles must contain exactly three fixed codes");

        // Khóa tài khoản thực hiện thao tác
        UserJpaEntity actor = users.findByIdForUpdate(actorId)
                .orElseThrow(() -> new ForbiddenActionException("ACCESS_DENIED", "Admin access required"));

        // Kiểm tra lại trạng thái và quyền hiện tại sau khi lấy khóa.
        if (!Boolean.TRUE.equals(actor.getIsActive()) || actor.getRoles().stream()
                .noneMatch(role -> "ROLE_ADMIN".equals(role.getCode())))
            throw new ForbiddenActionException("ACCESS_DENIED", "Admin access required");

        return actor;
    }
}
