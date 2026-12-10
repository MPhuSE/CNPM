package com.flowops.requests.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.workflowconfig.application.WorkflowValidator;
import com.flowops.workflowconfig.application.WorkflowValidationException;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.audit.infrastructure.persistence.AuditLogJpaEntity;
import com.flowops.audit.infrastructure.persistence.RequestEventJpaEntity;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.audit.infrastructure.persistence.SpringDataRequestEventRepository;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.requests.api.dto.*;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.infrastructure.persistence.*;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.workflowconfig.domain.VersionStatus;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowVersionRepository;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowStepJpaEntity;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowVersionJpaEntity;
import com.flowops.workflowruntime.application.WorkflowEngine;
import com.flowops.workflowruntime.application.WorkflowTaskWriter;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowDefinitionRepository;
import com.flowops.operations.application.CommandReceipts;
import com.flowops.organization.application.ContextualAuthorizationPolicy;
import com.flowops.identity.application.OrganizationPolicyLock;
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
                          CommandReceipts receipts, OrganizationPolicyLock policyLock,
                          SpringDataWorkflowDefinitionRepository definitions, ContextualAuthorizationPolicy authorization) {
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
        this.policyLock = policyLock;
        this.definitions = definitions;
        this.authorization = authorization;
        this.objectMapper = objectMapper;
        this.workflowValidator = workflowValidator;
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
    private final OrganizationPolicyLock policyLock;
    private final SpringDataWorkflowDefinitionRepository definitions;
    private final ContextualAuthorizationPolicy authorization;
    private final ObjectMapper objectMapper;
    private final WorkflowValidator workflowValidator;

    @Transactional
    public RequestDetailDto createDraft(CreateDraftRequest req, Long requesterId) {
        UserJpaEntity requester = userRepository.findById(requesterId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", requesterId));

        Long versionId = Long.valueOf(req.getWorkflowVersionId());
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

        return toDetailDto(request, edit, requesterId);
    }

    @Transactional
    public RequestDetailDto updateDraft(Long requestId, UpdateDraftDto dto, Long requesterId) {
        RequestJpaEntity request = getOwnedRequest(requestId, requesterId);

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
        validateFormData(version, readFormJson(edit.getFormData()), true);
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
        var routing = workflowEngine.start(request, startStep);
        if (routing.isRoutingError()) {
            throw new BusinessRuleException("ROUTING_ERROR", routing.getErrorMessage());
        }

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
        var task = taskWriter.openTask(request, rev1, routing, eventKey, now);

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
    public RequestDetailDto resubmitRequest(Long requestId, ResubmitRequestDto dto, Long requesterId) {
        policyLock.lockShared();
        RequestJpaEntity request = getOwnedRequest(requestId, requesterId);

        if (request.getStatus() != RequestStatus.RETURNED) {
            throw new BusinessRuleException("INVALID_STATE", "Chỉ hồ sơ RETURNED mới được gửi lại");
        }

        RequestEditJpaEntity edit = editRepository.findById(requestId)
                .orElseThrow(() -> new BusinessRuleException("MISSING_WORKING_COPY", "Không tìm thấy dữ liệu soạn thảo"));

        WorkflowVersionJpaEntity version = request.getWorkflowVersion();
        validateFormData(version, readFormJson(edit.getFormData()), true);
        WorkflowStepJpaEntity startStep = version.getStartStep();

        // Increment revision
        int nextRevNo = request.getCurrentRevision() != null ? request.getCurrentRevision().getRevisionNo() + 1 : 2;

        RequestRevisionJpaEntity newRev = new RequestRevisionJpaEntity();
        newRev.setRequest(request);
        newRev.setRevisionNo(nextRevNo);
        newRev.setFormData(edit.getFormData());
        newRev.setChangedFields("[]");
        newRev.setRestartRequired(true);
        newRev.setResumeStep(startStep);
        newRev.setSubmittedBy(request.getRequester());
        newRev.setSubmittedAt(Instant.now());
        newRev = revisionRepository.save(newRev);

        request.setCurrentRevision(newRev);
        request.setStatus(RequestStatus.PENDING);
        request.setLastSubmittedAt(Instant.now());
        request.setCurrentStep(startStep);
        request = requestRepository.save(request);

        var routing = workflowEngine.start(request, startStep);
        if (routing.isRoutingError()) {
            throw new BusinessRuleException("ROUTING_ERROR", routing.getErrorMessage());
        }
        taskWriter.openTask(request, newRev, routing, UUID.randomUUID(), Instant.now());

        return toDetailDto(request, edit, requesterId);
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

        var task = taskRepository.lockPendingByRequestId(requestId).orElse(null);
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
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
    public PageResponse<RequestSummaryDto> getMyRequests(Long requesterId, RequestStatus status, int page, int size) {
        Page<RequestJpaEntity> requestPage = status == null
                ? requestRepository.findByRequesterId(requesterId, PageRequest.of(page, size))
                : requestRepository.findByRequesterIdAndStatus(requesterId, status, PageRequest.of(page, size));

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
        RequestJpaEntity request = requestRepository.findById(requestId)
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", requestId));

        RequestEditJpaEntity edit = editRepository.findById(requestId).orElse(null);
        return toDetailDto(request, edit, requesterId);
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
                .formSchema(parsedSchema)
                .requesterId(String.valueOf(req.getRequester().getId()))
                .requesterName(req.getRequester().getFullName())
                .title(req.getTitle())
                .status(req.getStatus())
                .currentRevisionId(req.getCurrentRevision() != null ? String.valueOf(req.getCurrentRevision().getId()) : null)
                .currentRevisionNo(req.getCurrentRevision() != null ? req.getCurrentRevision().getRevisionNo() : null)
                .formData(parsedRevFormData)
                .workingCopyData(parsedWorkingCopy)
                .firstSubmittedAt(req.getFirstSubmittedAt())
                .lastSubmittedAt(req.getLastSubmittedAt())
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

    private void validateFormData(WorkflowVersionJpaEntity version, JsonNode data, boolean requireFields) {
        var violations = workflowValidator.validateFormData(
                readFormJson(version.getFormSchema()), data, requireFields);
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
