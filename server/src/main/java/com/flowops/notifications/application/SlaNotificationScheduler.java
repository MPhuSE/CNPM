package com.flowops.notifications.application;

import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.notifications.infrastructure.persistence.SpringDataNotificationRepository;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Component
@ConditionalOnProperty(name = "flowops.scheduler.sla-check-enabled", havingValue = "true", matchIfMissing = true)
public class SlaNotificationScheduler {
    public SlaNotificationScheduler(SpringDataTaskRepository taskRepository, SpringDataNotificationRepository notificationRepository) {
        this.taskRepository = taskRepository;
        this.notificationRepository = notificationRepository;
    }

    private final SpringDataTaskRepository taskRepository;
    private final SpringDataNotificationRepository notificationRepository;

    @Scheduled(cron = "${flowops.scheduler.cron:0 * * * * *}")
    @Transactional
    public void checkOverdueTasks() {
        Instant now = Instant.now();
        List<TaskJpaEntity> overdueTasks = taskRepository.findOverdueTasks(now);

        for (TaskJpaEntity task : overdueTasks) {
            if (task.getAssignee() != null) {
                notificationRepository.insertOverdue(UUID.randomUUID(), task.getAssignee().getId(),
                        task.getRequest().getId(), task.getId(), "Cảnh báo: Tác vụ quá hạn SLA",
                        "Tác vụ '" + task.getWorkflowStep().getStepName() + "' đã vượt quá thời hạn SLA.");
            }
        }
    }

}
