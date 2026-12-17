package com.flowops.notifications.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface SpringDataNotificationRepository extends JpaRepository<NotificationJpaEntity, Long> {
    String RECIPIENT_FILTER = """
            FROM notifications n WHERE n.user_id = :userId
            AND (NOT :filterUnread OR (n.read_at IS NULL) = :unread)
            """;

    @Query(value = "SELECT n.* " + RECIPIENT_FILTER + "ORDER BY n.created_at DESC, n.id DESC LIMIT :size OFFSET :offset",
            nativeQuery = true)
    List<NotificationJpaEntity> findForUser(long userId, boolean filterUnread, boolean unread, int size, long offset);

    @Query(value = "SELECT count(*) " + RECIPIENT_FILTER, nativeQuery = true)
    long countForUser(long userId, boolean filterUnread, boolean unread);

    Optional<NotificationJpaEntity> findByIdAndUserId(Long id, Long userId);
    boolean existsByEventKeyAndUserIdAndNotificationType(UUID eventKey, Long userId, String notificationType);
    boolean existsByTaskIdAndUserIdAndNotificationType(Long taskId, Long userId, String notificationType);

    @Modifying
    @Query(value = """
            UPDATE notifications SET read_at = GREATEST(clock_timestamp(), created_at)
            WHERE id = :id AND user_id = :recipient AND read_at IS NULL
            """, nativeQuery = true)
    int markUnreadAsRead(Long id, Long recipient);

    @Modifying
    @Query(value = """
            INSERT INTO notifications (event_key, user_id, notification_type, request_id, task_id, title)
            VALUES (:eventKey, :userId, 'TASK_OVERDUE', :requestId, :taskId, :title)
            ON CONFLICT (task_id, user_id) WHERE notification_type = 'TASK_OVERDUE' DO NOTHING
            """, nativeQuery = true)
    int insertOverdue(UUID eventKey, Long userId, Long requestId, Long taskId, String title);
}
