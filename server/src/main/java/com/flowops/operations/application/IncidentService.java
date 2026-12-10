package com.flowops.operations.application;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.identity.domain.RoleCode;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.operations.api.dto.IncidentDetailDto;
import com.flowops.operations.api.dto.IncidentDto;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.workflowconfig.domain.TargetType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
public class IncidentService {

    private static final Set<String> SENSITIVE_KEYS = Set.of(
            "stacktrace", "stack_trace", "exception", "throwable", "sql", "query", "cause", "class", "classname"
    );

    private final SpringDataIncidentRepository incidentRepository;
    private final SpringDataUserRepository userRepository;
    private final ObjectMapper objectMapper;

    public IncidentService(SpringDataIncidentRepository incidentRepository, SpringDataUserRepository userRepository,
                           ObjectMapper objectMapper) {
        this.incidentRepository = incidentRepository;
        this.userRepository = userRepository;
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

}
