package com.flowops.requests.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.workflowconfig.application.WorkflowValidator;
import com.flowops.workflowconfig.application.WorkflowValidationException;
import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.domain.TaskAction;
import com.flowops.approvals.infrastructure.persistence.SpringDataRevisionApprovalRepository;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.audit.infrastructure.persistence.AuditLogJpaEntity;
import com.flowops.audit.infrastructure.persistence.RequestEventJpaEntity;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.audit.infrastructure.persistence.SpringDataRequestEventRepository;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.notifications.infrastructure.persistence.NotificationJpaEntity;
import com.flowops.notifications.infrastructure.persistence.SpringDataNotificationRepository;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.requests.api.dto.*;
import com.flowops.identity.domain.RoleCode;
import com.flowops.requests.domain.RequestListMode;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.infrastructure.persistence.*;
import com.flowops.shared.application.ClockPort;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.Violation;
import com.flowops.workflowconfig.domain.VersionStatus;
import com.flowops.workflowconfig.domain.WorkflowKind;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowVersionRepository;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowVersionJpaEntity;
import com.flowops.workflowruntime.application.WorkflowEngine;
import com.flowops.workflowruntime.application.ExecutionRuntime;
import com.flowops.workflowruntime.application.WorkflowTaskWriter;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowDefinitionRepository;
import com.flowops.operations.application.CommandReceipts;
import com.flowops.organization.application.ContextualAuthorizationPolicy;
import com.flowops.shared.domain.ConcurrencyConflictException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.sql.SQLException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
public class RequestService {
    public RequestService(SpringDataRequestRepository requestRepository, SpringDataRequestRevisionRepository revisionRepository, SpringDataRequestEditRepository editRepository, SpringDataWorkflowVersionRepository versionRepository, SpringDataTaskRepository taskRepository, SpringDataUserRepository userRepository, SpringDataIncidentRepository incidentRepository, SpringDataRequestEventRepository eventRepository, SpringDataAuditLogRepository auditLogRepository, WorkflowEngine workflowEngine, WorkflowTaskWriter taskWriter, ObjectMapper objectMapper, WorkflowValidator workflowValidator,
                          CommandReceipts receipts,
                          SpringDataWorkflowDefinitionRepository definitions, ContextualAuthorizationPolicy authorization,
                          ClockPort clock, ExecutionRuntime execution,
                          com.flowops.workflowconfig.application.WorkflowPermissions permissions,
                          AmendmentPolicy amendmentPolicy, SpringDataRevisionApprovalRepository revisionApprovals,
                          RequestAttachments attachments, SpringDataNotificationRepository notifications) {
        this.requestRepository = requestRepository;
        this.revisionRepository = revisionRepository;
        this.editRepository = editRepository;
        this.versionRepository = versionRepository;
        this.taskRepository = taskRepository;
        this.userRepository = userRepository;
        this.incidentRepository = incidentRepository;
        this.eventRepository = eventRepository;
        this.auditLogRepository = auditLogRepository;
        this.workflowEngine = workflowEngine;
        this.taskWriter = taskWriter;
        this.receipts = receipts;
        this.definitions = definitions;
        this.authorization = authorization;
        this.objectMapper = objectMapper;
        this.workflowValidator = workflowValidator;
        this.clock = clock;
        this.execution = execution;
        this.permissions = permissions;
        this.amendmentPolicy = amendmentPolicy;
        this.revisionApprovals = revisionApprovals;
        this.attachments = attachments;
        this.notifications = notifications;
    }


    private final SpringDataRequestRepository requestRepository;
    private final SpringDataRequestRevisionRepository revisionRepository;
    private final SpringDataRequestEditRepository editRepository;
    private final SpringDataWorkflowVersionRepository versionRepository;
    private final SpringDataTaskRepository taskRepository;
    private final SpringDataUserRepository userRepository;
    private final SpringDataIncidentRepository incidentRepository;
    private final SpringDataRequestEventRepository eventRepository;
    private final SpringDataAuditLogRepository auditLogRepository;
    private final WorkflowEngine workflowEngine;
    private final WorkflowTaskWriter taskWriter;
    private final CommandReceipts receipts;
    private final SpringDataWorkflowDefinitionRepository definitions;
    private final ContextualAuthorizationPolicy authorization;
    private final ObjectMapper objectMapper;
    private final WorkflowValidator workflowValidator;
    private final ClockPort clock;
    private final ExecutionRuntime execution;
    private final com.flowops.workflowconfig.application.WorkflowPermissions permissions;
    private final AmendmentPolicy amendmentPolicy;
    private final SpringDataRevisionApprovalRepository revisionApprovals;
    private final RequestAttachments attachments;
    private final SpringDataNotificationRepository notifications;

    @Transactional
    public RequestDetailDto createDraft(CreateDraftRequest req, Long requesterId) {
        return createDraft(req, requesterId, null);
    }

