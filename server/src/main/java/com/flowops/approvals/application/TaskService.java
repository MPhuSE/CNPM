package com.flowops.approvals.application;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.approvals.api.dto.*;
import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskAction;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.infrastructure.persistence.*;
import com.flowops.audit.infrastructure.persistence.AuditLogJpaEntity;
import com.flowops.audit.infrastructure.persistence.RequestEventJpaEntity;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.audit.infrastructure.persistence.SpringDataRequestEventRepository;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.notifications.infrastructure.persistence.NotificationJpaEntity;
import com.flowops.notifications.infrastructure.persistence.SpringDataNotificationRepository;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupMemberJpaEntity;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.infrastructure.persistence.RequestEditJpaEntity;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestEditRepository;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowStepJpaEntity;
import com.flowops.workflowruntime.application.WorkflowEngine;
import com.flowops.workflowruntime.application.AssignmentResolver;
import com.flowops.workflowruntime.application.WorkflowTaskWriter;
import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.*;

@Service
public class TaskService {
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(TaskService.class);
    public TaskService(SpringDataTaskRepository taskRepository, SpringDataRevisionApprovalRepository revisionApprovalRepository, SpringDataRequestRepository requestRepository, SpringDataRequestEditRepository editRepository, SpringDataUserRepository userRepository, SpringDataIncidentRepository incidentRepository, SpringDataRequestEventRepository eventRepository, SpringDataAuditLogRepository auditLogRepository, SpringDataNotificationRepository notificationRepository, WorkflowEngine workflowEngine, ObjectMapper objectMapper, PlatformTransactionManager transactionManager,
                       AssignmentResolver assignments, WorkflowTaskWriter taskWriter, OrganizationPolicyLock policyLock) {
        this.taskRepository = taskRepository;
        this.revisionApprovalRepository = revisionApprovalRepository;
        this.requestRepository = requestRepository;
        this.editRepository = editRepository;
        this.userRepository = userRepository;
        this.incidentRepository = incidentRepository;
        this.eventRepository = eventRepository;
        this.auditLogRepository = auditLogRepository;
        this.notificationRepository = notificationRepository;
        this.workflowEngine = workflowEngine;
        this.objectMapper = objectMapper;
        this.assignments = assignments;
        this.taskWriter = taskWriter;
        this.policyLock = policyLock;
        this.decisionTransaction = new TransactionTemplate(transactionManager);
        this.decisionTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }


    private final SpringDataTaskRepository taskRepository;
    private final SpringDataRevisionApprovalRepository revisionApprovalRepository;
    private final SpringDataRequestRepository requestRepository;
    private final SpringDataRequestEditRepository editRepository;
    private final SpringDataUserRepository userRepository;
    private final SpringDataIncidentRepository incidentRepository;
    private final SpringDataRequestEventRepository eventRepository;
    private final SpringDataAuditLogRepository auditLogRepository;
    private final SpringDataNotificationRepository notificationRepository;
    private final WorkflowEngine workflowEngine;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate decisionTransaction;
    private final AssignmentResolver assignments;
    private final WorkflowTaskWriter taskWriter;
    private final OrganizationPolicyLock policyLock;

