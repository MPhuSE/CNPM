package com.flowops.operations.application;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.audit.infrastructure.persistence.AuditLogJpaEntity;
import com.flowops.audit.infrastructure.persistence.RequestEventJpaEntity;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.audit.infrastructure.persistence.SpringDataRequestEventRepository;
import com.flowops.identity.domain.RoleCode;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.operations.api.dto.IncidentDetailDto;
import com.flowops.operations.api.dto.IncidentDto;
import com.flowops.operations.api.dto.RecoverIncidentRequest;
import com.flowops.operations.infrastructure.persistence.CommandReceiptJpaEntity;
import com.flowops.operations.infrastructure.persistence.SpringDataCommandReceiptRepository;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.workflowconfig.domain.TargetType;
import com.flowops.workflowruntime.application.AssignmentResolver;
import com.flowops.workflowruntime.application.WorkflowEngine;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;

@Service
public class IncidentService {

    private static final Set<String> SENSITIVE_KEYS = Set.of(
            "stacktrace", "stack_trace", "exception", "throwable", "sql", "query", "cause", "class", "classname"
    );

    private final SpringDataIncidentRepository incidentRepository;
    private final SpringDataRequestRepository requestRepository;
    private final SpringDataTaskRepository taskRepository;
    private final SpringDataUserRepository userRepository;
    private final SpringDataCommandReceiptRepository commandReceiptRepository;
    private final SpringDataRequestEventRepository eventRepository;
    private final SpringDataAuditLogRepository auditLogRepository;
    private final WorkflowEngine workflowEngine;
    private final AssignmentResolver assignmentResolver;
    private final ObjectMapper objectMapper;

    public IncidentService(
            SpringDataIncidentRepository incidentRepository,
            SpringDataRequestRepository requestRepository,
            SpringDataTaskRepository taskRepository,
            SpringDataUserRepository userRepository,
            SpringDataCommandReceiptRepository commandReceiptRepository,
            SpringDataRequestEventRepository eventRepository,
            SpringDataAuditLogRepository auditLogRepository,
            WorkflowEngine workflowEngine,
            AssignmentResolver assignmentResolver,
            ObjectMapper objectMapper
    ) {
        this.incidentRepository = incidentRepository;
        this.requestRepository = requestRepository;
        this.taskRepository = taskRepository;
        this.userRepository = userRepository;
        this.commandReceiptRepository = commandReceiptRepository;
        this.eventRepository = eventRepository;
        this.auditLogRepository = auditLogRepository;
        this.workflowEngine = workflowEngine;
        this.assignmentResolver = assignmentResolver;
        this.objectMapper = objectMapper;
    }

    @Transactional(readOnly = true)
    public PageResponse<IncidentDto> getIncidents(String status, int page, int size) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(100, Math.max(1, size));
        Page<WorkflowIncidentJpaEntity> incidentPage = status != null && !status.isBlank()
                ? incidentRepository.findByStatus(status, PageRequest.of(safePage, safeSize))
                : incidentRepository.findAll(PageRequest.of(safePage, safeSize));

