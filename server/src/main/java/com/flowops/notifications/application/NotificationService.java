package com.flowops.notifications.application;

import com.flowops.notifications.api.dto.NotificationDto;
import com.flowops.notifications.infrastructure.persistence.NotificationJpaEntity;
import com.flowops.notifications.infrastructure.persistence.SpringDataNotificationRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.EntityNotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class NotificationService {
    public NotificationService(SpringDataNotificationRepository notificationRepository) {
        this.notificationRepository = notificationRepository;
    }


    private final SpringDataNotificationRepository notificationRepository;

    @Transactional(readOnly = true)
    public PageResponse<NotificationDto> getNotifications(Long userId, Boolean unread, int page, int size) {
        boolean filterUnread = unread != null;
        boolean unreadOnly = Boolean.TRUE.equals(unread);
        var items = notificationRepository.findForUser(userId, filterUnread, unreadOnly, size, (long) page * size)
                .stream().map(this::toDto).toList();
        return PageResponse.of(items, page, size, notificationRepository.countForUser(userId, filterUnread, unreadOnly));
    }

    @Transactional
    public void markAsRead(Long notificationId, Long userId) {
        if (notificationRepository.markUnreadAsRead(notificationId, userId) == 0
                && notificationRepository.findByIdAndUserId(notificationId, userId).isEmpty()) {
            throw new EntityNotFoundException("Thông báo", notificationId);
        }
    }

    private NotificationDto toDto(NotificationJpaEntity n) {
        return NotificationDto.builder()
                .id(String.valueOf(n.getId()))
                .eventKey(n.getEventKey().toString())
                .type(n.getNotificationType())
                .title(n.getTitle())
                .message(n.getMessage())
                .requestId(n.getRequest() != null ? String.valueOf(n.getRequest().getId()) : null)
                .taskId(n.getTaskId() != null ? String.valueOf(n.getTaskId()) : null)
                .readAt(n.getReadAt())
                .createdAt(n.getCreatedAt())
                .build();
    }

}
