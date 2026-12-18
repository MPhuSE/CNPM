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
import com.flowops.notifications.application.OverdueNotificationWriter;
import com.flowops.notifications.infrastructure.persistence.NotificationJpaEntity;
import com.flowops.notifications.infrastructure.persistence.SpringDataNotificationRepository;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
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
import com.flowops.workflowruntime.application.ExecutionRuntime;
import com.flowops.workflowconfig.api.dto.ExecutionGraph.Kind;
import com.flowops.workflowconfig.application.WorkflowPermissions;
import com.flowops.workflowruntime.application.AssignmentResolver;
import com.flowops.workflowruntime.application.WorkflowTaskWriter;
import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.identity.domain.RoleCode;
import com.flowops.operations.application.CommandReceipts;
import com.flowops.operations.api.dto.RecoverIncidentRequest;
import com.flowops.organization.application.ContextualAuthorizationPolicy;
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
                       AssignmentResolver assignments, WorkflowTaskWriter taskWriter, OrganizationPolicyLock policyLock,
                       ContextualAuthorizationPolicy authorization, CommandReceipts receipts, ExecutionRuntime execution,
                       WorkflowPermissions workflowPermissions, ApprovalDelegations delegations,
                       OverdueNotificationWriter overdueWriter) {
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
        this.authorization = authorization;
        this.receipts = receipts;
        this.execution = execution;
        this.workflowPermissions = workflowPermissions;
        this.delegations = delegations;
        this.overdueWriter = overdueWriter;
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
    private final ContextualAuthorizationPolicy authorization;
    private final CommandReceipts receipts;
    private final ExecutionRuntime execution;
    private final WorkflowPermissions workflowPermissions;
    private final ApprovalDelegations delegations;
    private final OverdueNotificationWriter overdueWriter;

    @Transactional(readOnly = true)
    public PageResponse<TaskSummaryDto> getTasks(String scope, AssignmentState assignmentState, Boolean overdue,
            Long callerId, int page, int size) {
        return getTasks(scope, assignmentState, overdue, callerId, page, size, null);
    }

    @Transactional(readOnly = true)
    public PageResponse<TaskSummaryDto> getTasks(String scope, AssignmentState assignmentState, Boolean overdue,
            Long callerId, int page, int size, com.flowops.workflowconfig.domain.WorkflowKind kind) {
        var caller = authorization.currentActor(callerId);
        Page<TaskJpaEntity> taskPage;

        var pageable = PageRequest.of(Math.max(0, page), Math.clamp(size, 1, 100));
        var now = Instant.now();
        if (assignmentState == AssignmentState.NEEDS_ASSIGNMENT) {
            if (!caller.has(RoleCode.ROLE_ADMIN)) {
                throw new ForbiddenActionException("ACCESS_DENIED", "Hàng đợi điều phối chỉ dành cho quản trị viên");
            }
            taskPage = taskRepository.findCoordinationTasks(assignmentState, overdue, now, pageable);
        } else if (!caller.has(RoleCode.ROLE_APPROVER)) {
            taskPage = Page.empty(pageable);
        } else if ("group".equalsIgnoreCase(scope)) {
            taskPage = taskRepository.findGroupOpenTasks(AssignmentState.GROUP_OPEN, TaskStatus.PENDING, callerId, kind, overdue, now, pageable);
        } else {
            taskPage = taskRepository.findEligibleAssignedTasks(callerId, kind, overdue, now, pageable);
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
        var caller = authorization.currentActor(callerId);
        var context = new ContextualAuthorizationPolicy.TaskContext(task.getRequest().getRequester().getId(),
                task.getAssignee() == null ? null : task.getAssignee().getId(), groupId(task),
                task.getAssignmentState() == AssignmentState.ASSIGNED,
                task.getAssignmentState() == AssignmentState.GROUP_OPEN, task.getStatus() == TaskStatus.PENDING);
        boolean mayHandle = authorization.canReadTask(caller, context);
        boolean workManager = task.getActivationId() != null && execution.node(task).kind() == Kind.WORK
                && managesStage(caller, task, task.getWorkflowStep().getStepKey());
        boolean routingBlocked = hasRoutingIncident(task.getRequest().getId());
        var node = task.getActivationId() == null ? null : execution.node(task);
        var work = node != null && node.kind() == Kind.WORK ? node : null;
        var items = work == null ? List.<ExecutionRuntime.WorkItem>of() : execution.workItems(task);
        boolean itemAssignee = work != null && task.getStatus() == TaskStatus.PENDING && eligibleWorkItemActor(caller, task)
                && items.stream().anyMatch(item -> Long.toString(callerId).equals(item.assigneeId()));
        if (!workManager && !itemAssignee) authorization.requireTaskRead(caller, taskId, context);
        if (!routingBlocked && mayHandle) {
            if (context.groupOpen()) {
                allowedActions.add("CLAIM");
            } else if (context.assigned() && work != null) {
                allowedActions.add("COMPLETE_WORK");
            } else if (context.assigned()) {
                allowedActions.add("APPROVE");
                allowedActions.add("REJECT");
                if (Boolean.TRUE.equals(task.getWorkflowStep().getAllowRequestChanges())) {
                    allowedActions.add("REQUEST_CHANGES");
                }
            }
        }
        if (!routingBlocked && workManager && task.getStatus() == TaskStatus.PENDING
                && execution.previousWorkStep(task).filter(step -> managesStage(caller, task, step)).isPresent()) {
            allowedActions.add("RETURN_PREVIOUS_STAGE");
        }
        if (!routingBlocked && task.getStatus() == TaskStatus.PENDING && workManager && !items.isEmpty())
            allowedActions.add("ASSIGN_WORK_ITEMS");
        if (!routingBlocked && itemAssignee) allowedActions.add("HANDLE_WORK_ITEMS");
        allowedActions.add("VIEW");

        Object parsedFormData = parseJson(task.getRevision().getFormData());

        return TaskDetailDto.builder()
                .id(String.valueOf(task.getId()))
                .requestId(String.valueOf(task.getRequest().getId()))
                .requestCode(task.getRequest().getRequestCode())
                .requestTitle(task.getRequest().getTitle())
                .requesterName(task.getRequest().getRequester().getFullName())
                .workflowName(task.getWorkflowVersion().getWorkflowDefinition().getName())
                .workflowKind(task.getWorkflowVersion().getWorkflowDefinition().getKind())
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
                .formSchema(parseJson(task.getWorkflowVersion().getFormSchema()))
                .actionLockReason(routingBlocked ? "ROUTING_ERROR" : null)
                .work(work)
                .stageInput(work == null ? null : execution.stageInput(task))
                .workItems(workManager || mayHandle ? items
                        : items.stream().filter(item -> Long.toString(callerId).equals(item.assigneeId())).toList())
                .modelVersion(task.getWorkflowVersion().getModelVersion())
                .allowRequestChanges(task.getWorkflowStep().getAllowRequestChanges())
                .allowedActions(allowedActions)
                .build();
    }

    private boolean isEligibleGroupMember(TaskJpaEntity task, Long userId) {
        return assignments.eligibleGroupMembers(task.getCandidateGroup(), task.getRequest()).stream()
                .anyMatch(user -> userId.equals(user.getId()));
    }

    public record WorkItemCommand(@jakarta.validation.constraints.NotNull Boolean complete,
                                  @jakarta.validation.constraints.NotNull Long taskVersion,
                                  @jakarta.validation.constraints.NotNull Long requestVersion) {}

    public record WorkItemAssignment(Long assigneeId, @jakarta.validation.constraints.NotNull Long taskVersion,
                                     @jakarta.validation.constraints.NotNull Long requestVersion) {}
    public record WorkItemCandidate(String id, String name) {}

    @Transactional(readOnly = true)
    public List<WorkItemCandidate> workItemCandidates(long id, long caller) {
        var task = taskRepository.findById(id).orElseThrow(() -> new EntityNotFoundException("Tác vụ", id));
        requireStageManager(authorization.currentActor(caller), task);
        if (task.getActivationId() == null || execution.node(task).kind() != Kind.WORK)
            throw new BusinessRuleException("INVALID_WORK_ACTION", "Tác vụ không có công việc con");
        if (task.getStatus() != TaskStatus.PENDING) return List.of();
        var candidates = task.getCandidateGroup() == null ? userRepository.findAllActiveApprovers()
                : assignments.eligibleGroupMembers(task.getCandidateGroup(), task.getRequest());
        return candidates.stream().filter(candidate -> assignments.isEligible(candidate, task.getRequest()))
                .map(candidate -> new WorkItemCandidate(candidate.getId().toString(), candidate.getFullName())).toList();
    }

    @Transactional
    public void assignWorkItem(long id, int number, WorkItemAssignment command, long caller, UUID key) {
        var actor = authorization.lockForCommand(caller);
        var receipt = receipts.begin(caller, "WORK_ITEM_ASSIGN", key, id, number, command);
        var task = lockRequestAndTask(id);
        requireStageManager(actor, task);
        if (receipt.replay()) return;
        requirePending(task);
        requireNoRoutingIncident(task.getRequest().getId());
        requireCurrentTaskSnapshot(task, command.taskVersion(), command.requestVersion(), null);
        if (task.getActivationId() == null || execution.node(task).kind() != Kind.WORK)
            throw new BusinessRuleException("INVALID_WORK_ACTION", "Tác vụ không có công việc con");
        var target = command.assigneeId() == null ? null : user(command.assigneeId());
        if (target != null && (!assignments.isEligible(target, task.getRequest())
                || (task.getCandidateGroup() != null && !isEligibleGroupMember(task, target.getId()))))
            throw new BusinessRuleException("ASSIGNEE_INELIGIBLE", "Người xử lý không thuộc phạm vi giai đoạn");
        execution.assignWorkItem(task, number, command.assigneeId());
        task.setUpdatedAt(Instant.now());
        var event = recordTaskChange(task, user(caller), "WORK_ITEM_ASSIGNED", "Công việc con #" + number, null, target);
        if (target != null) sendNotification(event, target, "TASK_ASSIGNED", task,
                "Bạn được phân công công việc con", task.getRequest().getTitle());
        receipts.complete(receipt, task.getRequest(), task, 204, Map.of());
    }

    private boolean eligibleWorkItemActor(ContextualAuthorizationPolicy.Actor actor, TaskJpaEntity task) {
        return actor.has(RoleCode.ROLE_APPROVER) && actor.id() != task.getRequest().getRequester().getId()
                && (task.getCandidateGroup() == null || actor.belongsTo(groupId(task)));
    }

    public record ReturnStageCommand(@jakarta.validation.constraints.NotBlank
                                     @jakarta.validation.constraints.Size(max = 2000) String reason,
                                     @jakarta.validation.constraints.NotNull Long taskVersion,
                                     @jakarta.validation.constraints.NotNull Long requestVersion) {}

    @Transactional
    public ReturnedStage returnPreviousStage(long id, ReturnStageCommand command, long caller, UUID key) {
        var actor = authorization.lockForCommand(caller);
        String reason = command.reason().strip();
        var receipt = receipts.begin(caller, "RETURN_STAGE", key, id, command.taskVersion(), command.requestVersion(), reason);
        var task = lockRequestAndTask(id);
        requireStageManager(actor, task);
        var previous = execution.previousWorkStep(task).orElseThrow(() ->
                new BusinessRuleException("NO_PREVIOUS_WORK_STAGE", "Không có giai đoạn thực hiện liền trước"));
        if (!managesStage(actor, task, previous))
            throw new ForbiddenActionException("ACCESS_DENIED", "Bạn cần quyền quản trị ở cả hai giai đoạn");
        if (receipt.replay()) return receipts.response(receipt, ReturnedStage.class);
        requirePending(task);
        requireNoRoutingIncident(task.getRequest().getId());
        requireCurrentTaskSnapshot(task, command.taskVersion(), command.requestVersion(), null);
        Instant now = Instant.now();
        task.setStatus(TaskStatus.CANCELLED);
        task.setCompletedAt(now);
        var operator = user(caller);
        task.setCompletedBy(operator);
        task.setDecisionReason(reason);
        incidentRepository.findByTaskIdAndIncidentTypeAndStatus(id, "ASSIGNMENT_REQUIRED", "OPEN")
                .ifPresent(incident -> resolveIncident(incident, operator, reason));
        var reopened = execution.returnToPreviousWork(task, previous, now);
        recordTaskChange(task, operator, "STAGE_RETURNED", reason, null, null);
        recordTaskChange(reopened, operator, "STAGE_REOPENED", reason, null, reopened.getAssignee());
        var response = new ReturnedStage(reopened.getId().toString());
        receipts.complete(receipt, task.getRequest(), reopened, 200, response);
        return response;
    }

    public record ReturnedStage(String taskId) {}

    @Transactional
    public void updateWorkItem(long id, int number, WorkItemCommand command, long caller, UUID key) {
        var actor = authorization.lockForCommand(caller);
        var receipt = receipts.begin(caller, "WORK_ITEM", key, id, number, command);
        var task = lockRequestAndTask(id);
        var request = task.getRequest();
        var item = task.getActivationId() == null ? null : execution.workItems(task).stream()
                .filter(row -> row.number() == number).findFirst().orElse(null);
        if (item == null || item.assigneeId() == null) {
            authorization.requireDecisionAssignee(actor, id, request.getRequester().getId(),
                    task.getAssignee() == null ? null : task.getAssignee().getId(), groupId(task));
        } else if (!Long.toString(caller).equals(item.assigneeId()) || !eligibleWorkItemActor(actor, task)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Chỉ người được giao mới xử lý công việc con này");
        }
        if (receipt.replay()) return;
        requirePending(task);
        requireNoRoutingIncident(request.getId());
        requireCurrentTaskSnapshot(task, command.taskVersion(), command.requestVersion(), null);
        execution.setWorkItem(task, number, command.complete(), caller);
        task.setUpdatedAt(Instant.now());
        receipts.complete(receipt, request, task, 204, Map.of());
    }

    @Transactional
    public TaskDetailDto claimTask(Long taskId, ClaimTaskRequest req, Long callerId, UUID key) {
        var actor = authorization.lockForCommand(callerId);
        var receipt = receipts.begin(callerId, "CLAIM", key, taskId, req.getRequestVersion(),
                req.getTaskVersion(), Long.valueOf(req.getRevisionId()));
        var task = lockRequestAndTask(taskId);
        authorization.requireClaimCandidate(actor, taskId, task.getRequest().getRequester().getId(), groupId(task));
        if (receipt.replay()) {
            if (task.getAssignee() == null || !callerId.equals(task.getAssignee().getId())) {
                throw new ForbiddenActionException("ACCESS_DENIED", "Bạn không còn được giao nhiệm vụ này");
            }
            return receipts.response(receipt, TaskDetailDto.class);
        }
        requirePending(task);
        requireNoRoutingIncident(task.getRequest().getId());
        requireCurrentTaskSnapshot(task, req.getTaskVersion(), req.getRequestVersion(), req.getRevisionId());
        if (task.getAssignmentState() != AssignmentState.GROUP_OPEN) {
            throw new ConcurrencyConflictException("TASK_ALREADY_CLAIMED", "Tác vụ đã được nhận");
        }

        var caller = user(callerId);
        task.setAssignee(caller);
        task.setAssignmentState(AssignmentState.ASSIGNED);
        task.setClaimedAt(Instant.now());
        taskRepository.flush();

        UUID eventKey = recordTaskChange(task, caller, "CLAIMED", null, null, caller);
        sendNotification(eventKey, task.getRequest().getRequester(), "TASK_CLAIMED", task,
                "Nhiệm vụ đã được nhận", "Hồ sơ đã có người xử lý");
        var response = getTaskDetail(taskId, callerId);
        receipts.complete(receipt, task.getRequest(), task, 200, response);
        return response;
    }

    public void decideTask(Long taskId, DecisionTaskRequest req, Long callerId, UUID key) {
        try {
            decisionTransaction.executeWithoutResult(status -> applyDecision(taskId, req, callerId, key));
        } catch (RoutingFailure failure) {
            decisionTransaction.executeWithoutResult(status -> recordRoutingFailure(taskId, failure));
            throw failure;
        }
    }

    private void applyDecision(Long taskId, DecisionTaskRequest req, Long callerId, UUID key) {
        var actor = authorization.lockForCommand(callerId);
        String reason = req.getReason() == null ? null : req.getReason().strip();
        var receipt = req.getWork() == null
                ? receipts.begin(callerId, "DECISION", key, taskId, req.getRequestVersion(),
                    req.getTaskVersion(), Long.valueOf(req.getRevisionId()), req.getAction(), reason)
                : receipts.begin(callerId, "DECISION", key, taskId, req.getRequestVersion(),
                    req.getTaskVersion(), Long.valueOf(req.getRevisionId()), req.getAction(), reason, req.getWork());
        var task = lockRequestAndTask(taskId);
        var request = task.getRequest();
        UserJpaEntity caller = task.getAssignee();
        authorization.requireDecisionAssignee(actor, taskId, request.getRequester().getId(),
                caller == null ? null : caller.getId(), groupId(task));
        if (receipt.replay()) return;
        requirePending(task);
        requireNoRoutingIncident(request.getId());
        requireCurrentTaskSnapshot(task, req.getTaskVersion(), req.getRequestVersion(), req.getRevisionId());
        delegations.requireCurrent(task, Instant.now());
        if (task.getAssignmentState() != AssignmentState.ASSIGNED) {
            throw new ConcurrencyConflictException("TASK_STALE", "Tác vụ chưa được phân công");
        }
        if (req.getAction() != TaskAction.APPROVE && (reason == null || reason.isBlank())) {
            throw new BusinessRuleException("REASON_REQUIRED", "Lý do quyết định là bắt buộc");
        }
        if (req.getAction() == TaskAction.REQUEST_CHANGES
                && !Boolean.TRUE.equals(task.getWorkflowStep().getAllowRequestChanges())) {
            throw new BusinessRuleException("CHANGES_NOT_ALLOWED", "Bước duyệt không cho phép yêu cầu bổ sung");
        }
        boolean v2 = task.getActivationId() != null;
        boolean work = v2 && execution.node(task).kind() == Kind.WORK;
        if (work) {
            if (req.getAction() != TaskAction.APPROVE)
                throw new BusinessRuleException("INVALID_WORK_ACTION", "Use the work completion action");
            execution.validateWork(task, req.getWork());
        } else if (req.getWork() != null) {
            throw new BusinessRuleException("INVALID_WORK_ACTION", "Checklist is only available at work steps");
        }
        Long taskVersion = task.getLockVersion();
        Long requestVersion = request.getLockVersion();
        Instant now = Instant.now();

        task.setStatus(TaskStatus.COMPLETED);
        task.setActionTaken(req.getAction());
        task.setDecisionReason(reason);
        task.setCompletedBy(caller);
        task.setCompletedAt(now);
        taskRepository.save(task);

        UUID eventKey = recordTaskChange(task, caller, work ? "WORK_COMPLETED" : req.getAction().name(), reason, null, null);

        switch (req.getAction()) {
            case APPROVE -> {
                if (v2) {
                    try {
                        execution.advance(task, req.getWork(), now);
                    } catch (RuntimeException ex) {
                        log.error("Failed to advance workflow execution for task {}", taskId, ex);
                        throw new RoutingFailure("Không thể đánh giá bước tiếp theo", request.getId(),
                                task.getRevision().getId(), request.getWorkflowVersion().getId(),
                                task.getWorkflowStep().getId(), callerId, requestVersion, taskVersion);
                    }
                    break;
                }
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

                if (routing.isRoutingError() || (!routing.isEndApproved() && routing.getNextStep() == null)) {
                    throw new RoutingFailure(Objects.requireNonNullElse(routing.getErrorMessage(), "Không tìm thấy bước tiếp theo"),
                            request.getId(), task.getRevision().getId(),
                            request.getWorkflowVersion().getId(), task.getWorkflowStep().getId(), callerId,
                            requestVersion, taskVersion);
                }
                if (routing.isEndApproved()) {
                    request.setStatus(RequestStatus.APPROVED);
                    request.setCompletedAt(now);
                    requestRepository.save(request);

                    // Notify requester
                    sendNotification(eventKey, request.getRequester(), "REQUEST_APPROVED", task,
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
                if (v2) execution.cancel(request, now);
                request.setStatus(RequestStatus.REJECTED);
                request.setCompletedAt(now);
                requestRepository.save(request);

                sendNotification(eventKey, request.getRequester(), "REQUEST_REJECTED", task,
                        "Hồ sơ bị từ chối", "Hồ sơ '" + request.getTitle() + "' đã bị từ chối: " + reason);
            }
            case REQUEST_CHANGES -> {
                if (v2) execution.suspendForAmendment(task, now);
                request.setCurrentStep(task.getWorkflowStep());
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

                sendNotification(eventKey, request.getRequester(), "CHANGES_REQUESTED", task,
                        "Hồ sơ cần bổ sung thông tin", "Người duyệt yêu cầu bổ sung thông tin: " + reason);
            }
        }

        receipts.complete(receipt, request, task, 200, Map.of());
    }

    private void requirePending(TaskJpaEntity task) {
        var request = task.getRequest();
        if (task.getStatus() != TaskStatus.PENDING || request.getStatus() != RequestStatus.PENDING
                || request.getCurrentRevision() == null
                || !request.getCurrentRevision().getId().equals(task.getRevision().getId())
                || (task.getActivationId() == null && (request.getCurrentStep() == null
                    || !request.getCurrentStep().getId().equals(task.getWorkflowStep().getId())))) {
            throw new ConcurrencyConflictException("TASK_STALE", "Tác vụ hoặc phiên bản hồ sơ đã thay đổi");
        }
    }

    private Long groupId(TaskJpaEntity task) {
        return task.getCandidateGroup() == null ? null : task.getCandidateGroup().getId();
    }

    private UserJpaEntity user(long id) {
        return userRepository.findById(id).orElseThrow(() -> new EntityNotFoundException("Người dùng", id));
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
        if (!Objects.equals(taskVersion, task.getLockVersion())
                || !Objects.equals(requestVersion, task.getRequest().getLockVersion())
                || (revisionId != null && !Long.valueOf(revisionId).equals(task.getRevision().getId()))) {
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
        policyLock.lockShared();
        RequestJpaEntity request = requestRepository.lockById(failure.requestId).orElse(null);
        TaskJpaEntity task = taskRepository.lockById(taskId).orElse(null);
        if (request == null || task == null || request.getStatus() != RequestStatus.PENDING
                || task.getStatus() != TaskStatus.PENDING || !failure.requestId.equals(task.getRequest().getId())
                || request.getCurrentRevision() == null || !failure.revisionId.equals(request.getCurrentRevision().getId())
                || !failure.revisionId.equals(task.getRevision().getId())
                || !failure.versionId.equals(request.getWorkflowVersion().getId())
                || (task.getActivationId() == null && (request.getCurrentStep() == null
                    || !failure.stepId.equals(request.getCurrentStep().getId())))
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

    @Transactional(readOnly = true)
    public EligibleAssigneesResponseDto getEligibleAssignees(Long taskId, Long adminId) {
        var task = taskRepository.findById(taskId)
                .orElseThrow(() -> new EntityNotFoundException("Tác vụ", taskId));
        requireStageManager(authorization.currentActor(adminId), task);
        var step = task.getWorkflowStep();
        var request = task.getRequest();
        var dto = new EligibleAssigneesResponseDto();
        dto.setTaskId(taskId.toString());
        dto.setAssigneeType(step.getAssigneeType());
        if (task.getAssignee() != null) {
            dto.setCurrentAssigneeId(task.getAssignee().getId().toString());
            dto.setCurrentAssigneeName(task.getAssignee().getFullName());
        }
        if (task.getCandidateGroup() != null) dto.setCandidateGroupName(task.getCandidateGroup().getName());
        Long slotOwner = slotOwner(task);
        boolean group = slotOwner == null && step.getAssigneeType() == com.flowops.workflowconfig.domain.AssigneeType.GROUP;
        dto.setDec02Status(group ? "ENFORCED" : "OPEN");
        if (!group) dto.setDec02Note("Chỉ người được cấu hình hoặc đã ghi nhận lúc gửi hồ sơ được phân công lại.");
        var candidates = slotOwner != null ? userRepository.findById(slotOwner).stream()
                .filter(user -> assignments.isEligible(user, request)).toList()
                : group ? assignments.eligibleGroupMembers(task.getCandidateGroup(), request)
                : java.util.stream.Stream.of(switch (step.getAssigneeType()) {
                    case USER -> step.getAssigneeUser();
                    case REQUESTER_MANAGER -> request.getSourceManager();
                    case DEPARTMENT_MANAGER -> request.getSourceDepartmentManager();
                    case GROUP -> null;
                }).filter(user -> assignments.isEligible(user, request)).toList();
        if (task.getStatus() != TaskStatus.PENDING || hasRoutingIncident(request.getId())) candidates = List.of();
        dto.setCandidates(candidates.stream()
                .filter(user -> !sameUser(task.getAssignee(), user.getId()))
                .map(user -> new EligibleAssigneesResponseDto.CandidateDto(
                        user.getId().toString(), user.getUsername(), user.getFullName(), user.getEmail()))
                .toList());
        return dto;
    }

    @Transactional
    public void reassignTask(Long taskId, ReassignTaskRequest req, Long adminUserId, UUID key) {
        var actor = authorization.lockForCommand(adminUserId);
        Long newAssigneeId = Long.valueOf(req.getNewAssigneeId());
        String reason = req.getReason().strip();
        var receipt = receipts.begin(adminUserId, "REASSIGN", key, taskId,
                req.getRequestVersion(), req.getTaskVersion(), newAssigneeId, reason);
        var task = lockRequestAndTask(taskId);
        requireStageManager(actor, task);
        if (receipt.replay()) return;
        requirePending(task);
        requireNoRoutingIncident(task.getRequest().getId());
        requireCurrentTaskSnapshot(task, req.getTaskVersion(), req.getRequestVersion(), null);

        var newAssignee = user(newAssigneeId);
        var request = task.getRequest();
        var step = task.getWorkflowStep();
        Long slotOwner = slotOwner(task);
        boolean eligible = assignments.isEligible(newAssignee, request) && (slotOwner != null
                ? slotOwner.equals(newAssigneeId) : switch (step.getAssigneeType()) {
            case GROUP -> isEligibleGroupMember(task, newAssigneeId);
            case USER -> sameUser(step.getAssigneeUser(), newAssigneeId);
            case REQUESTER_MANAGER -> sameUser(request.getSourceManager(), newAssigneeId);
            case DEPARTMENT_MANAGER -> sameUser(request.getSourceDepartmentManager(), newAssigneeId);
        });
        if (!eligible) {
            throw new BusinessRuleException("ASSIGNEE_NOT_ELIGIBLE", "Người nhận không có thẩm quyền duyệt bước này");
        }
        if (sameUser(task.getAssignee(), newAssigneeId)) {
            throw new ConcurrencyConflictException("ASSIGNEE_UNCHANGED", "Nhiệm vụ đã được giao cho người này");
        }

        var admin = user(adminUserId);
        var oldAssignee = task.getAssignee();
        task.setAssignee(newAssignee);
        task.setDelegationId(null);
        task.setAssignmentState(AssignmentState.ASSIGNED);
        task.setClaimedAt(null);

        incidentRepository.findByTaskIdAndIncidentTypeAndStatus(taskId, "ASSIGNMENT_REQUIRED", "OPEN")
                .ifPresent(incident -> resolveIncident(incident, admin, reason));
        UUID eventKey = recordTaskChange(task, admin, "REASSIGNED", reason, oldAssignee, newAssignee);
        sendNotification(eventKey, newAssignee, "TASK_REASSIGNED", task,
                "Bạn được phân công nhiệm vụ mới", "Hồ sơ: " + request.getTitle());
        if (task.getDueAt() != null && task.getDueAt().isBefore(Instant.now())) {
            overdueWriter.write(task, newAssigneeId);
        }
        receipts.complete(receipt, request, task, 200, Map.of());
    }

    private void requireStageManager(ContextualAuthorizationPolicy.Actor actor, TaskJpaEntity task) {
        if (task.getActivationId() != null && workflowPermissions.managesStage(actor.id(),
                task.getWorkflowVersion().getWorkflowDefinition().getId(), task.getWorkflowStep().getStepKey())) return;
        authorization.requireReassignAdmin(actor, task.getId());
    }

    private boolean managesStage(ContextualAuthorizationPolicy.Actor actor, TaskJpaEntity task, String step) {
        return actor.has(RoleCode.ROLE_ADMIN) || workflowPermissions.managesStage(actor.id(),
                task.getWorkflowVersion().getWorkflowDefinition().getId(), step);
    }

    private Long slotOwner(TaskJpaEntity task) {
        if (task.getActivationId() == null) return null;
        var approvers = execution.node(task).approvers();
        return approvers.isEmpty() ? null : approvers.get(task.getApprovalSlot());
    }

    @Transactional
    public void recoverRouting(Long incidentId, RecoverIncidentRequest command, Long adminId, UUID key) {
        var actor = authorization.lockForCommand(adminId);
        authorization.requireRecoveryAdmin(actor, incidentId);
        String reason = command.reason().strip();
        var receipt = receipts.begin(adminId, "RECOVER", key, incidentId, command.requestVersion(), reason);
        Long requestId = incidentRepository.findRequestId(incidentId)
                .orElseThrow(() -> new EntityNotFoundException("Sự cố", incidentId));
        var request = requestRepository.lockById(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", requestId));
        if (receipt.replay()) return;

        if (request.getWorkflowVersion().getModelVersion() == 2) {
            var incident = incidentRepository.lockById(incidentId)
                    .orElseThrow(() -> new EntityNotFoundException("Sự cố", incidentId));
            if (!"OPEN".equals(incident.getStatus()) || !"ROUTING_ERROR".equals(incident.getIncidentType())
                    || request.getStatus() != RequestStatus.PENDING
                    || !Objects.equals(request.getLockVersion(), command.requestVersion())
                    || !Objects.equals(request.getCurrentRevision().getId(), incident.getRevision().getId()))
                throw new ConcurrencyConflictException("INCIDENT_STALE", "Trạng thái sự cố hoặc hồ sơ đã thay đổi");
            var admin = user(adminId);
            if ("CHILD_DID_NOT_COMPLETE".equals(incident.getErrorCode()))
                execution.retryFailedChild(request, incident.getStep().getStepKey(), Instant.now());
            var task = incident.getTask();
            if (task != null) {
                requirePending(task);
                recordTaskChange(task, admin, "ROUTING_RECOVERED", reason, null, null);
            }
            resolveIncident(incident, admin, reason);
            receipts.complete(receipt, request, task, 204, Map.of());
            return;
        }

        var task = taskRepository.lockPendingByRequestId(requestId)
                .orElseThrow(() -> new ConcurrencyConflictException("INCIDENT_STALE", "Hồ sơ không còn nhiệm vụ đang chờ"));
        var incident = incidentRepository.lockById(incidentId)
                .orElseThrow(() -> new EntityNotFoundException("Sự cố", incidentId));
        requirePending(task);
        if (!"OPEN".equals(incident.getStatus()) || !"ROUTING_ERROR".equals(incident.getIncidentType())
                || incident.getTask() == null || !task.getId().equals(incident.getTask().getId())
                || !incident.getRevision().getId().equals(task.getRevision().getId())
                || !incident.getStep().getId().equals(task.getWorkflowStep().getId())
                || !incident.getWorkflowVersion().getId().equals(request.getWorkflowVersion().getId())
                || !Objects.equals(command.requestVersion(), request.getLockVersion())) {
            throw new ConcurrencyConflictException("INCIDENT_STALE", "Trạng thái sự cố hoặc hồ sơ đã thay đổi");
        }
        var routing = workflowEngine.evaluateNext(task.getWorkflowStep(), request, task.getRevision());
        if (routing.isRoutingError()) {
            throw new BusinessRuleException("ROUTING_ERROR", "Sự cố định tuyến chưa được khắc phục");
        }

        var admin = user(adminId);
        resolveIncident(incident, admin, reason);
        task.setUpdatedAt(Instant.now());
        UUID eventKey = recordTaskChange(task, admin, "ROUTING_RECOVERED", reason, null, null);
        sendNotification(eventKey, request.getRequester(), "ROUTING_RECOVERED", task,
                "Sự cố điều phối đã được xử lý", "Hồ sơ tiếp tục chờ quyết định duyệt");
        if (task.getAssignee() != null) {
            sendNotification(eventKey, task.getAssignee(), "ROUTING_RECOVERED", task,
                    "Sự cố điều phối đã được xử lý", "Vui lòng tải lại nhiệm vụ trước khi ra quyết định");
        }
        receipts.complete(receipt, request, task, 204, Map.of());
    }

    private static boolean sameUser(UserJpaEntity candidate, Long id) {
        return candidate != null && id.equals(candidate.getId());
    }

    private void resolveIncident(WorkflowIncidentJpaEntity incident, UserJpaEntity admin, String reason) {
        incident.setStatus("RESOLVED");
        incident.setResolvedBy(admin);
        incident.setResolutionReason(reason);
        incident.setClosedAt(Instant.now());
    }

    UUID recordTaskChange(TaskJpaEntity task, UserJpaEntity actor, String action, String reason,
                                  UserJpaEntity oldAssignee, UserJpaEntity newAssignee) {
        UUID eventKey = UUID.randomUUID();
        var event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(task.getRequest());
        event.setRevision(task.getRevision());
        event.setTask(task);
        event.setActor(actor);
        event.setEventType(action);
        event.setReason(reason);
        event.setOldAssignee(oldAssignee);
        event.setNewAssignee(newAssignee);
        eventRepository.save(event);

        var details = objectMapper.createObjectNode();
        if (reason != null) details.put("reason", reason);
        if (oldAssignee != null) details.put("oldAssigneeId", oldAssignee.getId().toString());
        if (newAssignee != null) details.put("newAssigneeId", newAssignee.getId().toString());
        var audit = new AuditLogJpaEntity();
        audit.setEventKey(eventKey);
        audit.setActor(actor);
        audit.setRequest(task.getRequest());
        audit.setRevisionId(task.getRevision().getId());
        audit.setAction(action);
        audit.setEntityType("TASK");
        audit.setEntityId(task.getId().toString());
        audit.setDetails(details.toString());
        auditLogRepository.save(audit);
        return eventKey;
    }

    private void sendNotification(UUID eventKey, UserJpaEntity user, String type, TaskJpaEntity task, String title, String message) {
        NotificationJpaEntity notif = new NotificationJpaEntity();
        notif.setEventKey(eventKey);
        notif.setUser(user);
        notif.setNotificationType(type);
        notif.setRequest(task.getRequest());
        notif.setTaskId(task.getId());
        notif.setTitle(title);
        notif.setMessage(message);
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