        return PageResponse.of(
                incidentPage.getContent().stream().map(this::toDto).toList(),
                incidentPage.getNumber(),
                incidentPage.getSize(),
                incidentPage.getTotalElements()
        );
    }

    @Transactional(readOnly = true)
    public IncidentDetailDto getIncidentDetail(Long incidentId, Long adminUserId) {
        UserJpaEntity admin = userRepository.findById(adminUserId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", adminUserId));
        if (!Boolean.TRUE.equals(admin.getIsActive())) {
            throw new ForbiddenActionException("USER_INACTIVE", "Tài khoản đã bị vô hiệu hóa");
        }
        if (!hasRole(admin, RoleCode.ROLE_ADMIN)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Chỉ Quản trị viên mới có quyền xem chi tiết sự cố");
        }

        WorkflowIncidentJpaEntity inc = incidentRepository.findById(incidentId)
                .orElseThrow(() -> new EntityNotFoundException("Sự cố", incidentId));
        return toDetailDto(inc);
    }

    @Transactional
    public IncidentDetailDto recoverIncident(Long incidentId, RecoverIncidentRequest req, Long adminUserId, String idempotencyKey) {
        UUID clientKey = null;
        String payloadHash = null;
        if (idempotencyKey != null && !idempotencyKey.isBlank()) {
            try {
                clientKey = UUID.fromString(idempotencyKey.trim());
            } catch (IllegalArgumentException ex) {
                throw new BusinessRuleException("INVALID_IDEMPOTENCY_KEY", "Idempotency-Key phải là UUID hợp lệ");
            }
            payloadHash = sha256(incidentId + ":" + req.getRequestVersion() + ":" + req.getTaskVersion() + ":" + req.getReason());
            Optional<CommandReceiptJpaEntity> existingReceipt = commandReceiptRepository
                    .findByActorIdAndCommandTypeAndClientKey(adminUserId, "RECOVER_INCIDENT", clientKey);
            if (existingReceipt.isPresent()) {
                CommandReceiptJpaEntity receipt = existingReceipt.get();
                if (!Objects.equals(receipt.getPayloadHash(), payloadHash)) {
                    throw new ConcurrencyConflictException("IDEMPOTENCY_CONFLICT", "Idempotency-Key đã được dùng cho dữ liệu khác");
                }
                WorkflowIncidentJpaEntity inc = incidentRepository.findById(incidentId)
                        .orElseThrow(() -> new EntityNotFoundException("Sự cố", incidentId));
                return toDetailDto(inc);
            }
        }

        UserJpaEntity admin = userRepository.findById(adminUserId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", adminUserId));
        if (!Boolean.TRUE.equals(admin.getIsActive())) {
            throw new ForbiddenActionException("USER_INACTIVE", "Tài khoản quản trị đã bị vô hiệu hóa");
        }
        if (!hasRole(admin, RoleCode.ROLE_ADMIN)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Chỉ Quản trị viên mới có quyền khôi phục sự cố");
        }

        WorkflowIncidentJpaEntity existingInc = incidentRepository.findById(incidentId)
                .orElseThrow(() -> new EntityNotFoundException("Sự cố", incidentId));

        // Lock order: requests -> tasks -> incidents
        RequestJpaEntity request = requestRepository.findByIdForUpdate(existingInc.getRequest().getId())
                .orElseThrow(() -> new EntityNotFoundException("Hồ sơ", existingInc.getRequest().getId()));
        TaskJpaEntity task = existingInc.getTask() != null
                ? taskRepository.findByIdForUpdate(existingInc.getTask().getId()).orElse(null)
                : null;
        WorkflowIncidentJpaEntity incident = incidentRepository.findByIdForUpdate(incidentId)
                .orElseThrow(() -> new EntityNotFoundException("Sự cố", incidentId));

        if (!"OPEN".equals(incident.getStatus())) {
            throw new ConcurrencyConflictException("INCIDENT_ALREADY_CLOSED", "Sự cố này đã được xử lý hoặc đóng trước đó");
        }
        if (request.getStatus() != RequestStatus.PENDING) {
            throw new ConcurrencyConflictException("REQUEST_NOT_PENDING", "Hồ sơ không còn ở trạng thái chờ duyệt");
        }
        if (req.getRequestVersion() != null && !Objects.equals(request.getLockVersion(), req.getRequestVersion())) {
            throw new ConcurrencyConflictException("REQUEST_VERSION_CONFLICT", "Hồ sơ đã thay đổi trạng thái, vui lòng tải lại");
        }
        if (task != null && req.getTaskVersion() != null && !Objects.equals(task.getLockVersion(), req.getTaskVersion())) {
            throw new ConcurrencyConflictException("TASK_VERSION_CONFLICT", "Tác vụ đã được cập nhật bởi người khác, vui lòng tải lại");
        }

        // Invariant: NEVER modify pinned workflow_version_id or PUBLISHED workflow config, NEVER auto-approve
        if ("ROUTING_ERROR".equals(incident.getIncidentType())) {
            RoutingResult check = workflowEngine.evaluateNext(incident.getStep(), request, incident.getRevision());
            if (check.isRoutingError()) {
                throw new BusinessRuleException(
                        "RECOVERY_CONDITION_NOT_MET",
                        "Không thể khôi phục trên phiên bản quy trình đã ghim (v"
                                + request.getWorkflowVersion().getVersionNo()
                                + "): " + check.getErrorMessage()
                );
            }
        } else if ("ASSIGNMENT_REQUIRED".equals(incident.getIncidentType())) {
            if (task != null && task.getStatus() == TaskStatus.PENDING) {
                RoutingResult recheck = RoutingResult.builder()
                        .targetType(TargetType.STEP)
                        .nextStep(incident.getStep())
                        .build();
                assignmentResolver.resolveAssignment(incident.getStep(), request, recheck);
                if (recheck.getAssignmentState() == null || recheck.getAssignmentState() == AssignmentState.NEEDS_ASSIGNMENT) {
                    throw new BusinessRuleException(
                            "RECOVERY_CONDITION_NOT_MET",
                            "Chưa tìm thấy người duyệt hợp lệ cho bước này; vui lòng dùng chức năng Phân công lại hoặc bổ sung thành viên nhóm"
                    );
                }
                // Preserve dueAt untouched!
                task.setAssignmentState(recheck.getAssignmentState());
                task.setAssignee(recheck.getAssignee());
                task.setCandidateGroup(recheck.getCandidateGroup());
                task = taskRepository.saveAndFlush(task);
            }
        }

        Instant now = Instant.now();
        incident.setStatus("RESOLVED");
        incident.setResolvedBy(admin);
        incident.setResolutionReason(req.getReason());
        incident.setClosedAt(now);
        incident = incidentRepository.saveAndFlush(incident);

        UUID eventKey = UUID.randomUUID();
        RequestEventJpaEntity event = new RequestEventJpaEntity();
        event.setEventKey(eventKey);
        event.setRequest(request);
        event.setRevision(incident.getRevision());
        event.setTask(task);
        event.setActor(admin);
        event.setEventType("INCIDENT_RECOVERED");
        event.setReason(req.getReason());
        eventRepository.save(event);

        AuditLogJpaEntity audit = new AuditLogJpaEntity();
        audit.setEventKey(eventKey);
        audit.setActor(admin);
        audit.setRequest(request);
        audit.setRevisionId(incident.getRevision().getId());
        audit.setAction("INCIDENT_RECOVERED");
        audit.setEntityType("INCIDENT");
        audit.setEntityId(String.valueOf(incident.getId()));
        auditLogRepository.save(audit);

        if (clientKey != null) {
            CommandReceiptJpaEntity receipt = new CommandReceiptJpaEntity();
            receipt.setActor(admin);
            receipt.setCommandType("RECOVER_INCIDENT");
            receipt.setClientKey(clientKey);
            receipt.setPayloadHash(payloadHash);
            receipt.setRequest(request);
            receipt.setTask(task);
            receipt.setResponseCode(200);
            receipt.setCompletedAt(now);
            commandReceiptRepository.save(receipt);
        }

        return toDetailDto(incident);
    }

    private IncidentDto toDto(WorkflowIncidentJpaEntity inc) {
        return IncidentDto.builder()
                .id(String.valueOf(inc.getId()))
                .requestId(String.valueOf(inc.getRequest().getId()))
                .revisionId(String.valueOf(inc.getRevision().getId()))
                .incidentType(inc.getIncidentType())
                .status(inc.getStatus())
                .errorCode(inc.getErrorCode())
                .details(inc.getDetails())
                .openedAt(inc.getOpenedAt())
                .closedAt(inc.getClosedAt())
                .build();
    }

    private IncidentDetailDto toDetailDto(WorkflowIncidentJpaEntity inc) {
        Map<String, Object> safeDetails = sanitizeDetails(inc.getDetails());
        String reason = extractReason(safeDetails, inc.getErrorCode(), inc.getIncidentType());
        String safeTrace = buildSafeTrace(inc, safeDetails);

        IncidentDetailDto dto = new IncidentDetailDto();
        dto.setId(String.valueOf(inc.getId()));
        dto.setRequestId(String.valueOf(inc.getRequest().getId()));
        dto.setRequestCode(inc.getRequest().getRequestCode());
        dto.setRequestTitle(inc.getRequest().getTitle());
        dto.setRequestStatus(inc.getRequest().getStatus());
        dto.setRequestVersion(inc.getRequest().getLockVersion());
        dto.setRevisionId(String.valueOf(inc.getRevision().getId()));
        dto.setRevisionNo(inc.getRevision().getRevisionNo());
        dto.setWorkflowName(inc.getWorkflowVersion().getWorkflowDefinition().getName());
        dto.setPinnedWorkflowVersionId(String.valueOf(inc.getWorkflowVersion().getId()));
        dto.setPinnedWorkflowVersionNo(inc.getWorkflowVersion().getVersionNo());
        dto.setStepId(String.valueOf(inc.getStep().getId()));
        dto.setStepName(inc.getStep().getStepName());
        if (inc.getTask() != null) {
            dto.setTaskId(String.valueOf(inc.getTask().getId()));
            dto.setTaskVersion(inc.getTask().getLockVersion());
        }
        dto.setIncidentType(inc.getIncidentType());
        dto.setStatus(inc.getStatus());
        dto.setErrorCode(inc.getErrorCode());
        dto.setReason(reason);
        dto.setSafeTrace(safeTrace);
        dto.setDetails(safeDetails);
        dto.setOpenedAt(inc.getOpenedAt());
        dto.setClosedAt(inc.getClosedAt());
        if (inc.getResolvedBy() != null) {
            dto.setResolvedByName(inc.getResolvedBy().getFullName());
        }
        dto.setResolutionReason(inc.getResolutionReason());
        return dto;
    }

    private Map<String, Object> sanitizeDetails(String rawDetails) {
        if (rawDetails == null || rawDetails.isBlank()) {
            return Collections.emptyMap();
        }
        try {
            Map<String, Object> parsed = objectMapper.readValue(rawDetails, new TypeReference<>() {});
            Map<String, Object> safe = new LinkedHashMap<>();
            for (Map.Entry<String, Object> entry : parsed.entrySet()) {
                String keyLower = entry.getKey() != null ? entry.getKey().toLowerCase(Locale.ROOT) : "";
                if (SENSITIVE_KEYS.contains(keyLower)) {
                    continue;
                }
                Object val = entry.getValue();
                if (val instanceof String s && (s.contains("\n\tat ") || s.contains("java.lang.") || s.contains("org.springframework."))) {
                    safe.put(entry.getKey(), "[Đã ẩn chi tiết kỹ thuật nội bộ]");
                } else {
                    safe.put(entry.getKey(), val);
                }
            }
            return safe;
        } catch (Exception ex) {
            return Map.of("summary", "Thông tin chi tiết sự cố đã được chuẩn hóa an toàn");
        }
    }

    private String extractReason(Map<String, Object> safeDetails, String errorCode, String incidentType) {
        Object msg = safeDetails.get("message");
        if (msg instanceof String s && !s.isBlank()) {
            return s;
        }
        Object reason = safeDetails.get("reason");
        if (reason instanceof String s && !s.isBlank()) {
            return s;
        }
        if ("ROUTING_ERROR".equals(incidentType)) {
            return "Lỗi đánh giá điều kiện chuyển nhánh (" + errorCode + ")";
        }
        return "Không tìm thấy người duyệt hợp lệ cho bước xử lý (" + errorCode + ")";
    }

    private String buildSafeTrace(WorkflowIncidentJpaEntity inc, Map<String, Object> safeDetails) {
        StringBuilder sb = new StringBuilder();
        sb.append("Incident #").append(inc.getId())
          .append(" | Type: ").append(inc.getIncidentType())
          .append(" | Code: ").append(inc.getErrorCode())
          .append(" | WorkflowVersion: v").append(inc.getWorkflowVersion().getVersionNo())
          .append(" (id=").append(inc.getWorkflowVersion().getId()).append(")")
          .append(" | Step: ").append(inc.getStep().getStepName())
          .append(" | Revision: #").append(inc.getRevision().getRevisionNo());
        if (!safeDetails.isEmpty()) {
            sb.append("\nDetails: ").append(safeDetails);
        }
        return sb.toString();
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
