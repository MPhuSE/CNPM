package com.flowops.workflowruntime.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.identity.domain.RoleCode;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.operations.application.CommandReceipts;
import com.flowops.organization.application.ContextualAuthorizationPolicy;
import com.flowops.requests.application.RequestService;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.workflowconfig.application.WorkflowValidationException;
import com.flowops.workflowconfig.domain.VersionStatus;
import com.flowops.workflowconfig.domain.WorkflowKind;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowDefinitionRepository;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowVersionRepository;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.UUID;

@Service
public class WorkflowHandoffs {
    public record StartCommand(@NotNull Long workflowVersionId, @NotBlank @Size(max = 250) String title,
                               @NotNull JsonNode formData) {}
    public record Started(String id) {}
    public record Handoff(String sourceRequestId, String sourceTitle, String targetRequestId, String targetTitle,
                          String targetStatus, String status, String errorCode, Instant updatedAt) {}

    private static final Logger log = LoggerFactory.getLogger(WorkflowHandoffs.class);
    private static final String HISTORY = """
            SELECT h.source_request_id, source.title, h.target_request_id, target.title, target.status,
                   h.status, h.error_code, h.updated_at
            FROM workflow_handoffs h JOIN requests source ON source.id = h.source_request_id
            LEFT JOIN requests target ON target.id = h.target_request_id
            """;
    private static final RowMapper<Handoff> HISTORY_ROW = (rs, row) -> new Handoff(rs.getString(1), rs.getString(2),
            rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7), rs.getTimestamp(8).toInstant());

    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;
    private final ObjectMapper mapper;
    private final OrganizationPolicyLock policyLock;
    private final ContextualAuthorizationPolicy authorization;
    private final RequestService requestService;
    private final SpringDataRequestRepository requests;
    private final SpringDataWorkflowVersionRepository versions;
    private final SpringDataWorkflowDefinitionRepository definitions;
    private final SpringDataUserRepository users;
    private final CommandReceipts receipts;
    private final ExecutionRuntime execution;
    private final boolean workerEnabled;

    public WorkflowHandoffs(JdbcTemplate jdbc, PlatformTransactionManager manager, ObjectMapper mapper,
                            OrganizationPolicyLock policyLock, ContextualAuthorizationPolicy authorization,
                            RequestService requestService, SpringDataRequestRepository requests,
                            SpringDataWorkflowVersionRepository versions, SpringDataWorkflowDefinitionRepository definitions,
                            SpringDataUserRepository users, CommandReceipts receipts, ExecutionRuntime execution,
                            @Value("${flowops.workflow.handoff-worker-enabled:true}") boolean workerEnabled) {
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(manager);
        this.mapper = mapper;
        this.policyLock = policyLock;
        this.authorization = authorization;
        this.requestService = requestService;
        this.requests = requests;
        this.versions = versions;
        this.definitions = definitions;
        this.users = users;
        this.receipts = receipts;
        this.execution = execution;
        this.workerEnabled = workerEnabled;
    }

    @Transactional
    public Started start(StartCommand command, long actor, UUID key) {
        requireAdmin(authorization.lockForCommand(actor));
        var receipt = receipts.begin(actor, "START_WORKFLOW", key, command);
        if (receipt.replay()) return receipts.response(receipt, Started.class);
        var version = versions.findById(command.workflowVersionId())
                .orElseThrow(() -> new EntityNotFoundException("Phiên bản Workflow", command.workflowVersionId()));
        var definition = definitions.lockForRequestUse(version.getWorkflowDefinition().getId()).orElseThrow();
        // Re-read status after the definition lock, since publishing also locks the definition first.
        var status = jdbc.queryForObject("SELECT status FROM workflow_versions WHERE id = ?",
                String.class, version.getId());
        if (definition.getKind() != WorkflowKind.WORKFLOW || !definition.getIsActive()
                || !VersionStatus.PUBLISHED.name().equals(status)) {
            throw new BusinessRuleException("WORKFLOW_VERSION_CLOSED", "Chọn mẫu Workflow đang phát hành");
        }
        var request = execution.launchSubmitted(version, users.getReferenceById(actor), command.title().strip(),
                command.formData(), null, Instant.now());
        var result = new Started(request.getId().toString());
        receipts.complete(receipt, request, null, 201, result);
        return result;
    }

    @Transactional(readOnly = true)
    public PageResponse<Handoff> history(long actor, int page, int size) {
        requireAdmin(authorization.currentActor(actor));
        int safePage = Math.max(0, page);
        int safeSize = Math.clamp(size, 1, 100);
        var items = jdbc.query(HISTORY + " ORDER BY h.created_at DESC, h.source_request_id DESC LIMIT ? OFFSET ?",
                HISTORY_ROW, safeSize, (long) safePage * safeSize);
        var total = jdbc.queryForObject("SELECT count(*) FROM workflow_handoffs", Long.class);
        return PageResponse.of(items, safePage, safeSize, total);
    }

    @Transactional(readOnly = true)
    public Handoff forRequest(long id, long actor) {
        requestService.getReadableRequest(id, actor);
        var rows = jdbc.query(HISTORY + " WHERE h.source_request_id = ? OR h.target_request_id = ?", HISTORY_ROW, id, id);
        if (rows.isEmpty()) return null;
        var row = rows.getFirst();
        if (row.sourceRequestId().equals(Long.toString(id))) {
            if (row.targetRequestId() == null || requestService.canReadLinkedRequest(Long.valueOf(row.targetRequestId()), actor)) return row;
            return new Handoff(row.sourceRequestId(), row.sourceTitle(), null, null, null, row.status(), row.errorCode(), row.updatedAt());
        }
        if (requestService.canReadLinkedRequest(Long.valueOf(row.sourceRequestId()), actor)) return row;
        return null;
    }

    @Transactional
    public void retry(long sourceId, long actor) {
        requireAdmin(authorization.lockForCommand(actor));
        if (jdbc.update("""
                UPDATE workflow_handoffs SET status = 'PENDING', error_code = NULL, updated_at = NOW()
                WHERE source_request_id = ? AND status = 'FAILED'
                """, sourceId) == 0) {
            throw new BusinessRuleException("HANDOFF_NOT_FAILED", "Chỉ chạy lại được bàn giao đã lỗi");
        }
    }

    @Scheduled(fixedDelayString = "${flowops.workflow.handoff-delay-ms:1000}")
    public void processPending() {
        if (workerEnabled) processBatch();
    }

    public void processBatch() {
        var ids = jdbc.queryForList("""
                SELECT source_request_id FROM workflow_handoffs
                WHERE status = 'PENDING' ORDER BY created_at, source_request_id LIMIT 30
                """, Long.class);
        for (long id : ids) {
            try {
                transaction.executeWithoutResult(tx -> deliver(id));
            } catch (RuntimeException failure) {
                String code = failure instanceof WorkflowValidationException ? "MAPPED_FORM_INVALID"
                        : failure instanceof BusinessRuleException rule ? rule.getCode() : "HANDOFF_FAILED";
                log.warn("Workflow handoff {} failed ({})", id, code);
                jdbc.update("""
                        UPDATE workflow_handoffs SET status = 'FAILED', error_code = ?, updated_at = NOW()
                        WHERE source_request_id = ? AND status = 'PENDING'
                        """, code, id);
            }
        }
    }

    private void deliver(long sourceId) {
        policyLock.lockShared();
        var revisionIds = jdbc.queryForList("""
                SELECT source_revision_id FROM workflow_handoffs
                WHERE source_request_id = ? AND status = 'PENDING' FOR UPDATE SKIP LOCKED
                """, Long.class, sourceId);
        if (revisionIds.isEmpty()) return;
        var source = requests.findById(sourceId).orElseThrow();
        var revision = source.getCurrentRevision();
        if (!revision.getId().equals(revisionIds.getFirst())) {
            throw new BusinessRuleException("HANDOFF_REVISION_CHANGED", "Phiên bản đề xuất đã thay đổi");
        }
        var config = source.getWorkflowVersion();
        var target = versions.findById(config.getHandoffTargetVersionId()).orElseThrow();
        var definition = definitions.lockForRequestUse(target.getWorkflowDefinition().getId()).orElseThrow();
        if (!definition.getIsActive()) {
            throw new BusinessRuleException("WORKFLOW_DISABLED", "Mẫu Workflow đã tắt");
        }
        var original = read(revision.getFormData());
        var mapped = mapper.createObjectNode();
        read(config.getHandoffFieldMapping()).fields().forEachRemaining(field -> {
            var value = original.get(field.getValue().asText());
            if (value != null) mapped.set(field.getKey(), value);
        });
        var result = execution.launchSubmitted(target, source.getRequester(), source.getTitle(), mapped, source,
                Instant.now(), true);
        jdbc.update("""
                UPDATE workflow_handoffs SET status = 'DONE', target_request_id = ?, updated_at = NOW()
                WHERE source_request_id = ?
                """, result.getId(), sourceId);
    }

    private JsonNode read(String json) {
        try {
            return mapper.readTree(json);
        } catch (com.fasterxml.jackson.core.JsonProcessingException error) {
            throw new IllegalStateException("Invalid stored handoff JSON", error);
        }
    }

    private void requireAdmin(ContextualAuthorizationPolicy.Actor actor) {
        if (!actor.has(RoleCode.ROLE_ADMIN)) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Tác vụ này dành cho quản trị viên");
        }
    }
}
