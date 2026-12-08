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
import com.flowops.identity.domain.RoleCode;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.notifications.infrastructure.persistence.NotificationJpaEntity;
import com.flowops.notifications.infrastructure.persistence.SpringDataNotificationRepository;
import com.flowops.operations.infrastructure.persistence.CommandReceiptJpaEntity;
import com.flowops.operations.infrastructure.persistence.SpringDataCommandReceiptRepository;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupJpaEntity;
import com.flowops.organization.infrastructure.persistence.ApprovalGroupMemberJpaEntity;
import com.flowops.organization.infrastructure.persistence.SpringDataApprovalGroupMemberRepository;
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
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowStepJpaEntity;
import com.flowops.workflowruntime.application.WorkflowEngine;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
public class TaskService {
    public TaskService(
            SpringDataTaskRepository taskRepository,
            SpringDataRevisionApprovalRepository revisionApprovalRepository,
            SpringDataRequestRepository requestRepository,
            SpringDataRequestEditRepository editRepository,
            SpringDataUserRepository userRepository,
            SpringDataApprovalGroupMemberRepository groupMemberRepository,
            SpringDataIncidentRepository incidentRepository,
            SpringDataCommandReceiptRepository commandReceiptRepository,
            SpringDataRequestEventRepository eventRepository,
            SpringDataAuditLogRepository auditLogRepository,
            SpringDataNotificationRepository notificationRepository,
            WorkflowEngine workflowEngine,
            ObjectMapper objectMapper
    ) {
        this.taskRepository = taskRepository;
        this.revisionApprovalRepository = revisionApprovalRepository;
        this.requestRepository = requestRepository;
        this.editRepository = editRepository;
        this.userRepository = userRepository;
        this.groupMemberRepository = groupMemberRepository;
        this.incidentRepository = incidentRepository;
        this.commandReceiptRepository = commandReceiptRepository;
        this.eventRepository = eventRepository;
        this.auditLogRepository = auditLogRepository;
        this.notificationRepository = notificationRepository;
        this.workflowEngine = workflowEngine;
        this.objectMapper = objectMapper;
    }


    private final SpringDataTaskRepository taskRepository;
    private final SpringDataRevisionApprovalRepository revisionApprovalRepository;
    private final SpringDataRequestRepository requestRepository;
    private final SpringDataRequestEditRepository editRepository;
    private final SpringDataUserRepository userRepository;
    private final SpringDataApprovalGroupMemberRepository groupMemberRepository;
    private final SpringDataIncidentRepository incidentRepository;
    private final SpringDataCommandReceiptRepository commandReceiptRepository;
    private final SpringDataRequestEventRepository eventRepository;
    private final SpringDataAuditLogRepository auditLogRepository;
    private final SpringDataNotificationRepository notificationRepository;
    private final WorkflowEngine workflowEngine;
    private final ObjectMapper objectMapper;

    @Transactional(readOnly = true)
    public PageResponse<TaskSummaryDto> getTasks(
            String scope,
            AssignmentState assignmentState,
            Boolean overdue,
            Long callerId,
            int page,
            int size
    ) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(100, Math.max(1, size));

