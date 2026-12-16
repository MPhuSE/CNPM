package com.flowops.workflowruntime.application;

import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.notifications.infrastructure.persistence.NotificationJpaEntity;
import com.flowops.notifications.infrastructure.persistence.SpringDataNotificationRepository;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.requests.infrastructure.persistence.RequestRevisionJpaEntity;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

@Component
public class WorkflowTaskWriter {
    private final SpringDataTaskRepository tasks;
    private final SpringDataIncidentRepository incidents;
    private final SpringDataNotificationRepository notifications;
    private final SpringDataUserRepository users;
    private final AssignmentResolver assignments;
    private final com.fasterxml.jackson.databind.ObjectMapper mapper;
    private final com.flowops.approvals.application.ApprovalDelegations delegations;

    public WorkflowTaskWriter(SpringDataTaskRepository tasks, SpringDataIncidentRepository incidents,
                              SpringDataNotificationRepository notifications, SpringDataUserRepository users,
                              AssignmentResolver assignments, com.fasterxml.jackson.databind.ObjectMapper mapper,
                              com.flowops.approvals.application.ApprovalDelegations delegations) {
        this.tasks = tasks;
        this.incidents = incidents;
        this.notifications = notifications;
        this.users = users;
        this.assignments = assignments;
        this.mapper = mapper;
        this.delegations = delegations;
    }

    public TaskJpaEntity openTask(RequestJpaEntity request, RequestRevisionJpaEntity revision,
                                  RoutingResult routing, UUID eventKey, Instant now) {
        return openTask(request, revision, routing, eventKey, now, null, null);
    }

    public TaskJpaEntity openTask(RequestJpaEntity request, RequestRevisionJpaEntity revision,
                                  RoutingResult routing, UUID eventKey, Instant now, Long activationId, Integer slot) {
        var step = routing.getNextStep();
        var task = new TaskJpaEntity();
        task.setCreatedAt(now);
        task.setRequest(request);
        task.setWorkflowVersion(request.getWorkflowVersion());
        task.setWorkflowStep(step);
        task.setRevision(revision);
        task.setActivation(activationId, slot);
        task.setAssignmentState(routing.getAssignmentState());
        task.setAssignee(routing.getAssignee());
        task.setCandidateGroup(routing.getCandidateGroup());
        delegations.apply(task, now);
        if (step.getSlaHours() != null) task.setDueAt(deadline(request, now, step.getSlaHours()));
        task = tasks.save(task);
        delegations.assigned(task);
        switch (routing.getAssignmentState()) {
            case ASSIGNED -> notify(List.of(task.getAssignee()), task, eventKey, "TASK_ASSIGNED",
                    "Nhiệm vụ mới cần phê duyệt");
            case GROUP_OPEN -> notify(assignments.eligibleGroupMembers(task.getCandidateGroup(), request),
                    task, eventKey, "TASK_ASSIGNED", "Nhiệm vụ nhóm cần nhận việc");
            case NEEDS_ASSIGNMENT -> flagMissingAssignment(task, eventKey);
        }
        return task;
    }

    private Instant deadline(RequestJpaEntity request, Instant now, int hours) {
        String json = request.getWorkflowVersion().getSlaCalendar();
        if (json == null) return now.plus(hours, ChronoUnit.HOURS);
        try {
            return mapper.readValue(json, com.flowops.workflowconfig.domain.SlaCalendar.class).deadline(now, hours);
        } catch (com.fasterxml.jackson.core.JsonProcessingException error) {
            throw new IllegalStateException("Invalid pinned SLA calendar", error);
        }
    }

    public void flagMissingAssignment(TaskJpaEntity task, UUID eventKey) {
        var incident = new WorkflowIncidentJpaEntity();
        incident.setRequest(task.getRequest());
        incident.setRevision(task.getRevision());
        incident.setWorkflowVersion(task.getWorkflowVersion());
        incident.setStep(task.getWorkflowStep());
        incident.setTask(task);
        incident.setIncidentType("ASSIGNMENT_REQUIRED");
        incident.setOperationKey(eventKey);
        incident.setErrorCode("MISSING_APPROVER");
        incidents.save(incident);
        notifyAdmins(task, eventKey, "ASSIGNMENT_REQUIRED", "Hồ sơ cần phân công");
    }

    public void notifyAdmins(TaskJpaEntity task, UUID eventKey, String type, String title) {
        notify(users.findActiveAdmins(), task, eventKey, type, title);
    }

    private void notify(List<UserJpaEntity> recipients, TaskJpaEntity task, UUID eventKey, String type, String title) {
        for (var user : recipients) {
            var notification = new NotificationJpaEntity();
            notification.setEventKey(eventKey);
            notification.setUser(user);
            notification.setRequest(task.getRequest());
            notification.setTaskId(task.getId());
            notification.setNotificationType(type);
            notification.setTitle(title);
            notification.setMessage(task.getRequest().getTitle());
            notifications.save(notification);
        }
    }
}