    @Transactional(readOnly = true)
    public PageResponse<TaskSummaryDto> getTasks(String scope, AssignmentState assignmentState, Long callerId, int page, int size) {
        UserJpaEntity caller = userRepository.findById(callerId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", callerId));

        Page<TaskJpaEntity> taskPage;

        var pageable = PageRequest.of(page, size);
        if (assignmentState == AssignmentState.NEEDS_ASSIGNMENT) {
            if (!hasActiveRole(caller, "ROLE_ADMIN")) {
                throw new ForbiddenActionException("ACCESS_DENIED", "Hàng đợi điều phối chỉ dành cho quản trị viên");
            }
            taskPage = taskRepository.findByAssignmentStateAndStatus(assignmentState, TaskStatus.PENDING, pageable);
        } else if (!hasActiveRole(caller, "ROLE_APPROVER")) {
            taskPage = Page.empty(pageable);
        } else if ("group".equalsIgnoreCase(scope)) {
            taskPage = taskRepository.findGroupOpenTasks(AssignmentState.GROUP_OPEN, TaskStatus.PENDING, callerId, pageable);
        } else {
            taskPage = taskRepository.findByAssigneeIdAndStatus(callerId, TaskStatus.PENDING, pageable);
        }

        List<TaskSummaryDto> dtos = taskPage.getContent().stream()
                .map(this::toSummaryDto)
                .toList();

        return PageResponse.of(dtos, taskPage.getNumber(), taskPage.getSize(), taskPage.getTotalElements());
    }

    @Transactional(readOnly = true)
    public TaskDetailDto getTaskDetail(Long taskId, Long callerId) {
        TaskJpaEntity task = taskRepository.findById(taskId)
                .orElseThrow(() -> new EntityNotFoundException("Tác vụ", taskId));

        List<String> allowedActions = new ArrayList<>();
        boolean isRequester = Objects.equals(task.getRequest().getRequester().getId(), callerId);
        UserJpaEntity caller = userRepository.findById(callerId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", callerId));
        boolean groupMember = task.getCandidateGroup() != null && isEligibleGroupMember(task, callerId);
        boolean canClaim = task.getAssignmentState() == AssignmentState.GROUP_OPEN && groupMember;
        boolean canDecide = task.getAssignmentState() == AssignmentState.ASSIGNED
                && task.getAssignee() != null && callerId.equals(task.getAssignee().getId())
                && assignments.isEligible(caller, task.getRequest())
                && (task.getCandidateGroup() == null || groupMember);
        if (!isRequester && !hasActiveRole(caller, "ROLE_ADMIN") && !canClaim && !canDecide) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Bạn không có quyền xem nhiệm vụ này");
        }
        if (task.getStatus() == TaskStatus.PENDING && !hasRoutingIncident(task.getRequest().getId())) {
            if (canClaim) {
                allowedActions.add("CLAIM");
            } else if (canDecide) {
                allowedActions.add("APPROVE");
                allowedActions.add("REJECT");
                if (Boolean.TRUE.equals(task.getWorkflowStep().getAllowRequestChanges())) {
                    allowedActions.add("REQUEST_CHANGES");
                }
            }
        }
        allowedActions.add("VIEW");

        Object parsedFormData = parseJson(task.getRevision().getFormData());

        return TaskDetailDto.builder()
                .id(String.valueOf(task.getId()))
                .requestId(String.valueOf(task.getRequest().getId()))
                .requestCode(task.getRequest().getRequestCode())
                .requestTitle(task.getRequest().getTitle())
                .requesterName(task.getRequest().getRequester().getFullName())
                .workflowName(task.getWorkflowVersion().getWorkflowDefinition().getName())
                .stepName(task.getWorkflowStep().getStepName())
                .revisionId(String.valueOf(task.getRevision().getId()))
                .revisionNo(task.getRevision().getRevisionNo())
                .status(task.getStatus())
                .assignmentState(task.getAssignmentState())
                .assigneeName(task.getAssignee() != null ? task.getAssignee().getFullName() : null)
                .candidateGroupName(task.getCandidateGroup() != null ? task.getCandidateGroup().getName() : null)
                .dueAt(task.getDueAt())
                .isOverdue(task.getDueAt() != null && Instant.now().isAfter(task.getDueAt()))
                .createdAt(task.getCreatedAt())
                .taskVersion(task.getLockVersion())
                .requestVersion(task.getRequest().getLockVersion())
                .formData(parsedFormData)
                .allowRequestChanges(task.getWorkflowStep().getAllowRequestChanges())
                .allowedActions(allowedActions)
                .build();
    }

    private boolean hasActiveRole(UserJpaEntity user, String roleCode) {
        return Boolean.TRUE.equals(user.getIsActive())
                && user.getRoles().stream().anyMatch(role -> roleCode.equals(role.getCode()));
    }

    private boolean isEligibleGroupMember(TaskJpaEntity task, Long userId) {
        return assignments.eligibleGroupMembers(task.getCandidateGroup(), task.getRequest()).stream()
                .anyMatch(user -> userId.equals(user.getId()));
    }

    @Transactional
    public TaskDetailDto claimTask(Long taskId, ClaimTaskRequest req, Long callerId) {
        policyLock.lockForRuntime();
        TaskJpaEntity task = lockRequestAndTask(taskId);

        if (task.getStatus() != TaskStatus.PENDING) {
            throw new ConcurrencyConflictException("TASK_NOT_PENDING", "Tác vụ đã kết thúc hoặc không còn hiệu lực");
        }

        requireNoRoutingIncident(task.getRequest().getId());
        requireCurrentTaskSnapshot(task, req.getTaskVersion(), req.getRequestVersion(), req.getRevisionId());

        if (task.getAssignmentState() != AssignmentState.GROUP_OPEN) {
            throw new ConcurrencyConflictException("TASK_ALREADY_CLAIMED", "Tác vụ đã được nhận bởi người khác");
        }

        if (Objects.equals(task.getRequest().getRequester().getId(), callerId)) {
            throw new ForbiddenActionException("SELF_APPROVAL_FORBIDDEN", "Người tạo hồ sơ không được phép nhận nhiệm vụ phê duyệt");
        }

        UserJpaEntity caller = userRepository.findById(callerId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", callerId));

        if (!isEligibleGroupMember(task, callerId)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Bạn không còn quyền nhận nhiệm vụ nhóm này");
        }
        task.setAssignee(caller);
        task.setAssignmentState(AssignmentState.ASSIGNED);
        task.setClaimedAt(Instant.now());
        task = taskRepository.save(task);
        taskRepository.flush();

        // Record event
        UUID eventKey = UUID.randomUUID();
        RequestEventJpaEntity event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(task.getRequest());
        event.setRevision(task.getRevision());
        event.setTask(task);
        event.setActor(caller);
        event.setEventType("CLAIMED");
        eventRepository.save(event);

        return getTaskDetail(taskId, callerId);
    }

    public void decideTask(Long taskId, DecisionTaskRequest req, Long callerId) {
        try {
            decisionTransaction.executeWithoutResult(status -> applyDecision(taskId, req, callerId));
        } catch (RoutingFailure failure) {
            decisionTransaction.executeWithoutResult(status -> recordRoutingFailure(taskId, failure));
            throw failure;
        }
    }

    private void applyDecision(Long taskId, DecisionTaskRequest req, Long callerId) {
        policyLock.lockForRuntime();
        TaskJpaEntity task = lockRequestAndTask(taskId);
        RequestJpaEntity request = task.getRequest();

        if (task.getStatus() != TaskStatus.PENDING) {
            throw new ConcurrencyConflictException("TASK_STALE", "Tác vụ đã kết thúc hoặc thay đổi");
        }

        if (task.getAssignmentState() != AssignmentState.ASSIGNED ||
                task.getAssignee() == null || !Objects.equals(task.getAssignee().getId(), callerId)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Bạn không phải người được giao xử lý tác vụ này");
        }

        requireNoRoutingIncident(request.getId());
        UserJpaEntity caller = task.getAssignee();
        if (!assignments.isEligible(caller, request)
                || (task.getCandidateGroup() != null && !isEligibleGroupMember(task, callerId))) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Bạn không còn quyền duyệt nhiệm vụ này");
        }
        if (request.getStatus() != RequestStatus.PENDING || request.getCurrentRevision() == null
                || !request.getCurrentRevision().getId().equals(task.getRevision().getId())) {
            throw new ConcurrencyConflictException("TASK_STALE", "Phiên bản hồ sơ đã thay đổi");
        }
        requireCurrentTaskSnapshot(task, req.getTaskVersion(), req.getRequestVersion(), req.getRevisionId());
        Long taskVersion = task.getLockVersion();
        Long requestVersion = request.getLockVersion();
        Instant now = Instant.now();

        task.setStatus(TaskStatus.COMPLETED);
        task.setActionTaken(req.getAction());
        task.setDecisionReason(req.getReason());
        task.setCompletedBy(caller);
        task.setCompletedAt(now);
        taskRepository.save(task);

        UUID eventKey = UUID.randomUUID();

        switch (req.getAction()) {
            case APPROVE -> {
                // Record revision approval link
                RevisionApprovalJpaEntity approval = new RevisionApprovalJpaEntity();
                approval.setId(new RevisionApprovalJpaEntity.Pk(task.getRevision().getId(), task.getWorkflowStep().getId()));
                approval.setRequest(request);
                approval.setRevision(task.getRevision());
                approval.setWorkflowStep(task.getWorkflowStep());
                approval.setSourceTask(task);
                approval.setIsInherited(false);
                revisionApprovalRepository.save(approval);

                // Workflow engine evaluation
                RoutingResult routing;
                try {
                    routing = workflowEngine.evaluateNext(task.getWorkflowStep(), request, task.getRevision());
                } catch (RuntimeException ex) {
                    log.error("Failed to evaluate routing for task {}", taskId, ex);
                    throw new RoutingFailure("Không thể đánh giá bước tiếp theo", request.getId(),
                            task.getRevision().getId(), request.getWorkflowVersion().getId(),
                            task.getWorkflowStep().getId(), callerId, requestVersion, taskVersion);
                }

                if (routing.isRoutingError()) {
                    throw new RoutingFailure(routing.getErrorMessage(), request.getId(), task.getRevision().getId(),
                            request.getWorkflowVersion().getId(), task.getWorkflowStep().getId(), callerId,
                            requestVersion, taskVersion);
                }
                if (routing.isEndApproved()) {
                    request.setStatus(RequestStatus.APPROVED);
                    request.setCompletedAt(now);
                    requestRepository.save(request);

                    // Notify requester
                    sendNotification(request.getRequester(), "REQUEST_APPROVED", request, task,
                            "Hồ sơ đã được phê duyệt", "Hồ sơ '" + request.getTitle() + "' đã hoàn tất quá trình phê duyệt.");
                } else if (routing.getNextStep() != null) {
                    WorkflowStepJpaEntity nextStep = routing.getNextStep();
                    request.setCurrentStep(nextStep);
                    requestRepository.save(request);

                    // Release the unique pending-task slot before inserting the next task.
                    taskRepository.flush();
                    taskWriter.openTask(request, task.getRevision(), routing, eventKey, now);
                }
            }
            case REJECT -> {
                if (req.getReason() == null || req.getReason().isBlank()) {
                    throw new BusinessRuleException("REASON_REQUIRED", "Lý do từ chối là bắt buộc");
                }
                request.setStatus(RequestStatus.REJECTED);
                request.setCompletedAt(now);
                requestRepository.save(request);

                sendNotification(request.getRequester(), "REQUEST_REJECTED", request, task,
                        "Hồ sơ bị từ chối", "Hồ sơ '" + request.getTitle() + "' đã bị từ chối: " + req.getReason());
            }
            case REQUEST_CHANGES -> {
                if (!Boolean.TRUE.equals(task.getWorkflowStep().getAllowRequestChanges())) {
                    throw new BusinessRuleException("CHANGES_NOT_ALLOWED", "Bước duyệt không cho phép yêu cầu bổ sung");
                }
                if (req.getReason() == null || req.getReason().isBlank()) {
                    throw new BusinessRuleException("REASON_REQUIRED", "Lý do yêu cầu bổ sung là bắt buộc");
                }
                request.setStatus(RequestStatus.RETURNED);
                requestRepository.save(request);

                // Create working copy in request_edits
                RequestEditJpaEntity edit = editRepository.findById(request.getId())
                        .orElseGet(() -> {
                            RequestEditJpaEntity e = new RequestEditJpaEntity();
                            e.setRequest(request);
                            e.setUpdatedBy(request.getRequester());
                            return e;
                        });
                edit.setBaseRevision(task.getRevision());
                edit.setFormData(task.getRevision().getFormData());
                edit.setUpdatedAt(now);
                editRepository.save(edit);

                sendNotification(request.getRequester(), "CHANGES_REQUESTED", request, task,
                        "Hồ sơ cần bổ sung thông tin", "Người duyệt yêu cầu bổ sung thông tin: " + req.getReason());
            }
        }

        // Record event
        RequestEventJpaEntity event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(request);
        event.setRevision(task.getRevision());
        event.setTask(task);
        event.setActor(caller);
        event.setEventType(req.getAction().name());
        event.setReason(req.getReason());
        eventRepository.save(event);
    }

    private TaskJpaEntity lockRequestAndTask(Long taskId) {
        Long requestId = taskRepository.findRequestId(taskId)
                .orElseThrow(() -> new EntityNotFoundException("Tác vụ", taskId));
        requestRepository.lockById(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", requestId));
        return taskRepository.lockById(taskId)
                .orElseThrow(() -> new EntityNotFoundException("Tác vụ", taskId));
    }

    private void requireCurrentTaskSnapshot(TaskJpaEntity task, Long taskVersion, Long requestVersion, String revisionId) {
        if ((taskVersion != null && !taskVersion.equals(task.getLockVersion()))
                || (requestVersion != null && !requestVersion.equals(task.getRequest().getLockVersion()))
                || (revisionId != null && !revisionId.equals(task.getRevision().getId().toString()))) {
            throw new ConcurrencyConflictException("TASK_STALE", "Tác vụ hoặc phiên bản hồ sơ đã thay đổi");
        }
    }

    private boolean hasRoutingIncident(Long requestId) {
        return incidentRepository.existsByRequestIdAndIncidentTypeAndStatus(requestId, "ROUTING_ERROR", "OPEN");
    }

    private void requireNoRoutingIncident(Long requestId) {
        if (hasRoutingIncident(requestId)) {
            throw new ConcurrencyConflictException("ROUTING_ERROR_OPEN", "Hồ sơ đang có sự cố điều phối");
        }
    }

    private void recordRoutingFailure(Long taskId, RoutingFailure failure) {
        policyLock.lockForRuntime();
        RequestJpaEntity request = requestRepository.lockById(failure.requestId).orElse(null);
        TaskJpaEntity task = taskRepository.lockById(taskId).orElse(null);
        if (request == null || task == null || request.getStatus() != RequestStatus.PENDING
                || task.getStatus() != TaskStatus.PENDING || !failure.requestId.equals(task.getRequest().getId())
                || request.getCurrentRevision() == null || !failure.revisionId.equals(request.getCurrentRevision().getId())
                || !failure.revisionId.equals(task.getRevision().getId())
                || !failure.versionId.equals(request.getWorkflowVersion().getId())
                || request.getCurrentStep() == null || !failure.stepId.equals(request.getCurrentStep().getId())
                || !failure.stepId.equals(task.getWorkflowStep().getId())
                || task.getAssignee() == null || !failure.callerId.equals(task.getAssignee().getId())
                || !Objects.equals(failure.requestVersion, request.getLockVersion())
                || !Objects.equals(failure.taskVersion, task.getLockVersion())
                || hasRoutingIncident(request.getId())) return;

        UUID eventKey = UUID.randomUUID();
        WorkflowIncidentJpaEntity incident = new WorkflowIncidentJpaEntity();
        incident.setRequest(request);
        incident.setRevision(task.getRevision());
        incident.setWorkflowVersion(request.getWorkflowVersion());
        incident.setStep(task.getWorkflowStep());
        incident.setTask(task);
        incident.setIncidentType("ROUTING_ERROR");
        incident.setOperationKey(eventKey);
        incident.setErrorCode(failure.getCode());
        incident.setDetails(objectMapper.createObjectNode().put("message", failure.getMessage()).toString());
        incidentRepository.save(incident);

        RequestEventJpaEntity event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(request);
        event.setRevision(task.getRevision());
        event.setTask(task);
        event.setActor(task.getAssignee());
        event.setEventType("ROUTING_ERROR");
        event.setReason(failure.getMessage());
        eventRepository.save(event);

        AuditLogJpaEntity audit = new AuditLogJpaEntity();
        audit.setEventKey(eventKey);
        audit.setActor(task.getAssignee());
        audit.setRequest(request);
        audit.setRevisionId(task.getRevision().getId());
        audit.setAction("ROUTING_ERROR");
        audit.setEntityType("TASK");
        audit.setEntityId(taskId.toString());
        auditLogRepository.save(audit);

        taskWriter.notifyAdmins(task, eventKey, "ROUTING_ERROR", "Hồ sơ gặp sự cố điều phối");
    }

    private static class RoutingFailure extends BusinessRuleException {
        private final Long requestId;
        private final Long revisionId;
        private final Long versionId;
        private final Long stepId;
        private final Long callerId;
        private final Long requestVersion;
        private final Long taskVersion;

        RoutingFailure(String message, Long requestId, Long revisionId, Long versionId, Long stepId,
                       Long callerId, Long requestVersion, Long taskVersion) {
            super("ROUTING_ERROR", message);
            this.requestId = requestId;
            this.revisionId = revisionId;
            this.versionId = versionId;
            this.stepId = stepId;
            this.callerId = callerId;
            this.requestVersion = requestVersion;
            this.taskVersion = taskVersion;
        }
    }

    @Transactional
    public void reassignTask(Long taskId, ReassignTaskRequest req, Long adminUserId) {
        policyLock.lockForRuntime();
        TaskJpaEntity task = lockRequestAndTask(taskId);
        requireNoRoutingIncident(task.getRequest().getId());
        if (task.getStatus() != TaskStatus.PENDING) {
            throw new ConcurrencyConflictException("TASK_STALE", "Tác vụ đã kết thúc hoặc thay đổi");
        }
        requireCurrentTaskSnapshot(task, req.getTaskVersion(), req.getRequestVersion(), null);

        UserJpaEntity newAssignee = userRepository.findById(Long.valueOf(req.getNewAssigneeId()))
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", req.getNewAssigneeId()));

        UserJpaEntity admin = userRepository.findById(adminUserId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", adminUserId));

        if (!hasActiveRole(admin, "ROLE_ADMIN")) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Chỉ quản trị viên được phân công lại");
        }
        if (!assignments.isEligible(newAssignee, task.getRequest())
                || (task.getCandidateGroup() != null && !isEligibleGroupMember(task, newAssignee.getId()))) {
            throw new ForbiddenActionException("INVALID_ASSIGNEE", "Người nhận không đủ quyền duyệt nhiệm vụ này");
        }
        UserJpaEntity oldAssignee = task.getAssignee();
        task.setAssignee(newAssignee);
        task.setAssignmentState(AssignmentState.ASSIGNED);
        taskRepository.save(task);

        // Close any OPEN incident for this task
        incidentRepository.findByTaskIdAndIncidentTypeAndStatus(taskId, "ASSIGNMENT_REQUIRED", "OPEN")
                .ifPresent(inc -> {
                    inc.setStatus("RESOLVED");
                    inc.setResolvedBy(admin);
                    inc.setResolutionReason(req.getReason());
                    inc.setClosedAt(Instant.now());
                    incidentRepository.save(inc);
                });

        // Record event
        UUID eventKey = UUID.randomUUID();
        RequestEventJpaEntity event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(task.getRequest());
        event.setRevision(task.getRevision());
        event.setTask(task);
        event.setActor(admin);
        event.setEventType("REASSIGNED");
        event.setReason(req.getReason());
        event.setOldAssignee(oldAssignee);
        event.setNewAssignee(newAssignee);
        eventRepository.save(event);

        sendNotification(newAssignee, "TASK_REASSIGNED", task.getRequest(), task,
                "Bạn được phân công nhiệm vụ mới", "Admin đã phân công lại nhiệm vụ cho hồ sơ: " + task.getRequest().getTitle());
    }

    private void sendNotification(UserJpaEntity user, String type, RequestJpaEntity request, TaskJpaEntity task, String title, String msg) {
        NotificationJpaEntity notif = new NotificationJpaEntity();
        notif.setEventKey(UUID.randomUUID());
        notif.setUser(user);
        notif.setNotificationType(type);
        notif.setRequest(request);
        notif.setTaskId(task != null ? task.getId() : null);
        notif.setTitle(title);
        notif.setMessage(msg);
        notificationRepository.save(notif);
    }

    private TaskSummaryDto toSummaryDto(TaskJpaEntity t) {
        return TaskSummaryDto.builder()
                .id(String.valueOf(t.getId()))
                .requestId(String.valueOf(t.getRequest().getId()))
                .requestCode(t.getRequest().getRequestCode())
                .requestTitle(t.getRequest().getTitle())
                .requesterName(t.getRequest().getRequester().getFullName())
                .workflowName(t.getWorkflowVersion().getWorkflowDefinition().getName())
                .stepName(t.getWorkflowStep().getStepName())
                .revisionId(String.valueOf(t.getRevision().getId()))
                .revisionNo(t.getRevision().getRevisionNo())
                .status(t.getStatus())
                .assignmentState(t.getAssignmentState())
                .assigneeName(t.getAssignee() != null ? t.getAssignee().getFullName() : null)
                .candidateGroupName(t.getCandidateGroup() != null ? t.getCandidateGroup().getName() : null)
                .dueAt(t.getDueAt())
                .isOverdue(t.getDueAt() != null && Instant.now().isAfter(t.getDueAt()))
                .createdAt(t.getCreatedAt())
                .taskVersion(t.getLockVersion())
                .requestVersion(t.getRequest().getLockVersion())
                .build();
    }

    private Object parseJson(String json) {
        if (json == null || json.isBlank()) return null;
        try {
            return objectMapper.readValue(json, Object.class);
        } catch (Exception e) {
            return json;
        }
    }

}
