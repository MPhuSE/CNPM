package com.flowops.notifications.application;

import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.audit.infrastructure.persistence.AuditLogJpaEntity;
import com.flowops.audit.infrastructure.persistence.RequestEventJpaEntity;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.audit.infrastructure.persistence.SpringDataRequestEventRepository;
import com.flowops.notifications.infrastructure.persistence.SpringDataNotificationRepository;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Component
public class OverdueNotificationWriter {
    private static final String TYPE = "TASK_OVERDUE";
    private final SpringDataNotificationRepository notifications;
    private final SpringDataRequestEventRepository events;
    private final SpringDataAuditLogRepository audit;

    public OverdueNotificationWriter(SpringDataNotificationRepository notifications,
                                     SpringDataRequestEventRepository events,
                                     SpringDataAuditLogRepository audit) {
        this.notifications = notifications;
        this.events = events;
        this.audit = audit;
    }

    /** Call while holding the request/task locks with a verified current recipient. */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean write(TaskJpaEntity task, long recipientId) {
        UUID key = UUID.randomUUID();
        var request = task.getRequest();
        if (notifications.insertOverdue(key, recipientId, request.getId(), task.getId(),
                "Tác vụ đã quá hạn SLA") == 0) return false;

        // A reminder is a system event. The recipient is not the actor.
        var event = new RequestEventJpaEntity();
        event.setEventKey(key);
        event.setRequest(request);
        event.setRevision(task.getRevision());
        event.setTask(task);
        event.setEventType(TYPE);
        events.save(event);

        var log = new AuditLogJpaEntity();
        log.setEventKey(key);
        log.setRequest(request);
        log.setRevisionId(task.getRevision().getId());
        log.setAction(TYPE);
        log.setEntityType("TASK");
        log.setEntityId(task.getId().toString());
        audit.save(log);
        return true;
    }
}