    @Transactional
    public RequestDetailDto createDraft(CreateDraftRequest req, Long requesterId, UUID key) {
        var actor = authorization.lockForCommand(requesterId);
        authorization.requireDraftCreate(actor);
        var requester = userRepository.getReferenceById(requesterId);
        Long versionId = Long.valueOf(req.getWorkflowVersionId());
        var receipt = key == null ? null : receipts.begin(requesterId, "CREATE_DRAFT", key, versionId, req.getTitle());
        if (receipt != null && receipt.replay()) {
            // Hold the request lock until the replay commits. DELETE uses the same lock.
            lockOwnedRequest(receipt.row().getRequest().getId(), actor);
            return receipts.response(receipt, RequestDetailDto.class);
        }

        Long definitionId = versionRepository.findDefinitionId(versionId)
                .orElseThrow(() -> new EntityNotFoundException("Phiên bản quy trình", versionId));
        // Read the status after coordinating with publish/archive on the same workflow.
        var definition = definitions.lockForRequestUse(definitionId)
                .orElseThrow(() -> new EntityNotFoundException("Quy trình", definitionId));
        WorkflowVersionJpaEntity version = versionRepository.findById(versionId)
                .orElseThrow(() -> new EntityNotFoundException("Phiên bản quy trình", versionId));

        if (version.getStatus() != VersionStatus.PUBLISHED || !Boolean.TRUE.equals(definition.getIsActive())) {
            throw new BusinessRuleException("WORKFLOW_VERSION_CLOSED", "Chỉ có thể tạo hồ sơ từ phiên bản quy trình đã PUBLISHED");
        }
        if (definition.getKind() != WorkflowKind.REQUEST) {
            throw new BusinessRuleException("REQUEST_TEMPLATE_REQUIRED", "Chọn mẫu đề xuất để tạo hồ sơ nháp");
        }

        RequestJpaEntity request = new RequestJpaEntity();
        request.setWorkflowVersion(version);
        request.setRequester(requester);
        request.setTitle(req.getTitle());
        request.setStatus(RequestStatus.DRAFT);
        request = requestRepository.save(request);

        RequestEditJpaEntity edit = new RequestEditJpaEntity();
        edit.setRequest(request);
        edit.setFormData("{}");
        edit.setUpdatedBy(requester);
        edit = editRepository.save(edit);

        var result = toDetailDto(request, edit, actor);
        if (receipt != null) receipts.complete(receipt, request, null, 201, result);
        return result;
    }

    @Transactional
    public RequestDetailDto updateDraft(Long requestId, UpdateDraftDto dto, Long requesterId) {
        return saveWorkingCopy(requestId, dto, requesterId, RequestStatus.DRAFT);
    }

    @Transactional
    public RequestDetailDto updateReturned(Long requestId, UpdateDraftDto dto, Long requesterId) {
        return saveWorkingCopy(requestId, dto, requesterId, RequestStatus.RETURNED);
    }

    private RequestDetailDto saveWorkingCopy(Long requestId, UpdateDraftDto dto, Long requesterId, RequestStatus expectedState) {
        var actor = authorization.lockForCommand(requesterId);
        var request = lockOwnedRequest(requestId, actor);
        if (request.getStatus() != expectedState || !Objects.equals(dto.getRequestVersion(), request.getLockVersion())) {
            throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ đã thay đổi hoặc sai trạng thái");
        }
        var edit = editRepository.findById(requestId)
                .orElseThrow(() -> new ConcurrencyConflictException("EDIT_STALE", "Không còn bản soạn thảo"));
        if (!Objects.equals(dto.getEditVersion(), edit.getLockVersion())) {
            throw new ConcurrencyConflictException("EDIT_STALE", "Dữ liệu soạn thảo đã thay đổi");
        }
        if (expectedState == RequestStatus.RETURNED) {
            requireCurrentEditBase(request, edit);
            if (dto.getTitle() != null) {
                throw new WorkflowValidationException(List.of(new Violation("title", "Chỉ sửa tiêu đề khi hồ sơ còn là nháp")));
            }
        }
        JsonNode formData = dto.getFormData();
        validateFormData(request.getWorkflowVersion(), formData, false);
        attachments.validateReferences(requestId, readFormJson(request.getWorkflowVersion().getFormSchema()), formData, false);
        Instant now = clock.now().truncatedTo(ChronoUnit.MICROS);
        if (expectedState == RequestStatus.DRAFT) {
            if (dto.getTitle() != null && !dto.getTitle().isBlank()) request.setTitle(dto.getTitle());
            // DELETE uses the root version, so a form-only edit must also dirty the root.
            request.setUpdatedAt(now.equals(request.getUpdatedAt()) ? now.plus(1, ChronoUnit.MICROS) : now);
        }
        edit.setFormData(formData.toString());
        edit.setUpdatedAt(now.equals(edit.getUpdatedAt()) ? now.plus(1, ChronoUnit.MICROS) : now);
        editRepository.flush();
        return toDetailDto(request, edit, actor);
    }

