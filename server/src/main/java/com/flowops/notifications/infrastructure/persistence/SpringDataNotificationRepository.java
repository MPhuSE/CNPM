package com.flowops.notifications.infrastructure.persistence;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface SpringDataNotificationRepository extends JpaRepository<NotificationJpaEntity, Long> {
    @Query("""
            select n from NotificationJpaEntity n where n.user.id = :userId
            and (:unread is null or (:unread = true and n.readAt is null)
                or (:unread = false and n.readAt is not null))
            order by n.createdAt desc, n.id desc
            """)
    Page<NotificationJpaEntity> findForUser(Long userId, Boolean unread, Pageable pageable);
    Optional<NotificationJpaEntity> findByIdAndUserId(Long id, Long userId);
    boolean existsByEventKeyAndUserIdAndNotificationType(UUID eventKey, Long userId, String notificationType);
    boolean existsByTaskIdAndUserIdAndNotificationType(Long taskId, Long userId, String notificationType);

    @Modifying
    @Query(value = """
            INSERT INTO notifications (event_key, user_id, notification_type, request_id, task_id, title, message)
            VALUES (:eventKey, :userId, 'TASK_OVERDUE', :requestId, :taskId, :title, :message)
            ON CONFLICT DO NOTHING
            """, nativeQuery = true)
    int insertOverdue(UUID eventKey, Long userId, Long requestId, Long taskId, String title, String message);
}
