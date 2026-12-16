package com.flowops.requests.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.workflowconfig.application.WorkflowValidator;
import com.flowops.workflowconfig.application.WorkflowValidationException;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.domain.TaskAction;
import com.flowops.approvals.infrastructure.persistence.SpringDataRevisionApprovalRepository;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.audit.infrastructure.persistence.AuditLogJpaEntity;
import com.flowops.audit.infrastructure.persistence.RequestEventJpaEntity;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.audit.infrastructure.persistence.SpringDataRequestEventRepository;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.requests.api.dto.*;
import com.flowops.identity.domain.RoleCode;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.domain.RequestListMode;
import com.flowops.requests.infrastructure.persistence.*;
import com.flowops.shared.application.ClockPort;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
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
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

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
                          AmendmentPolicy amendmentPolicy, SpringDataRevisionApprovalRepository approvals,
                          RequestAttachments attachments) {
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
        this.approvals = approvals;
        this.attachments = attachments;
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
    private final SpringDataRevisionApprovalRepository approvals;
    private final RequestAttachments attachments;

    @Transactional
    public RequestDetailDto createDraft(CreateDraftRequest req, Long requesterId) {
        return createDraft(req, requesterId, null);
    }

    @Transactional
    public RequestDetailDto createDraft(CreateDraftRequest req, Long requesterId, UUID key) {
        var actor = authorization.lockForCommand(requesterId);
        if (!actor.has(RoleCode.ROLE_EMPLOYEE)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Chỉ nhân viên được tạo hồ sơ");
        }
        var requester = userRepository.getReferenceById(requesterId);
        Long versionId = Long.valueOf(req.getWorkflowVersionId());
        var receipt = key == null ? null : receipts.begin(requesterId, "CREATE_DRAFT", key, versionId, req.getTitle());
        if (receipt != null && receipt.replay()) return receipts.response(receipt, RequestDetailDto.class);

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

        var result = toDetailDto(request, edit, requesterId);
        if (receipt != null) receipts.complete(receipt, request, null, 201, result);
        return result;
    }

    @Transactional
    public RequestDetailDto updateDraft(Long requestId, UpdateDraftDto dto, Long requesterId) {
        var actor = authorization.lockForCommand(requesterId);
        RequestJpaEntity request = getOwnedRequest(requestId, requesterId);
        authorization.requireEmployeeOwner(actor, requestId, request.getRequester().getId());

        if (request.getStatus() != RequestStatus.DRAFT && request.getStatus() != RequestStatus.RETURNED) {
            throw new BusinessRuleException("INVALID_STATE", "Chỉ được sửa dữ liệu khi hồ sơ ở trạng thái DRAFT hoặc RETURNED");
        }
        if (dto.getRequestVersion() != null && !dto.getRequestVersion().equals(request.getLockVersion())) {
            throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ đã thay đổi");
        }

        if (dto.getTitle() != null && !dto.getTitle().isBlank()) {
            request.setTitle(dto.getTitle());
            requestRepository.save(request);
        }

        RequestEditJpaEntity edit = editRepository.findById(requestId)
                .orElseGet(() -> {
                    RequestEditJpaEntity e = new RequestEditJpaEntity();
                    e.setRequest(request);
                    e.setUpdatedBy(request.getRequester());
                    return e;
                });
        long editVersion = edit.getLockVersion() == null ? 0L : edit.getLockVersion();
        if (dto.getEditVersion() != null && dto.getEditVersion() != editVersion) {
            throw new ConcurrencyConflictException("EDIT_STALE", "Dữ liệu soạn thảo đã thay đổi");
        }

        JsonNode formData = dto.getFormData() == null ? objectMapper.createObjectNode() : dto.getFormData();
        validateFormData(request.getWorkflowVersion(), formData, false);
        attachments.validateReferences(requestId, readFormJson(request.getWorkflowVersion().getFormSchema()), formData, false);
        edit.setFormData(formData.toString());
        edit.setUpdatedAt(Instant.now());
        edit = editRepository.saveAndFlush(edit);

        return toDetailDto(request, edit, requesterId);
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
        var response = toDetailDto(request, null, requesterId);
        receipts.complete(receipt, request, task, 200, response);
        return response;
    }

    @Transactional
    public RequestDetailDto resubmitRequest(Long requestId, ResubmitRequestDto dto, Long requesterId, UUID key) {
        var actor = authorization.lockForCommand(requesterId);
        var receipt = receipts.begin(requesterId, "RESUBMIT", key, requestId, dto.getRequestVersion(),
                dto.getEditVersion(), dto.getBaseRevisionId());
        var request = getOwnedRequest(requestId, requesterId);
        authorization.requireEmployeeOwner(actor, requestId, request.getRequester().getId());
        if (receipt.replay()) return receipts.response(receipt, RequestDetailDto.class);
        if (request.getStatus() != RequestStatus.RETURNED || !Objects.equals(dto.getRequestVersion(), request.getLockVersion())
                || request.getCurrentRevision() == null || !request.getCurrentRevision().getId().toString().equals(dto.getBaseRevisionId())) {
            throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ bổ sung đã thay đổi");
        }
        var edit = editRepository.findById(requestId)
                .orElseThrow(() -> new ConcurrencyConflictException("EDIT_STALE", "Không còn bản soạn thảo"));
        if (!Objects.equals(dto.getEditVersion(), edit.getLockVersion())) {
            throw new ConcurrencyConflictException("EDIT_STALE", "Dữ liệu bổ sung đã thay đổi");
        }
        var base = request.getCurrentRevision();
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
        if (restartReason != null && checkpoint) execution.cancel(request, now);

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
            approvals.inherit(base.getId(), newRev.getId(), resumeStep.getId());
            if (v2 && linear) approvals.inheritLinearExecution(base.getId(), newRev.getId());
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
        var response = toDetailDto(request, null, requesterId);
        receipts.complete(receipt, request, task, 200, response);
        return response;
    }

    @Transactional
    public RequestDetailDto cancelRequest(Long requestId, CancelRequestDto dto, Long requesterId, UUID key) {
        var actor = authorization.lockForCommand(requesterId);
        String reason = dto.getReason().strip();
        var receipt = receipts.begin(requesterId, "CANCEL", key, requestId, dto.getRequestVersion(), reason);
        var request = requestRepository.lockById(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", requestId));
        authorization.requireEmployeeOwner(actor, requestId, request.getRequester().getId());
        if (receipt.replay()) return receipts.response(receipt, RequestDetailDto.class);

        if (!Objects.equals(dto.getRequestVersion(), request.getLockVersion())
                || (request.getStatus() != RequestStatus.DRAFT && request.getStatus() != RequestStatus.PENDING
                && request.getStatus() != RequestStatus.RETURNED)) {
            throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ đã thay đổi hoặc đã kết thúc");
        }

        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        var task = request.getWorkflowVersion().getModelVersion() == 1
                ? taskRepository.lockPendingByRequestId(requestId).orElse(null) : null;
        if (request.getWorkflowVersion().getModelVersion() == 2) execution.cancel(request, now);
        request.setStatus(RequestStatus.CANCELLED);
        request.setCancelReason(reason);
        request.setCompletedAt(now);
        if (task != null) {
            task.setStatus(TaskStatus.CANCELLED);
            task.setCompletedAt(now);
        }
        incidentRepository.findAllByRequestIdAndStatus(requestId, "OPEN").forEach(incident -> {
            incident.setStatus("CLOSED_CANCELLED");
            incident.setClosedAt(now);
            incident.setResolutionReason(reason);
        });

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

        requestRepository.flush();
        var response = toDetailDto(request, null, requesterId);
        receipts.complete(receipt, request, task, 200, response);
        return response;
    }

    @Transactional(readOnly = true)
    public PageResponse<RequestSummaryDto> getMyRequests(Long requesterId, RequestStatus status, String workflow,
                                                          java.time.LocalDate from, java.time.LocalDate to,
                                                          int page, int size) {
        return getMyRequests(requesterId, status, workflow, from, to, page, size, null);
    }

    @Transactional(readOnly = true)
    public PageResponse<RequestSummaryDto> getMyRequests(Long requesterId, RequestStatus status, String workflow,
            java.time.LocalDate from, java.time.LocalDate to, int page, int size, WorkflowKind kind) {
        return getRequests(requesterId, status, workflow, from, to, page, size, kind, RequestListMode.MINE);
    }

    @Transactional(readOnly = true)
    public PageResponse<RequestSummaryDto> getRequests(long requesterId, RequestStatus status, String workflow,
            java.time.LocalDate from, java.time.LocalDate to, int page, int size, WorkflowKind kind, RequestListMode mode) {
        var zone = java.time.ZoneId.of("Asia/Bangkok");
        var scope = authorization.requestListScope(requesterId);
        boolean visible = mode == RequestListMode.VISIBLE;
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

    @Transactional(readOnly = true)
    public RequestDetailDto getRequestDetail(Long requestId, Long requesterId) {
        var request = getReadableRequest(requestId, requesterId);
        var edit = Objects.equals(request.getRequester().getId(), requesterId)
                && authorization.currentActor(requesterId).has(RoleCode.ROLE_EMPLOYEE)
                ? editRepository.findById(requestId).orElse(null) : null;
        return toDetailDto(request, edit, requesterId);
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
        var request = getOwnedRequest(id, actorId);
        authorization.requireEmployeeOwner(actor, id, request.getRequester().getId());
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
        Long definitionId = requestRepository.findDefinitionId(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", requestId));
        var definition = definitions.lockForRequestUse(definitionId).orElseThrow();
        var request = getOwnedRequest(requestId, requesterId);
        authorization.requireEmployeeOwner(actor, requestId, request.getRequester().getId());
        if (receipt != null && receipt.replay()) return receipts.response(receipt, RequestDetailDto.class);
        var edit = editRepository.findById(requestId)
                .orElseThrow(() -> new ConcurrencyConflictException("EDIT_STALE", "Không còn bản soạn thảo"));
        if (request.getStatus() != RequestStatus.DRAFT || request.getFirstSubmittedAt() != null
                || !command.requestVersion().equals(request.getLockVersion())
                || !command.editVersion().equals(edit.getLockVersion())) {
            throw new ConcurrencyConflictException("REQUEST_STALE", "Hồ sơ hoặc dữ liệu soạn thảo đã thay đổi");
        }
        var target = versionRepository.findById(command.targetVersionId())
                .orElseThrow(() -> new EntityNotFoundException("Phiên bản quy trình", command.targetVersionId()));
        if (!target.getWorkflowDefinition().getId().equals(definitionId)
                || target.getStatus() != VersionStatus.PUBLISHED || !Boolean.TRUE.equals(definition.getIsActive())) {
            throw new ConcurrencyConflictException("WORKFLOW_VERSION_CLOSED", "Phiên bản đích không còn nhận hồ sơ");
        }
        request.setWorkflowVersion(target);
        requestRepository.flush();
        var result = toDetailDto(request, edit, requesterId);
        if (receipt != null) receipts.complete(receipt, request, null, 200, result);
        return result;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getWorkingCopy(Long id, Long callerId) {
        var request = getReadableRequest(id, callerId);
        if (!Objects.equals(request.getRequester().getId(), callerId)
                || !authorization.currentActor(callerId).has(RoleCode.ROLE_EMPLOYEE)) {
            throw new EntityNotFoundException("Bản nháp", id);
        }
        var edit = editRepository.findById(id).orElseThrow(() -> new EntityNotFoundException("Bản nháp", id));
        var result = new LinkedHashMap<String, Object>();
        result.put("requestId", id.toString());
        result.put("formData", readFormJson(edit.getFormData()));
        result.put("requestVersion", request.getLockVersion());
        result.put("editVersion", edit.getLockVersion());
        result.put("updatedAt", edit.getUpdatedAt());
        if (edit.getBaseRevision() != null) {
            result.put("baseRevisionId", edit.getBaseRevision().getId().toString());
            result.put("baseRevisionNo", edit.getBaseRevision().getRevisionNo());
            if (request.getStatus() == RequestStatus.RETURNED) {
                eventRepository.findFirstByRequestIdAndRevisionIdAndEventTypeOrderByIdDesc(
                        id, edit.getBaseRevision().getId(), "REQUEST_CHANGES").ifPresent(event -> {
                    result.put("returnReason", event.getReason());
                    if (event.getTask() != null) {
                        result.put("returnedStepName", event.getTask().getWorkflowStep().getStepName());
                    }
                });
            }
        }
        return result;
    }

    @Transactional(readOnly = true)
    public Object getRevisions(Long id, Long revisionId, Long callerId) {
        var request = getReadableRequest(id, callerId);
        if (revisionId == null) return revisionRepository.findByRequestIdOrderByRevisionNoDesc(id).stream()
                .map(revision -> revisionView(revision, false)).toList();
        var revision = revisionRepository.findById(revisionId)
                .filter(row -> id.equals(row.getRequest().getId()))
                .orElseThrow(() -> new EntityNotFoundException("Revision", revisionId));
        var result = revisionView(revision, true);
        result.put("formSchema", readFormJson(request.getWorkflowVersion().getFormSchema()));
        List<Map<String, Object>> effective = new ArrayList<>(approvals.findByRevisionId(revisionId).stream()
                .map(approval -> Map.<String, Object>of(
                "workflowStepId", approval.getWorkflowStep().getId().toString(),
                "stepKey", approval.getWorkflowStep().getStepKey(),
                "stepName", approval.getWorkflowStep().getStepName(),
                "sourceTaskId", approval.getSourceTask().getId().toString(),
                "isInherited", approval.getIsInherited(),
                "createdAt", approval.getCreatedAt())).toList());
        if (request.getWorkflowVersion().getModelVersion() == 2) effective.addAll(execution.inheritedDecisions(revisionId));
        result.put("effectiveApprovals", effective);
        return result;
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

    private Map<String, Object> revisionView(RequestRevisionJpaEntity revision, boolean includeForm) {
        var result = new LinkedHashMap<String, Object>();
        result.put("id", revision.getId().toString());
        result.put("requestId", revision.getRequest().getId().toString());
        result.put("revisionNo", revision.getRevisionNo());
        result.put("submittedAt", revision.getSubmittedAt());
        result.put("submittedByName", revision.getSubmittedBy().getFullName());
        result.put("changedFields", readFormJson(revision.getChangedFields()));
        result.put("restartRequired", revision.getRestartRequired());
        result.put("restartReason", revision.getRestartReason());
        result.put("resumeStepName", revision.getResumeStep().getStepName());
        if (includeForm) result.put("formData", readFormJson(revision.getFormData()));
        return result;
    }

    public RequestJpaEntity getReadableRequest(Long id, Long callerId) {
        var caller = authorization.currentActor(callerId);
        var request = requestRepository.findById(id).orElseThrow(() -> new EntityNotFoundException("Hồ sơ", id));
        boolean submitted = request.getFirstSubmittedAt() != null;
        if (submitted && permissions.canRead(request, caller)) return request;
        authorization.requireRequestRead(caller, id, currentReadContext(request, caller));
        return request;
    }

    public boolean canReadLinkedRequest(Long id, long callerId) {
        var caller = authorization.currentActor(callerId);
        return requestRepository.findById(id).filter(request ->
                (request.getFirstSubmittedAt() != null && permissions.canRead(request, caller))
                        || authorization.canReadRequest(caller, currentReadContext(request, caller))).isPresent();
    }

    private ContextualAuthorizationPolicy.RequestContext currentReadContext(
            RequestJpaEntity request, ContextualAuthorizationPolicy.Actor caller) {
        var context = taskRepository.findAllByRequestIdAndStatus(request.getId(), TaskStatus.PENDING).stream()
                .map(task -> new ContextualAuthorizationPolicy.TaskContext(
                request.getRequester().getId(), task.getAssignee() == null ? null : task.getAssignee().getId(),
                task.getCandidateGroup() == null ? null : task.getCandidateGroup().getId(),
                task.getAssignmentState() == com.flowops.approvals.domain.AssignmentState.ASSIGNED,
                task.getAssignmentState() == com.flowops.approvals.domain.AssignmentState.GROUP_OPEN, true))
                .filter(task -> authorization.canReadTask(caller, task)).findFirst().orElse(null);
        return new ContextualAuthorizationPolicy.RequestContext(
                request.getRequester().getId(), request.getFirstSubmittedAt() != null, context);
    }

    private RequestJpaEntity getOwnedRequest(Long requestId, Long requesterId) {
        RequestJpaEntity request = requestRepository.lockById(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", requestId));

        if (!Objects.equals(request.getRequester().getId(), requesterId)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Bạn không có quyền thao tác trên hồ sơ của người khác");
        }
        return request;
    }

    private RequestDetailDto toDetailDto(RequestJpaEntity req, RequestEditJpaEntity edit, Long callerId) {
        Object parsedSchema = parseJson(req.getWorkflowVersion().getFormSchema());
        Object parsedRevFormData = req.getCurrentRevision() != null ? readFormJson(req.getCurrentRevision().getFormData()) : null;
        Object parsedWorkingCopy = edit != null ? readFormJson(edit.getFormData()) : null;

        List<String> allowedActions = new ArrayList<>();
        boolean isOwner = Objects.equals(req.getRequester().getId(), callerId);

        if (isOwner) {
            if (req.getStatus() == RequestStatus.DRAFT) {
                allowedActions.addAll(List.of("EDIT", "SUBMIT", "CANCEL", "DELETE"));
            } else if (req.getStatus() == RequestStatus.RETURNED) {
                allowedActions.addAll(List.of("EDIT", "RESUBMIT", "CANCEL"));
            } else if (req.getStatus() == RequestStatus.PENDING) {
                allowedActions.add("CANCEL");
            }
        }
        allowedActions.add("VIEW");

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
                .activeSteps(execution.activeSteps(req))
                .modelVersion(req.getWorkflowVersion().getModelVersion())
                .cancelReason(req.getCancelReason())
                .requestVersion(req.getLockVersion())
                .editVersion(edit != null ? edit.getLockVersion() : 0L)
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