        UserJpaEntity caller = userRepository.findById(callerId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", callerId));
        if (!Boolean.TRUE.equals(caller.getIsActive())) {
            throw new ForbiddenActionException("USER_INACTIVE", "Tài khoản đã bị vô hiệu hóa");
        }

        Instant now = Instant.now();
        Page<TaskJpaEntity> taskPage;

        if (assignmentState == AssignmentState.NEEDS_ASSIGNMENT) {
            if (!hasRole(caller, RoleCode.ROLE_ADMIN)) {
                throw new ForbiddenActionException("ACCESS_DENIED", "Chỉ Quản trị viên mới có quyền xem hàng đợi cần phân công");
            }
            taskPage = taskRepository.findByAssignmentStateAndStatusFiltered(
                    AssignmentState.NEEDS_ASSIGNMENT,
                    TaskStatus.PENDING,
                    overdue,
                    now,
                    PageRequest.of(safePage, safeSize)
            );
        } else if ("group".equalsIgnoreCase(scope)) {
            if (!hasRole(caller, RoleCode.ROLE_APPROVER)) {
                return PageResponse.of(List.of(), safePage, safeSize, 0);
            }
            List<Long> groupIds = groupMemberRepository.findActiveGroupIdsByUserId(callerId);
            if (groupIds.isEmpty()) {
                return PageResponse.of(List.of(), safePage, safeSize, 0);
            }
            taskPage = taskRepository.findGroupOpenInboxTasks(
                    AssignmentState.GROUP_OPEN,
                    TaskStatus.PENDING,
                    groupIds,
                    callerId,
                    overdue,
                    now,
                    PageRequest.of(safePage, safeSize)
            );
        } else {
            taskPage = taskRepository.findPersonalInboxTasks(
                    callerId,
                    AssignmentState.ASSIGNED,
                    TaskStatus.PENDING,
                    overdue,
                    now,
                    PageRequest.of(safePage, safeSize)
            );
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
        UserJpaEntity caller = userRepository.findById(callerId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", callerId));

        if (!Boolean.TRUE.equals(caller.getIsActive())) {
            throw new ForbiddenActionException("NO_ACCESS", "Tài khoản đã bị vô hiệu hóa");
        }

        boolean isRequester = Objects.equals(task.getRequest().getRequester().getId(), callerId);
        boolean isAssignee = task.getAssignee() != null && Objects.equals(task.getAssignee().getId(), callerId);
        boolean hasApproverRole = hasRole(caller, RoleCode.ROLE_APPROVER);
        boolean isAdmin = hasRole(caller, RoleCode.ROLE_ADMIN);
        boolean isActiveGroupMember = task.getCandidateGroup() != null
                && Boolean.TRUE.equals(task.getCandidateGroup().getIsActive())
                && groupMemberRepository.existsByGroupIdAndUserIdAndGroupIsActiveTrue(task.getCandidateGroup().getId(), callerId);

        boolean isEligibleGroupViewer = task.getAssignmentState() == AssignmentState.GROUP_OPEN
                && !isRequester
                && hasApproverRole
                && isActiveGroupMember;

        if (!(isAssignee || isEligibleGroupViewer || isAdmin)) {
            throw new ForbiddenActionException("NO_ACCESS", "Bạn không có quyền truy cập tác vụ này");
        }

        boolean hasOpenRoutingError = incidentRepository.findByRequestIdAndStatus(task.getRequest().getId(), "OPEN")
                .filter(inc -> "ROUTING_ERROR".equals(inc.getIncidentType()))
                .isPresent();

        List<String> allowedActions = new ArrayList<>();
        String actionLockReason = null;

        if (task.getStatus() != TaskStatus.PENDING) {
            actionLockReason = "Tác vụ đã kết thúc (" + task.getStatus() + "), không thể thao tác thêm.";
        } else if (hasOpenRoutingError) {
            actionLockReason = "Hồ sơ đang có sự cố định tuyến (ROUTING_ERROR), tạm khóa thao tác cho đến khi Admin khắc phục.";
        } else if (isRequester) {
            actionLockReason = "Người tạo hồ sơ không được phép nhận hoặc phê duyệt hồ sơ của chính mình.";
        } else if (task.getAssignmentState() == AssignmentState.NEEDS_ASSIGNMENT) {
            actionLockReason = "Tác vụ đang ở trạng thái NEEDS_ASSIGNMENT (chờ Admin điều phối người duyệt hợp lệ).";
        } else if (task.getAssignmentState() == AssignmentState.GROUP_OPEN) {
            if (isEligibleGroupViewer) {
                allowedActions.add("CLAIM");
                actionLockReason = "Tác vụ đang mở cho nhóm (GROUP_OPEN). Vui lòng nhận việc (Claim) trước khi ra quyết định.";
            } else {
                actionLockReason = "Bạn không thuộc nhóm phê duyệt hoặc không đủ quyền để nhận tác vụ này.";
            }
        } else if (task.getAssignmentState() == AssignmentState.ASSIGNED) {
            if (isAssignee) {
                if (!hasApproverRole) {
                    actionLockReason = "Tài khoản hiện không còn vai trò phê duyệt (ROLE_APPROVER) hợp lệ.";
                } else {
                    allowedActions.add("APPROVE");
                    allowedActions.add("REJECT");
                    if (Boolean.TRUE.equals(task.getWorkflowStep().getAllowRequestChanges())) {
                        allowedActions.add("REQUEST_CHANGES");
                    }
                }
            } else {
                actionLockReason = "Tác vụ đã được nhận xử lý bởi "
                        + (task.getAssignee() != null ? task.getAssignee().getFullName() : "người khác")
                        + ".";
            }
        }
        allowedActions.add("VIEW");

        Object parsedFormData = parseJson(task.getRevision().getFormData());
        Object parsedFormSchema = parseJson(task.getWorkflowVersion().getFormSchema());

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
                .formSchema(parsedFormSchema)
                .allowRequestChanges(task.getWorkflowStep().getAllowRequestChanges())
                .allowedActions(allowedActions)
                .actionLockReason(actionLockReason)
                .build();
    }

    @Transactional
    public TaskDetailDto claimTask(Long taskId, ClaimTaskRequest req, Long callerId, String idempotencyKey) {
        UUID clientKey = null;
        String payloadHash = null;
        if (idempotencyKey != null && !idempotencyKey.isBlank()) {
            try {
                clientKey = UUID.fromString(idempotencyKey.trim());
            } catch (IllegalArgumentException ex) {
                throw new BusinessRuleException("INVALID_IDEMPOTENCY_KEY", "Idempotency-Key phải là UUID hợp lệ");
            }
            payloadHash = sha256(taskId + ":" + req.getTaskVersion() + ":" + req.getRequestVersion() + ":" + req.getRevisionId());
            Optional<CommandReceiptJpaEntity> existingReceipt = commandReceiptRepository
                    .findByActorIdAndCommandTypeAndClientKey(callerId, "CLAIM_TASK", clientKey);
            if (existingReceipt.isPresent()) {
                CommandReceiptJpaEntity receipt = existingReceipt.get();
                if (!Objects.equals(receipt.getPayloadHash(), payloadHash)) {
                    throw new ConcurrencyConflictException("IDEMPOTENCY_CONFLICT", "Idempotency-Key đã được dùng cho dữ liệu khác");
                }
                return getTaskDetail(taskId, callerId);
            }
        }

        TaskJpaEntity existingTask = taskRepository.findById(taskId)
                .orElseThrow(() -> new EntityNotFoundException("Tác vụ", taskId));

        // SRS 2.0 lock order: requests -> tasks
        RequestJpaEntity request = requestRepository.findByIdForUpdate(existingTask.getRequest().getId())
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", existingTask.getRequest().getId()));
        TaskJpaEntity task = taskRepository.findByIdForUpdate(taskId)
                .orElseThrow(() -> new EntityNotFoundException("Tác vụ", taskId));

        UserJpaEntity caller = userRepository.findById(callerId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", callerId));
        if (!Boolean.TRUE.equals(caller.getIsActive())) {
            throw new ForbiddenActionException("USER_INACTIVE", "Tài khoản của bạn đã bị vô hiệu hóa");
        }
        if (Objects.equals(request.getRequester().getId(), callerId)) {
            throw new ForbiddenActionException("SELF_APPROVAL_FORBIDDEN", "Người tạo hồ sơ không được phép nhận nhiệm vụ phê duyệt");
        }
        if (!hasRole(caller, RoleCode.ROLE_APPROVER)) {
            throw new ForbiddenActionException("APPROVER_ROLE_REQUIRED", "Bạn không có vai trò phê duyệt (ROLE_APPROVER)");
        }

        if (task.getStatus() != TaskStatus.PENDING) {
            throw new ConcurrencyConflictException("TASK_NOT_PENDING", "Tác vụ đã kết thúc hoặc không còn hiệu lực");
        }
        if (task.getAssignmentState() == AssignmentState.ASSIGNED) {
            throw new ConcurrencyConflictException("TASK_ALREADY_CLAIMED", "Tác vụ đã được nhận bởi người khác");
        }
        if (task.getAssignmentState() != AssignmentState.GROUP_OPEN) {
            throw new ConcurrencyConflictException("TASK_NOT_CLAIMABLE", "Tác vụ hiện không ở trạng thái chờ nhận việc (GROUP_OPEN)");
        }

        if (task.getCandidateGroup() == null
                || !Boolean.TRUE.equals(task.getCandidateGroup().getIsActive())
                || !groupMemberRepository.existsByGroupIdAndUserIdAndGroupIsActiveTrue(task.getCandidateGroup().getId(), callerId)) {
            throw new ForbiddenActionException("NOT_GROUP_MEMBER", "Bạn không phải thành viên đang hoạt động của nhóm phê duyệt");
        }

        boolean hasOpenRoutingError = incidentRepository.findByRequestIdAndStatus(request.getId(), "OPEN")
                .filter(inc -> "ROUTING_ERROR".equals(inc.getIncidentType()))
                .isPresent();
        if (hasOpenRoutingError) {
            throw new ConcurrencyConflictException("ROUTING_ERROR_OPEN", "Hồ sơ đang có sự cố định tuyến chưa được khắc phục");
        }

        if (!Objects.equals(String.valueOf(task.getRevision().getId()), req.getRevisionId())) {
            throw new ConcurrencyConflictException("REVISION_MISMATCH", "Phiên bản nội dung hồ sơ đã thay đổi, vui lòng tải lại");
        }
        if (!Objects.equals(task.getLockVersion(), req.getTaskVersion())) {
            throw new ConcurrencyConflictException("TASK_VERSION_CONFLICT", "Tác vụ đã được cập nhật bởi người khác, vui lòng tải lại");
        }
        if (!Objects.equals(request.getLockVersion(), req.getRequestVersion())) {
            throw new ConcurrencyConflictException("REQUEST_VERSION_CONFLICT", "Hồ sơ đã thay đổi trạng thái, vui lòng tải lại");
        }

        // Preserve dueAt untouched!
        task.setAssignee(caller);
        task.setAssignmentState(AssignmentState.ASSIGNED);
        task.setClaimedAt(Instant.now());
        task = taskRepository.saveAndFlush(task);

        UUID eventKey = UUID.randomUUID();
        RequestEventJpaEntity event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(request);
        event.setRevision(task.getRevision());
        event.setTask(task);
        event.setActor(caller);
        event.setEventType("CLAIMED");
        event.setNewAssignee(caller);
        eventRepository.save(event);

        AuditLogJpaEntity audit = new AuditLogJpaEntity();
        audit.setEventKey(eventKey);
        audit.setActor(caller);
        audit.setRequest(request);
        audit.setRevisionId(task.getRevision().getId());
        audit.setAction("TASK_CLAIMED");
        audit.setEntityType("TASK");
        audit.setEntityId(String.valueOf(task.getId()));
        auditLogRepository.save(audit);

        if (clientKey != null) {
            CommandReceiptJpaEntity receipt = new CommandReceiptJpaEntity();
            receipt.setActor(caller);
            receipt.setCommandType("CLAIM_TASK");
            receipt.setClientKey(clientKey);
            receipt.setPayloadHash(payloadHash);
            receipt.setRequest(request);
            receipt.setTask(task);
            receipt.setResponseCode(200);
            receipt.setCompletedAt(Instant.now());
            commandReceiptRepository.save(receipt);
        }

        return getTaskDetail(taskId, callerId);
    }

    @Transactional
    public void decideTask(Long taskId, DecisionTaskRequest req, Long callerId) {
        TaskJpaEntity task = taskRepository.findById(taskId)
                .orElseThrow(() -> new EntityNotFoundException("Tác vụ", taskId));

        if (task.getStatus() != TaskStatus.PENDING) {
            throw new ConcurrencyConflictException("TASK_STALE", "Tác vụ đã kết thúc hoặc thay đổi");
        }

        if (task.getAssignmentState() != AssignmentState.ASSIGNED ||
                task.getAssignee() == null || !Objects.equals(task.getAssignee().getId(), callerId)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Bạn không phải người được giao xử lý tác vụ này");
        }

        RequestJpaEntity request = task.getRequest();
        UserJpaEntity caller = task.getAssignee();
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
                RoutingResult routing = workflowEngine.evaluateNext(task.getWorkflowStep(), request, task.getRevision());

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

                    // Create next step task
                    TaskJpaEntity nextTask = new TaskJpaEntity();
                    nextTask.setRequest(request);
                    nextTask.setWorkflowVersion(request.getWorkflowVersion());
                    nextTask.setWorkflowStep(nextStep);
                    nextTask.setRevision(task.getRevision());
                    nextTask.setStatus(TaskStatus.PENDING);
                    nextTask.setAssignmentState(routing.getAssignmentState() != null ? routing.getAssignmentState() : AssignmentState.NEEDS_ASSIGNMENT);
                    nextTask.setAssignee(routing.getAssignee());
                    nextTask.setCandidateGroup(routing.getCandidateGroup());
                    if (nextStep.getSlaHours() != null) {
                        nextTask.setDueAt(now.plus(nextStep.getSlaHours(), ChronoUnit.HOURS));
                    }
                    taskRepository.save(nextTask);

                    if (routing.getAssignee() != null) {
                        sendNotification(routing.getAssignee(), "TASK_ASSIGNED", request, nextTask,
                                "Nhiệm vụ mới cần phê duyệt", "Bạn nhận được nhiệm vụ mới cho hồ sơ: " + request.getTitle());
                    }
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

    @Transactional(readOnly = true)
    public EligibleAssigneesResponseDto getEligibleAssignees(Long taskId, Long adminUserId) {
        UserJpaEntity admin = userRepository.findById(adminUserId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", adminUserId));
        if (!Boolean.TRUE.equals(admin.getIsActive())) {
            throw new ForbiddenActionException("USER_INACTIVE", "Tài khoản đã bị vô hiệu hóa");
        }
        if (!hasRole(admin, RoleCode.ROLE_ADMIN)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Chỉ Quản trị viên mới có quyền xem danh sách ứng viên điều phối");
        }

        TaskJpaEntity task = taskRepository.findById(taskId)
                .orElseThrow(() -> new EntityNotFoundException("Tác vụ", taskId));
        RequestJpaEntity request = task.getRequest();
        WorkflowStepJpaEntity step = task.getWorkflowStep();
        AssigneeType assigneeType = step.getAssigneeType();
        Long requesterId = request.getRequester() != null ? request.getRequester().getId() : null;

        EligibleAssigneesResponseDto dto = new EligibleAssigneesResponseDto();
        dto.setTaskId(String.valueOf(task.getId()));
        dto.setAssigneeType(assigneeType);
        dto.setCurrentAssigneeId(task.getAssignee() != null ? String.valueOf(task.getAssignee().getId()) : null);
        dto.setCurrentAssigneeName(task.getAssignee() != null ? task.getAssignee().getFullName() : null);

        if (assigneeType == AssigneeType.GROUP) {
            dto.setDec02Status("ENFORCED");
            ApprovalGroupJpaEntity group = task.getCandidateGroup() != null ? task.getCandidateGroup() : step.getAssigneeGroup();
            if (group != null) {
                dto.setCandidateGroupName(group.getName());
            }
            if (group == null || !Boolean.TRUE.equals(group.getIsActive())) {
                dto.setDec02Note("Nhóm phê duyệt nguồn đã bị vô hiệu hóa hoặc không tồn tại.");
                dto.setCandidates(List.of());
            } else {
                List<UserJpaEntity> users = groupMemberRepository.findEligibleApproversInGroup(group.getId(), requesterId);
                dto.setCandidates(users.stream()
                        .map(u -> new EligibleAssigneesResponseDto.CandidateDto(
                                String.valueOf(u.getId()), u.getUsername(), u.getFullName(), u.getEmail()))
                        .toList());
                if (users.isEmpty()) {
                    dto.setDec02Note("Không có thành viên đang hoạt động có vai trò ROLE_APPROVER (khác người tạo hồ sơ) trong nhóm.");
                }
            }
        } else {
            // DEC02 is OPEN for USER / REQUESTER_MANAGER / DEPARTMENT_MANAGER
            dto.setDec02Status("OPEN");
            dto.setDec02Note("Quy tắc DEC02 cho bước " + assigneeType.name()
                    + " đang ở trạng thái OPEN: chưa cho phép Admin chỉ định người thay thế tùy ý ngoài người được cấu hình hợp lệ.");
            UserJpaEntity designated = switch (assigneeType) {
                case USER -> step.getAssigneeUser();
                case REQUESTER_MANAGER -> request.getSourceManager() != null
                        ? request.getSourceManager()
                        : (request.getRequester() != null ? request.getRequester().getManager() : null);
                case DEPARTMENT_MANAGER -> request.getSourceDepartmentManager() != null
                        ? request.getSourceDepartmentManager()
                        : (request.getSourceDepartment() != null ? request.getSourceDepartment().getManager() : null);
                default -> null;
            };
            if (designated != null
                    && Boolean.TRUE.equals(designated.getIsActive())
                    && hasRole(designated, RoleCode.ROLE_APPROVER)
                    && !Objects.equals(designated.getId(), requesterId)) {
                dto.setCandidates(List.of(new EligibleAssigneesResponseDto.CandidateDto(
                        String.valueOf(designated.getId()),
                        designated.getUsername(),
                        designated.getFullName(),
                        designated.getEmail())));
            } else {
                dto.setCandidates(List.of());
            }
        }

        return dto;
    }

    @Transactional
    public void reassignTask(Long taskId, ReassignTaskRequest req, Long adminUserId) {
        reassignTask(taskId, req, adminUserId, null);
    }

    @Transactional
    public void reassignTask(Long taskId, ReassignTaskRequest req, Long adminUserId, String idempotencyKey) {
        UUID clientKey = null;
        String payloadHash = null;
        if (idempotencyKey != null && !idempotencyKey.isBlank()) {
            try {
                clientKey = UUID.fromString(idempotencyKey.trim());
            } catch (IllegalArgumentException ex) {
                throw new BusinessRuleException("INVALID_IDEMPOTENCY_KEY", "Idempotency-Key phải là UUID hợp lệ");
            }
            payloadHash = sha256(taskId + ":" + req.getNewAssigneeId() + ":" + req.getTaskVersion() + ":" + req.getRequestVersion() + ":" + req.getReason());
            Optional<CommandReceiptJpaEntity> existingReceipt = commandReceiptRepository
                    .findByActorIdAndCommandTypeAndClientKey(adminUserId, "REASSIGN_TASK", clientKey);
            if (existingReceipt.isPresent()) {
                CommandReceiptJpaEntity receipt = existingReceipt.get();
                if (!Objects.equals(receipt.getPayloadHash(), payloadHash)) {
                    throw new ConcurrencyConflictException("IDEMPOTENCY_CONFLICT", "Idempotency-Key đã được dùng cho dữ liệu khác");
                }
                return;
            }
        }

        TaskJpaEntity existingTask = taskRepository.findById(taskId)
                .orElseThrow(() -> new EntityNotFoundException("Tác vụ", taskId));

        // SRS 2.0 lock order: requests -> tasks
        RequestJpaEntity request = requestRepository.findByIdForUpdate(existingTask.getRequest().getId())
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", existingTask.getRequest().getId()));
        TaskJpaEntity task = taskRepository.findByIdForUpdate(taskId)
                .orElseThrow(() -> new EntityNotFoundException("Tác vụ", taskId));

        UserJpaEntity admin = userRepository.findById(adminUserId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", adminUserId));
        if (!Boolean.TRUE.equals(admin.getIsActive())) {
            throw new ForbiddenActionException("USER_INACTIVE", "Tài khoản quản trị đã bị vô hiệu hóa");
        }
        if (!hasRole(admin, RoleCode.ROLE_ADMIN)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Chỉ Quản trị viên mới có quyền phân công lại tác vụ");
        }

        if (request.getStatus() != RequestStatus.PENDING) {
            throw new ConcurrencyConflictException("REQUEST_NOT_PENDING", "Hồ sơ không còn ở trạng thái chờ duyệt");
        }
        if (task.getStatus() != TaskStatus.PENDING) {
            throw new ConcurrencyConflictException("TASK_NOT_PENDING", "Tác vụ đã kết thúc hoặc đã bị hủy");
        }

        boolean hasOpenRoutingError = incidentRepository.findAllByRequestIdAndStatus(request.getId(), "OPEN")
                .stream()
                .anyMatch(inc -> "ROUTING_ERROR".equals(inc.getIncidentType()));
        if (hasOpenRoutingError) {
            throw new ConcurrencyConflictException("ROUTING_ERROR_OPEN", "Hồ sơ đang có sự cố định tuyến (ROUTING_ERROR) cần khôi phục trước");
        }

        if (req.getTaskVersion() != null && !Objects.equals(task.getLockVersion(), req.getTaskVersion())) {
            throw new ConcurrencyConflictException("TASK_VERSION_CONFLICT", "Tác vụ đã được cập nhật bởi người khác, vui lòng tải lại");
        }
        if (req.getRequestVersion() != null && !Objects.equals(request.getLockVersion(), req.getRequestVersion())) {
            throw new ConcurrencyConflictException("REQUEST_VERSION_CONFLICT", "Hồ sơ đã thay đổi trạng thái, vui lòng tải lại");
        }

        Long newAssigneeLongId;
        try {
            newAssigneeLongId = Long.valueOf(req.getNewAssigneeId());
        } catch (NumberFormatException ex) {
            throw new BusinessRuleException("INVALID_ASSIGNEE_ID", "Mã người duyệt không hợp lệ");
        }

        UserJpaEntity newAssignee = userRepository.findById(newAssigneeLongId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", req.getNewAssigneeId()));

        if (!Boolean.TRUE.equals(newAssignee.getIsActive())) {
            throw new BusinessRuleException("ASSIGNEE_NOT_ELIGIBLE", "Người được chọn đã bị vô hiệu hóa (is_active = false)");
        }
        if (!hasRole(newAssignee, RoleCode.ROLE_APPROVER)) {
            throw new BusinessRuleException("ASSIGNEE_NOT_ELIGIBLE", "Người được chọn không có vai trò ROLE_APPROVER");
        }
        if (request.getRequester() != null && Objects.equals(request.getRequester().getId(), newAssignee.getId())) {
            throw new BusinessRuleException("SELF_APPROVAL_FORBIDDEN", "Không được phân công cho chính người tạo hồ sơ");
        }

        // Enforce DEC02 eligibility
        WorkflowStepJpaEntity step = task.getWorkflowStep();
        AssigneeType assigneeType = step.getAssigneeType();
        if (assigneeType == AssigneeType.GROUP) {
            ApprovalGroupJpaEntity group = task.getCandidateGroup() != null ? task.getCandidateGroup() : step.getAssigneeGroup();
            if (group == null || !Boolean.TRUE.equals(group.getIsActive())
                    || !groupMemberRepository.existsByGroupIdAndUserIdAndGroupIsActiveTrue(group.getId(), newAssignee.getId())) {
                throw new BusinessRuleException("ASSIGNEE_NOT_ELIGIBLE", "Người được chọn không thuộc nhóm phê duyệt hợp lệ của bước này (DEC02)");
            }
        } else {
            UserJpaEntity designated = switch (assigneeType) {
                case USER -> step.getAssigneeUser();
                case REQUESTER_MANAGER -> request.getSourceManager() != null
                        ? request.getSourceManager()
                        : (request.getRequester() != null ? request.getRequester().getManager() : null);
                case DEPARTMENT_MANAGER -> request.getSourceDepartmentManager() != null
                        ? request.getSourceDepartmentManager()
                        : (request.getSourceDepartment() != null ? request.getSourceDepartment().getManager() : null);
                default -> null;
            };
            if (designated == null || !Objects.equals(designated.getId(), newAssignee.getId())) {
                throw new BusinessRuleException("ASSIGNEE_NOT_ELIGIBLE",
                        "Quy tắc DEC02 cho bước " + assigneeType.name() + " đang ở trạng thái OPEN; không thể phân công người thay thế tùy ý");
            }
        }

        // Preserve dueAt untouched!
        UserJpaEntity oldAssignee = task.getAssignee();
        task.setAssignee(newAssignee);
        task.setAssignmentState(AssignmentState.ASSIGNED);
        task = taskRepository.saveAndFlush(task);

        // Close only OPEN ASSIGNMENT_REQUIRED incidents for this request/task (never touch ROUTING_ERROR)
        Instant now = Instant.now();
        List<WorkflowIncidentJpaEntity> openIncidents = incidentRepository.findAllByRequestIdAndStatus(request.getId(), "OPEN");
        for (WorkflowIncidentJpaEntity inc : openIncidents) {
            if ("ASSIGNMENT_REQUIRED".equals(inc.getIncidentType())) {
                inc.setStatus("RESOLVED");
                inc.setResolvedBy(admin);
                inc.setResolutionReason(req.getReason());
                inc.setClosedAt(now);
                incidentRepository.save(inc);
            }
        }

        // Record event
        UUID eventKey = UUID.randomUUID();
        RequestEventJpaEntity event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(request);
        event.setRevision(task.getRevision());
        event.setTask(task);
        event.setActor(admin);
        event.setEventType("REASSIGNED");
        event.setReason(req.getReason());
        event.setOldAssignee(oldAssignee);
        event.setNewAssignee(newAssignee);
        eventRepository.save(event);

        AuditLogJpaEntity audit = new AuditLogJpaEntity();
        audit.setEventKey(eventKey);
        audit.setActor(admin);
        audit.setRequest(request);
        audit.setRevisionId(task.getRevision().getId());
        audit.setAction("TASK_REASSIGNED");
        audit.setEntityType("TASK");
        audit.setEntityId(String.valueOf(task.getId()));
        auditLogRepository.save(audit);

        if (clientKey != null) {
            CommandReceiptJpaEntity receipt = new CommandReceiptJpaEntity();
            receipt.setActor(admin);
            receipt.setCommandType("REASSIGN_TASK");
            receipt.setClientKey(clientKey);
            receipt.setPayloadHash(payloadHash);
            receipt.setRequest(request);
            receipt.setTask(task);
            receipt.setResponseCode(200);
            receipt.setCompletedAt(now);
            commandReceiptRepository.save(receipt);
        }

        sendNotification(newAssignee, "TASK_REASSIGNED", request, task,
                "Bạn được phân công nhiệm vụ mới", "Admin đã phân công lại nhiệm vụ cho hồ sơ: " + request.getTitle());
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

    private boolean hasRole(UserJpaEntity user, RoleCode roleCode) {
        return user.getRoles().stream().anyMatch(r -> roleCode.name().equals(r.getCode()));
    }

    private String sha256(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                String h = Integer.toHexString(0xff & b);
                if (h.length() == 1) hex.append('0');
                hex.append(h);
            }
            return hex.toString();
        } catch (Exception e) {
            throw new IllegalStateException("Cannot compute SHA-256", e);
        }
    }

}