    @Transactional
    public void deleteDraft(Long requestId, DeleteDraftDto dto, Long requesterId) {
        var actor = authorization.lockForCommand(requesterId);
        var request = lockOwnedRequest(requestId, actor);
        if (request.getStatus() != RequestStatus.DRAFT || request.getFirstSubmittedAt() != null
                || !Objects.equals(dto.requestVersion(), request.getLockVersion())) {
            throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ đã thay đổi hoặc đã được gửi");
        }
        editRepository.findById(requestId).ifPresent(editRepository::delete);
        receipts.tombstoneDraftReceipts(requestId);
        try {
            if (requestRepository.deleteUnsubmittedDraft(requestId, dto.requestVersion()) != 1) {
                throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ đã thay đổi");
            }
        } catch (DataIntegrityViolationException ex) {
            if (ex.getMostSpecificCause() instanceof SQLException sql && "23503".equals(sql.getSQLState())) {
                throw new ConcurrencyConflictException("DRAFT_HAS_DEPENDENCIES", "Nháp đang được dữ liệu khác tham chiếu");
            }
            throw ex;
        }
        var audit = new AuditLogJpaEntity();
        audit.setEventKey(UUID.randomUUID());
        audit.setActor(userRepository.getReferenceById(requesterId));
        audit.setAction("REQUEST_DRAFT_DELETED");
        audit.setEntityType("REQUEST");
        audit.setEntityId(requestId.toString());
        auditLogRepository.save(audit);
    }
    @Transactional
    public RequestDetailDto submitRequest(Long requestId, SubmitRequestDto dto, Long requesterId, UUID commandKey) {
        var actor = authorization.lockForCommand(requesterId);
        var receipt = receipts.beginSubmit(requesterId, commandKey, requestId, dto.getRequestVersion(), dto.getEditVersion());
        Long definitionId = requestRepository.findDefinitionId(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", requestId));
        var definition = definitions.lockForRequestUse(definitionId)
                .orElseThrow(() -> new EntityNotFoundException("Quy trình", definitionId));
        var request = requestRepository.lockById(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", requestId));
        var requester = request.getRequester();
        authorization.requireEmployeeOwner(actor, requestId, requester.getId());
        if (receipt.replay()) return receipts.response(receipt, RequestDetailDto.class);

        if (request.getStatus() != RequestStatus.DRAFT
                || !Objects.equals(dto.getRequestVersion(), request.getLockVersion())) {
            throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ đã thay đổi hoặc đã được gửi");
        }

        RequestEditJpaEntity edit = editRepository.findById(requestId)
                .orElseThrow(() -> new BusinessRuleException("MISSING_WORKING_COPY", "Không tìm thấy dữ liệu soạn thảo"));
        if (!Objects.equals(dto.getEditVersion(), edit.getLockVersion())) {
            throw new ConcurrencyConflictException("EDIT_STALE", "Dữ liệu soạn thảo đã thay đổi");
        }

        var version = request.getWorkflowVersion();
        if (version.getStatus() != VersionStatus.PUBLISHED || !Boolean.TRUE.equals(definition.getIsActive())) {
            throw new ConcurrencyConflictException("WORKFLOW_VERSION_CLOSED", "Phiên bản quy trình không còn nhận hồ sơ");
        }
        var submittedForm = readFormJson(edit.getFormData());
        validateFormData(version, submittedForm, true);
        attachments.validateReferences(requestId, readFormJson(version.getFormSchema()), submittedForm, true);
        var startStep = version.getStartStep();
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        request.setSourceDepartment(requester.getDepartment());
        request.setSourceManager(requester.getManager());
        request.setSourceDepartmentManager(requester.getDepartment() == null ? null : requester.getDepartment().getManager());
        var source = objectMapper.createObjectNode();
        source.put("departmentId", request.getSourceDepartment() == null ? null : request.getSourceDepartment().getId().toString());
        source.put("managerId", request.getSourceManager() == null ? null : request.getSourceManager().getId().toString());
        source.put("departmentManagerId", request.getSourceDepartmentManager() == null ? null : request.getSourceDepartmentManager().getId().toString());
        request.setSourceContext(source.toString());
        request.setRequestCode(String.format(Locale.ROOT, "REQ-%d-%06d",
                now.atZone(java.time.ZoneOffset.UTC).getYear(), requestId));
        request.setStatus(RequestStatus.PENDING);
        request.setCurrentStep(startStep);
        request.setFirstSubmittedAt(now);
        request.setLastSubmittedAt(now);

        var rev1 = new RequestRevisionJpaEntity();
        rev1.setRequest(request);
        rev1.setRevisionNo(1);
        rev1.setFormData(edit.getFormData());
        rev1.setChangedFields("[]");
        rev1.setRestartRequired(true);
        rev1.setResumeStep(startStep);
        rev1.setSubmittedBy(requester);
        rev1.setSubmittedAt(now);
        revisionRepository.save(rev1);
        request.setCurrentRevision(rev1);

        UUID eventKey = UUID.randomUUID();
        var task = startExecution(request, rev1, eventKey, now);

        RequestEventJpaEntity event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(request);
        event.setRevision(rev1);
        event.setTask(task);
        event.setActor(requester);
        event.setEventType("SUBMITTED");
        eventRepository.save(event);

        AuditLogJpaEntity audit = new AuditLogJpaEntity();
        audit.setEventKey(eventKey);
        audit.setActor(requester);
        audit.setRequest(request);
        audit.setRevisionId(rev1.getId());
        audit.setAction("REQUEST_SUBMITTED");
        audit.setEntityType("REQUEST");
        audit.setEntityId(String.valueOf(request.getId()));
        auditLogRepository.save(audit);

        editRepository.delete(edit);
        requestRepository.flush();
        var response = toDetailDto(request, null, actor);
        receipts.complete(receipt, request, task, 200, response);
        return response;
    }

    @Transactional
    public RequestDetailDto resubmitRequest(Long requestId, ResubmitRequestDto dto, Long requesterId, UUID key) {
        var actor = authorization.lockForCommand(requesterId);
        var receipt = receipts.begin(requesterId, "RESUBMIT", key, requestId, dto.getRequestVersion(),
                dto.getEditVersion(), dto.getBaseRevisionId());
        var request = lockOwnedRequest(requestId, actor);
        if (receipt.replay()) return receipts.response(receipt, RequestDetailDto.class);
        var base = request.getCurrentRevision();
        if (request.getStatus() != RequestStatus.RETURNED || !Objects.equals(dto.getRequestVersion(), request.getLockVersion())
                || base == null || !base.getId().toString().equals(dto.getBaseRevisionId())) {
            throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ bổ sung đã thay đổi");
        }
        var edit = editRepository.findById(requestId)
                .orElseThrow(() -> new ConcurrencyConflictException("EDIT_STALE", "Không còn bản soạn thảo"));
        if (!Objects.equals(dto.getEditVersion(), edit.getLockVersion())) {
            throw new ConcurrencyConflictException("EDIT_STALE", "Dữ liệu bổ sung đã thay đổi");
        }
        requireCurrentEditBase(request, edit);
        var before = readFormJson(base.getFormData());
        var after = readFormJson(edit.getFormData());
        WorkflowVersionJpaEntity version = request.getWorkflowVersion();
        var fields = amendmentPolicy.changedFields(version, before, after);
        var changed = objectMapper.createArrayNode();
        fields.forEach(changed::add);
        validateFormData(version, after, true);
        attachments.validateReferences(requestId, readFormJson(version.getFormSchema()), after, true);
        var returnTask = taskRepository.findFirstByRevisionIdAndActionTakenOrderByCompletedAtDescIdDesc(
                base.getId(), TaskAction.REQUEST_CHANGES).orElse(null);
        boolean v2 = version.getModelVersion() == 2;
        boolean linear = !v2 || execution.supportsAmendmentResume(request);
        boolean checkpoint = v2 && execution.hasAmendmentCheckpoint(base);
        String restartReason = null;
        if (amendmentPolicy.affectsApproval(version, fields)) restartReason = "APPROVAL_FIELDS_CHANGED";
        else if (!linear && !checkpoint) restartReason = "COMPLEX_EXECUTION";
        else if (returnTask == null) restartReason = "RETURN_STEP_UNAVAILABLE";
        var resumeStep = restartReason == null ? returnTask.getWorkflowStep() : version.getStartStep();
        Instant now = clock.now().truncatedTo(ChronoUnit.MICROS);
        if (restartReason != null) {
            stopExecution(request, now, restartReason);
            taskRepository.flush();
        }

        RequestRevisionJpaEntity newRev = new RequestRevisionJpaEntity();
        newRev.setRequest(request);
        newRev.setRevisionNo(base.getRevisionNo() + 1);
        newRev.setFormData(edit.getFormData());
        newRev.setChangedFields(changed.toString());
        newRev.setRestartRequired(restartReason != null);
        newRev.setRestartReason(restartReason);
        newRev.setResumeStep(resumeStep);
        newRev.setSubmittedBy(request.getRequester());
        newRev.setSubmittedAt(now);
        newRev = revisionRepository.save(newRev);

        request.setCurrentRevision(newRev);
        request.setStatus(RequestStatus.PENDING);
        request.setLastSubmittedAt(now);
        request.setCurrentStep(resumeStep);

        UUID eventKey = UUID.randomUUID();
        if (restartReason == null) {
            revisionApprovals.inherit(base.getId(), newRev.getId(), resumeStep.getId());
            if (v2 && linear) revisionApprovals.inheritLinearExecution(base.getId(), newRev.getId());
        }
        var task = restartReason != null || !v2 ? startExecution(request, newRev, eventKey, now)
                : linear ? execution.resumeAmendment(request, newRev, base, now)
                : execution.restoreAmendment(request, newRev, base, now);
        var event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(request);
        event.setRevision(newRev);
        event.setTask(task);
        event.setActor(request.getRequester());
        event.setEventType("RESUBMITTED");
        eventRepository.save(event);
        var audit = new AuditLogJpaEntity();
        audit.setEventKey(eventKey);
        audit.setRequest(request);
        audit.setRevisionId(newRev.getId());
        audit.setActor(request.getRequester());
        audit.setAction("REQUEST_RESUBMITTED");
        audit.setEntityType("REQUEST");
        audit.setEntityId(requestId.toString());
        auditLogRepository.save(audit);
        editRepository.delete(edit);
        requestRepository.flush();
        var response = toDetailDto(request, null, actor);
        receipts.complete(receipt, request, task, 200, response);
        return response;
    }

    @Transactional
    public RequestDetailDto cancelRequest(Long requestId, CancelRequestDto dto, Long requesterId, UUID key) {
        var actor = authorization.lockForCommand(requesterId);
        String reason = dto.getReason().strip();
        var receipt = receipts.begin(requesterId, "CANCEL", key, requestId, dto.getRequestVersion(), reason);
        var request = lockOwnedRequest(requestId, actor);
        if (receipt.replay()) return receipts.response(receipt, RequestDetailDto.class);

        if (!Objects.equals(dto.getRequestVersion(), request.getLockVersion())
                || (request.getStatus() != RequestStatus.DRAFT && request.getStatus() != RequestStatus.PENDING
                && request.getStatus() != RequestStatus.RETURNED)) {
            throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ đã thay đổi hoặc đã kết thúc");
        }

        Instant now = clock.now().truncatedTo(ChronoUnit.MICROS);
        var task = stopExecution(request, now, reason);
        request.setStatus(RequestStatus.CANCELLED);
        request.setCancelReason(reason);
        request.setCompletedAt(now);
        var revision = request.getCurrentRevision();
        UUID eventKey = UUID.randomUUID();
        var event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(request);
        event.setRevision(revision);
        event.setTask(task);
        event.setActor(request.getRequester());
        event.setEventType("CANCELLED");
        event.setReason(reason);
        eventRepository.save(event);

        var audit = new AuditLogJpaEntity();
        audit.setEventKey(eventKey);
        audit.setActor(request.getRequester());
        audit.setRequest(request);
        audit.setRevisionId(revision == null ? null : revision.getId());
        audit.setAction("REQUEST_CANCELLED");
        audit.setEntityType("REQUEST");
        audit.setEntityId(requestId.toString());
        audit.setDetails(objectMapper.createObjectNode().put("reason", reason).toString());
        auditLogRepository.save(audit);

        var notification = new NotificationJpaEntity();
        notification.setEventKey(eventKey);
        notification.setUser(request.getRequester());
        notification.setRequest(request);
        notification.setNotificationType("REQUEST_CANCELLED");
        notification.setTitle("Hồ sơ đã được hủy");
        notification.setCreatedAt(now);
        notifications.save(notification);

        requestRepository.flush();
        var response = toDetailDto(request, null, actor);
        receipts.complete(receipt, request, task, 200, response);
        return response;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResponse<RequestSummaryDto> getRequests(Long requesterId, RequestStatus status, String workflow,
            java.time.LocalDate from, java.time.LocalDate to, int page, int size, WorkflowKind kind, RequestListMode mode) {
        // Role reads, page content and count all use one PostgreSQL snapshot.
        var scope = authorization.requestListScope(requesterId);
        boolean visible = mode == RequestListMode.VISIBLE;
        var zone = java.time.ZoneId.of("Asia/Bangkok");
        Page<RequestJpaEntity> requestPage = requestRepository.findVisible(scope.actorId(), scope.ownerEmployee(),
                visible && scope.submittedAdmin(), visible && scope.currentApprover(), status, workflow, kind,
                from == null ? null : from.atStartOfDay(zone).toInstant(),
                to == null ? null : to.plusDays(1).atStartOfDay(zone).toInstant(),
                PageRequest.of(Math.max(0, page), Math.clamp(size, 1, 100)));

        List<RequestSummaryDto> dtos = requestPage.getContent().stream()
                .map(r -> RequestSummaryDto.builder()
                        .id(String.valueOf(r.getId()))
                        .requestCode(r.getRequestCode())
                        .workflowName(r.getWorkflowVersion().getWorkflowDefinition().getName())
                        .workflowCode(r.getWorkflowVersion().getWorkflowDefinition().getCode())
                        .workflowVersionNo(r.getWorkflowVersion().getVersionNo())
                        .title(r.getTitle())
                        .status(r.getStatus())
                        .requesterName(r.getRequester().getFullName())
                        .firstSubmittedAt(r.getFirstSubmittedAt())
                        .lastSubmittedAt(r.getLastSubmittedAt())
                        .completedAt(r.getCompletedAt())
                        .flags(Collections.emptyList())
                        .build())
                .toList();

        return PageResponse.of(dtos, requestPage.getNumber(), requestPage.getSize(), requestPage.getTotalElements());
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public RequestDetailDto getRequestDetail(Long requestId, Long requesterId) {
        var actor = authorization.currentActor(requesterId);
        var request = findRequest(requestId);
        var pending = currentTasks(request);
        requireReadable(request, actor, pending);
        var edit = hasOpenWorkingCopy(request) && authorization.canReadWorkingCopy(actor, request.getRequester().getId())
                ? editRepository.findById(requestId).orElse(null) : null;
        return toDetailDto(request, edit, actor, pending);
    }

    @Transactional(readOnly = true)
    public List<ExecutionRuntime.RunStep> getExecution(Long requestId, Long callerId) {
        return execution.runSteps(getReadableRequest(requestId, callerId));
    }

    @Transactional(readOnly = true)
    public List<ExecutionRuntime.StageAttempt> getStageAttempts(Long requestId, Long callerId) {
        return execution.stageAttempts(getReadableRequest(requestId, callerId));
    }

    @Transactional
    public RequestAttachments.Reference uploadAttachment(long id, String field, long actorId,
                                                         String filename, byte[] bytes) {
        var actor = authorization.lockForCommand(actorId);
        var request = lockOwnedRequest(id, actor);
        if (request.getStatus() != RequestStatus.DRAFT && request.getStatus() != RequestStatus.RETURNED)
            throw new ConcurrencyConflictException("REQUEST_STALE", "Chỉ có thể tải tệp lên bản nháp hoặc bản bổ sung");
        var schema = readFormJson(request.getWorkflowVersion().getFormSchema());
        for (var definition : schema.path("fields")) {
            if (field.equals(definition.path("key").asText()) && "attachment".equals(definition.path("type").asText())) {
                return attachments.upload(id, field, filename, bytes);
            }
        }
        throw new EntityNotFoundException("Trường đính kèm", field);
    }

    @Transactional(readOnly = true)
    public RequestAttachments.Download downloadAttachment(long id, Long revisionId, UUID file, long actorId) {
        var request = getReadableRequest(id, actorId);
        if (revisionId == null) {
            if (!Objects.equals(request.getRequester().getId(), actorId))
                throw new EntityNotFoundException("Tệp đính kèm", file);
            var edit = editRepository.findById(id).orElseThrow(() -> new EntityNotFoundException("Tệp đính kèm", file));
            return attachments.download(id, file, readFormJson(edit.getFormData()));
        }
        var revision = revisionRepository.findById(revisionId).filter(row -> row.getRequest().getId().equals(id))
                .orElseThrow(() -> new EntityNotFoundException("Revision", revisionId));
        return attachments.download(id, file, readFormJson(revision.getFormData()));
    }

    @Transactional
    public RequestDetailDto migrateDraft(Long requestId, DraftVersionCommand command, Long requesterId, UUID key) {
        var actor = authorization.lockForCommand(requesterId);
        var receipt = key == null ? null : receipts.begin(requesterId, "MIGRATE_DRAFT", key, requestId,
                command.targetVersionId(), command.requestVersion(), command.editVersion());
        if (receipt != null && receipt.isDeletedDraft()) receipt.replay();
        Long definitionId = requestRepository.findDefinitionId(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", requestId));
        var definition = definitions.lockForRequestUse(definitionId).orElseThrow();
        var request = lockOwnedRequest(requestId, actor);
        if (receipt != null && receipt.replay()) return receipts.response(receipt, RequestDetailDto.class);
        var edit = editRepository.findById(requestId)
                .orElseThrow(() -> new ConcurrencyConflictException("EDIT_STALE", "Không còn bản soạn thảo"));
        if (request.getStatus() != RequestStatus.DRAFT || request.getFirstSubmittedAt() != null
                || !command.requestVersion().equals(request.getLockVersion())
                || !command.editVersion().equals(edit.getLockVersion())) {
            throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ hoặc dữ liệu soạn thảo đã thay đổi");
        }
        if (request.getWorkflowVersion().getStatus() == VersionStatus.PUBLISHED) {
            throw new ConcurrencyConflictException("WORKFLOW_VERSION_STILL_OPEN", "Phiên bản hiện tại vẫn nhận hồ sơ");
        }
        var target = versionRepository.findById(command.targetVersionId())
                .orElseThrow(() -> new EntityNotFoundException("Phiên bản quy trình", command.targetVersionId()));
        if (!target.getWorkflowDefinition().getId().equals(definitionId)
                || target.getStatus() != VersionStatus.PUBLISHED || !Boolean.TRUE.equals(definition.getIsActive())) {
            throw new ConcurrencyConflictException("WORKFLOW_VERSION_CLOSED", "Phiên bản đích không còn nhận hồ sơ");
        }
        request.setWorkflowVersion(target);
        requestRepository.flush();
        var result = toDetailDto(request, edit, actor);
        if (receipt != null) receipts.complete(receipt, request, null, 200, result);
        return result;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public RequestWorkingCopyDto getWorkingCopy(Long id, Long callerId) {
        var actor = authorization.currentActor(callerId);
        var request = findRequest(id);
        authorization.requireWorkingCopyRead(actor, id, request.getRequester().getId());
        if (!hasOpenWorkingCopy(request)) throw new EntityNotFoundException("Bản nháp", id);
        var edit = editRepository.findById(id).orElseThrow(() -> new EntityNotFoundException("Bản nháp", id));
        var base = edit.getBaseRevision();
        var returned = base != null && request.getStatus() == RequestStatus.RETURNED
                ? eventRepository.findFirstByRequestIdAndRevisionIdAndEventTypeOrderByIdDesc(
                        id, base.getId(), "REQUEST_CHANGES").orElse(null)
                : null;
        return new RequestWorkingCopyDto(id.toString(), readFormJson(edit.getFormData()), request.getLockVersion(),
                edit.getLockVersion(), edit.getUpdatedAt(), base == null ? null : base.getId().toString(),
                base == null ? null : base.getRevisionNo(), returned == null ? null : returned.getReason(),
                returned == null || returned.getActor() == null ? null : returned.getActor().getFullName(),
                returned == null || returned.getTask() == null ? null : returned.getTask().getWorkflowStep().getStepName());
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<RequestRevisionDto.Summary> getRevisions(Long id, Long callerId) {
        getReadableRequest(id, callerId);
        return revisionRepository.findByRequestIdOrderByRevisionNoDesc(id).stream().map(this::revisionSummary).toList();
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public RequestRevisionDto.Detail getRevisionDetail(Long id, Long revisionId, Long callerId) {
        getReadableRequest(id, callerId);
        var revision = revisionRepository.findByRequestIdAndId(id, revisionId)
                .orElseThrow(() -> new EntityNotFoundException("Revision", revisionId));
        var approvals = new ArrayList<>(revisionApprovals.findByRevisionId(revisionId).stream()
                .sorted(Comparator.comparing(approval -> approval.getWorkflowStep().getId()))
                .map(approval -> {
                    var step = approval.getWorkflowStep();
                    return new RequestRevisionDto.EffectiveApproval(step.getId().toString(), step.getStepKey(),
                            step.getStepName(), approval.getSourceTask().getId().toString(),
                            Boolean.TRUE.equals(approval.getIsInherited()), approval.getCreatedAt(), null);
                }).toList());
        var pinned = revision.getResumeStep().getWorkflowVersion();
        if (pinned.getModelVersion() == 2) approvals.addAll(execution.inheritedDecisions(revisionId));
        return new RequestRevisionDto.Detail(revisionSummary(revision), readFormJson(revision.getFormData()),
                readFormJson(pinned.getFormSchema()), approvals);
    }

    @Transactional(readOnly = true)
    public PageResponse<Map<String, Object>> getTimeline(Long id, Long revisionId, Long callerId, int page, int size) {
        getReadableRequest(id, callerId);
        var pageable = PageRequest.of(Math.max(0, page), Math.clamp(size, 1, 100));
        var events = revisionId == null ? eventRepository.findByRequestIdOrderByCreatedAtDesc(id, pageable)
                : eventRepository.findByRequestIdAndRevisionIdOrderByCreatedAtDesc(id, revisionId, pageable);
        return PageResponse.from(events.map(event -> {
            var result = new LinkedHashMap<String, Object>();
            result.put("id", event.getId().toString());
            result.put("eventKey", event.getEventKey());
            result.put("requestId", id.toString());
            result.put("eventType", event.getEventType());
            result.put("createdAt", event.getCreatedAt());
            result.put("reason", event.getReason());
            result.put("details", readFormJson(event.getDetails()));
            if (event.getActor() != null) result.put("actorName", event.getActor().getFullName());
            if (event.getOldAssignee() != null) result.put("oldAssigneeName", event.getOldAssignee().getFullName());
            if (event.getNewAssignee() != null) result.put("newAssigneeName", event.getNewAssignee().getFullName());
            if (event.getRevision() != null) {
                result.put("revisionId", event.getRevision().getId().toString());
                result.put("revisionNo", event.getRevision().getRevisionNo());
            }
            if (event.getTask() != null) {
                result.put("taskId", event.getTask().getId().toString());
                result.put("stepName", event.getTask().getWorkflowStep().getStepName());
            }
            return result;
        }));
    }

    private RequestRevisionDto.Summary revisionSummary(RequestRevisionJpaEntity revision) {
        var step = revision.getResumeStep();
        return new RequestRevisionDto.Summary(revision.getId().toString(), revision.getRequest().getId().toString(),
                revision.getRevisionNo(), revision.getSubmittedAt(), revision.getSubmittedBy().getFullName(),
                readFormJson(revision.getChangedFields()), Boolean.TRUE.equals(revision.getRestartRequired()),
                step.getId().toString(), step.getStepKey(), step.getStepName(), revision.getRestartReason());
    }

    public RequestJpaEntity getReadableRequest(Long id, Long callerId) {
        var caller = authorization.currentActor(callerId);
        var request = findRequest(id);
        requireReadable(request, caller, currentTasks(request));
        return request;
    }

    private RequestJpaEntity findRequest(Long id) {
        return requestRepository.findById(id).orElseThrow(() -> new EntityNotFoundException("Hồ sơ", id));
    }

    private void requireReadable(RequestJpaEntity request, ContextualAuthorizationPolicy.Actor caller,
                                 List<TaskJpaEntity> pending) {
        if (request.getFirstSubmittedAt() != null && permissions.canRead(request, caller)) return;
        authorization.requireRequestRead(caller, request.getId(), currentReadContext(request, caller, pending));
    }

    public boolean canReadLinkedRequest(Long id, long callerId) {
        var caller = authorization.currentActor(callerId);
        return requestRepository.findById(id).filter(request ->
                (request.getFirstSubmittedAt() != null && permissions.canRead(request, caller))
                        || authorization.canReadRequest(caller, currentReadContext(request, caller, currentTasks(request)))).isPresent();
    }

    private ContextualAuthorizationPolicy.RequestContext currentReadContext(
            RequestJpaEntity request, ContextualAuthorizationPolicy.Actor caller, List<TaskJpaEntity> pending) {
        var context = pending.stream().map(task -> taskContext(request, task))
                .filter(task -> authorization.canReadTask(caller, task)).findFirst().orElse(null);
        return new ContextualAuthorizationPolicy.RequestContext(
                request.getRequester().getId(), request.getFirstSubmittedAt() != null, context);
    }

    private List<TaskJpaEntity> currentTasks(RequestJpaEntity request) {
        var revision = request.getCurrentRevision();
        if (request.getStatus() != RequestStatus.PENDING || revision == null) return List.of();
        return taskRepository.findAllByRequestIdAndStatus(request.getId(), TaskStatus.PENDING).stream()
                .filter(task -> revision.getId().equals(task.getRevision().getId())).toList();
    }

    private ContextualAuthorizationPolicy.TaskContext taskContext(RequestJpaEntity request, TaskJpaEntity task) {
        return new ContextualAuthorizationPolicy.TaskContext(
                request.getRequester().getId(), task.getAssignee() == null ? null : task.getAssignee().getId(),
                task.getCandidateGroup() == null ? null : task.getCandidateGroup().getId(),
                task.getAssignmentState() == AssignmentState.ASSIGNED,
                task.getAssignmentState() == AssignmentState.GROUP_OPEN, true);
    }

    private boolean hasOpenWorkingCopy(RequestJpaEntity request) {
        return request.getStatus() == RequestStatus.DRAFT || request.getStatus() == RequestStatus.RETURNED;
    }

    private void requireCurrentEditBase(RequestJpaEntity request, RequestEditJpaEntity edit) {
        var base = edit.getBaseRevision();
        var current = request.getCurrentRevision();
        if (base == null || current == null || !base.getId().equals(current.getId())) {
            throw new ConcurrencyConflictException("EDIT_STALE", "Bản soạn thảo không còn khớp phiên bản đang được bổ sung");
        }
    }

    private TaskJpaEntity stopExecution(RequestJpaEntity request, Instant now, String reason) {
        // V2 may close some incidents itself. Capture the open rows before stopping it.
        var openIncidents = incidentRepository.findAllByRequestIdAndStatus(request.getId(), "OPEN");
        TaskJpaEntity task = null;
        if (request.getWorkflowVersion().getModelVersion() == 2) {
            execution.cancel(request, now);
        } else {
            task = taskRepository.lockPendingByRequestId(request.getId()).orElse(null);
            if (task != null) {
                task.setStatus(TaskStatus.CANCELLED);
                task.setCompletedAt(now);
            }
        }
        for (var incident : openIncidents) {
            incident.setStatus("CLOSED_CANCELLED");
            incident.setClosedAt(now);
            incident.setResolutionReason(reason);
        }
        return task;
    }

    private RequestJpaEntity lockOwnedRequest(Long requestId, ContextualAuthorizationPolicy.Actor actor) {
        var request = requestRepository.lockById(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", requestId));
        authorization.requireEmployeeOwner(actor, requestId, request.getRequester().getId());
        return request;
    }

    private RequestDetailDto toDetailDto(RequestJpaEntity req, RequestEditJpaEntity edit,
                                         ContextualAuthorizationPolicy.Actor actor) {
        return toDetailDto(req, edit, actor, currentTasks(req));
    }

    private RequestDetailDto toDetailDto(RequestJpaEntity req, RequestEditJpaEntity edit,
                                         ContextualAuthorizationPolicy.Actor actor, List<TaskJpaEntity> pending) {
        Object parsedSchema = parseJson(req.getWorkflowVersion().getFormSchema());
        Object parsedRevFormData = req.getCurrentRevision() != null ? readFormJson(req.getCurrentRevision().getFormData()) : null;
        Object parsedWorkingCopy = edit != null ? readFormJson(edit.getFormData()) : null;

        List<String> allowedActions = new ArrayList<>();
        boolean isOwner = authorization.canReadWorkingCopy(actor, req.getRequester().getId());

        if (isOwner) {
            if (req.getStatus() == RequestStatus.DRAFT) {
                if (edit != null) {
                    allowedActions.add("EDIT");
                    var version = req.getWorkflowVersion();
                    if (version.getStatus() == VersionStatus.PUBLISHED
                            && Boolean.TRUE.equals(version.getWorkflowDefinition().getIsActive())) allowedActions.add("SUBMIT");
                }
                allowedActions.addAll(List.of("CANCEL", "DELETE"));
            } else if (req.getStatus() == RequestStatus.RETURNED) {
                if (edit != null) allowedActions.addAll(List.of("EDIT", "RESUBMIT"));
                allowedActions.add("CANCEL");
            } else if (req.getStatus() == RequestStatus.PENDING) {
                allowedActions.add("CANCEL");
            }
        }
        allowedActions.add("VIEW");
        var visibleTasks = isOwner || actor.has(RoleCode.ROLE_ADMIN) ? pending : pending.stream()
                .filter(task -> authorization.canReadTask(actor, taskContext(req, task))).toList();
        RequestDetailDto.CurrentTask currentTask = null;
        if (visibleTasks.size() == 1) {
            var task = visibleTasks.getFirst();
            currentTask = new RequestDetailDto.CurrentTask(task.getId().toString(), task.getLockVersion(),
                    task.getAssignmentState(), task.getDueAt());
        }

        return RequestDetailDto.builder()
                .id(String.valueOf(req.getId()))
                .requestCode(req.getRequestCode())
                .workflowVersionId(String.valueOf(req.getWorkflowVersion().getId()))
                .workflowName(req.getWorkflowVersion().getWorkflowDefinition().getName())
                .workflowKind(req.getWorkflowVersion().getWorkflowDefinition().getKind())
                .formSchema(parsedSchema)
                .requesterId(String.valueOf(req.getRequester().getId()))
                .requesterName(req.getRequester().getFullName())
                .title(req.getTitle())
                .status(req.getStatus())
                .currentRevisionId(req.getCurrentRevision() != null ? String.valueOf(req.getCurrentRevision().getId()) : null)
                .currentRevisionNo(req.getCurrentRevision() != null ? req.getCurrentRevision().getRevisionNo() : null)
                .amendmentOutcome(req.getCurrentRevision() == null || req.getCurrentRevision().getRevisionNo() == 1
                        ? null : new RequestDetailDto.AmendmentOutcome(req.getCurrentRevision().getRestartRequired(),
                        req.getCurrentRevision().getResumeStep().getStepName(), req.getCurrentRevision().getRestartReason()))
                .routingFields(req.getStatus() == RequestStatus.RETURNED
                        ? amendmentPolicy.routingFields(req.getWorkflowVersion()).stream().sorted().toList() : List.of())
                .formData(parsedRevFormData)
                .workingCopyData(parsedWorkingCopy)
                .firstSubmittedAt(req.getFirstSubmittedAt())
                .lastSubmittedAt(req.getLastSubmittedAt())
                .completedAt(req.getCompletedAt())
                .currentStepName(req.getCurrentStep() == null ? null : req.getCurrentStep().getStepName())
                .currentTask(currentTask)
                .activeSteps(execution.activeSteps(req))
                .modelVersion(req.getWorkflowVersion().getModelVersion())
                .cancelReason(req.getCancelReason())
                .requestVersion(req.getLockVersion())
                .editVersion(edit != null && isOwner ? edit.getLockVersion() : null)
                .flags(req.getStatus() == RequestStatus.PENDING
                        ? incidentRepository.findAllByRequestIdAndStatus(req.getId(), "OPEN").stream()
                                .map(incident -> "ASSIGNMENT_REQUIRED".equals(incident.getIncidentType())
                                        ? "NEEDS_ASSIGNMENT" : incident.getIncidentType())
                                .sorted().toList()
                        : List.of())
                .allowedActions(allowedActions)
                .build();
    }

    private com.flowops.approvals.infrastructure.persistence.TaskJpaEntity startExecution(
            RequestJpaEntity request, RequestRevisionJpaEntity revision, UUID eventKey, Instant now) {
        if (request.getWorkflowVersion().getModelVersion() == 2) {
            revisionRepository.flush();
            return execution.start(request, revision, now);
        }
        var routing = workflowEngine.start(request, revision.getResumeStep());
        if (routing.isRoutingError()) throw new BusinessRuleException("ROUTING_ERROR", routing.getErrorMessage());
        return taskWriter.openTask(request, revision, routing, eventKey, now);
    }

    private void validateFormData(WorkflowVersionJpaEntity version, JsonNode data, boolean requireFields) {
        var violations = workflowValidator.validateFormData(
                readFormJson(version.getFormSchema()), data, requireFields);
        if ("EXPENSE_REIMBURSEMENT".equals(version.getWorkflowDefinition().getCode()) && data != null && data.isObject()) {
            String expenseDate = data.path("expenseDate").asText();
            String path = "formData.expenseDate";
            if (expenseDate.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")
                    && violations.stream().noneMatch(error -> path.equals(error.path()))
                    && expenseDate.compareTo(clock.today().toString()) > 0) {
                violations.add(new Violation(path, "Ngày chi không được nằm trong tương lai"));
            }
        }
        if (!violations.isEmpty()) throw new WorkflowValidationException(violations);
    }

    private JsonNode readFormJson(String json) {
        try {
            return objectMapper.reader().with(com.fasterxml.jackson.databind.DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
                    .readTree(json);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Invalid persisted form JSON", ex);
        }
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
