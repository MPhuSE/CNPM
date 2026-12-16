package com.flowops.identity.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;
import org.springframework.data.jpa.repository.Lock;
import jakarta.persistence.LockModeType;

import java.util.Optional;

@Repository
public interface SpringDataUserRepository extends JpaRepository<UserJpaEntity, Long>, JpaSpecificationExecutor<UserJpaEntity> {
    //tim tai khoan theo ten
    Optional<UserJpaEntity> findByUsername(String username);

    // chỉ lấy id để truy vvaans khóa tài khoản
    @org.springframework.data.jpa.repository.Query("select u.id from UserJpaEntity u where u.username = :username")
    Optional<Long> findIdByUsername(String username);

    // Khóa bản ghi user để bảo vệ các thao tác cập nhật cạnh tranh.
    // Khóa được giữ cho đến khi transaction kết thúc.
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select u from UserJpaEntity u where u.id = :id")
    Optional<UserJpaEntity> findByIdForUpdate(Long id);

    Optional<UserJpaEntity> findByEmailIgnoreCase(String email);
    boolean existsByUsername(String username);
    boolean existsByEmailIgnoreCase(String email);

    // Đếm Admin đang hoạt động để bảo vệ quy tắc không mất Admin cuối.
    // Phải thực hiện dưới exclusive policy lock khi thay đổi quyền.
    @org.springframework.data.jpa.repository.Query("select count(u) from UserJpaEntity u join u.roles r where u.isActive = true and r.code = 'ROLE_ADMIN'")
    long countActiveAdmins();

    @org.springframework.data.jpa.repository.Query("select u from UserJpaEntity u join u.roles r where u.isActive = true and r.code = 'ROLE_ADMIN'")
    java.util.List<UserJpaEntity> findActiveAdmins();

    @org.springframework.data.jpa.repository.Query("""
            select u from UserJpaEntity u join u.roles r
            where u.isActive = true and r.code = 'ROLE_APPROVER' order by u.fullName, u.id
            """)
    java.util.List<UserJpaEntity> findAllActiveApprovers();

}
