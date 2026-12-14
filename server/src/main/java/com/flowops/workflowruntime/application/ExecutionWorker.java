package com.flowops.workflowruntime.application;

import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowStepRepository;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.UUID;

@Component
public class ExecutionWorker {
    private record Ready(long requestId, long revisionId, long activationId, String key, String childStatus) {}

    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;
    private final OrganizationPolicyLock lock;
    private final SpringDataRequestRepository requests;
    private final SpringDataWorkflowStepRepository steps;
    private final SpringDataIncidentRepository incidents;
    private final ExecutionRuntime execution;

    public ExecutionWorker(JdbcTemplate jdbc, PlatformTransactionManager manager, OrganizationPolicyLock lock,
                           SpringDataRequestRepository requests, SpringDataWorkflowStepRepository steps,
                           SpringDataIncidentRepository incidents, ExecutionRuntime execution) {
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(manager);
        this.lock = lock;
        this.requests = requests;
        this.steps = steps;
        this.incidents = incidents;
        this.execution = execution;
    }

    @Scheduled(fixedDelayString = "${flowops.workflow.worker-delay-ms:1000}")
    public void processReadySteps() {
        var candidates = jdbc.query("""
                SELECT a.request_id, a.revision_id, a.id, a.step_key, child.status
                FROM workflow_activations a JOIN requests parent ON parent.id = a.request_id
                LEFT JOIN requests child ON child.id = a.child_request_id
                WHERE a.status = 'ACTIVE' AND parent.status = 'PENDING' AND parent.current_revision_id = a.revision_id
                AND (a.due_at <= NOW() OR child.status IN ('APPROVED', 'REJECTED', 'CANCELLED'))
                AND NOT EXISTS (SELECT 1 FROM workflow_incidents i
                    WHERE i.request_id = parent.id AND i.status = 'OPEN' AND i.incident_type = 'ROUTING_ERROR')
                ORDER BY a.id LIMIT 30
                """, (rs, row) -> new Ready(rs.getLong(1), rs.getLong(2), rs.getLong(3), rs.getString(4), rs.getString(5)));
        for (var candidate : candidates) {
            try {
                transaction.executeWithoutResult(status -> resume(candidate, null));
            } catch (RuntimeException error) {
                LoggerFactory.getLogger(ExecutionWorker.class).error("Could not resume workflow step {}", candidate.activationId(), error);
                transaction.executeWithoutResult(status -> resume(candidate, "STEP_RESUME_FAILED"));
            }
        }
    }

    private void resume(Ready ready, String failure) {
        lock.lockShared();
        var request = requests.lockById(ready.requestId()).orElseThrow();
        if (request.getStatus() != RequestStatus.PENDING || request.getCurrentRevision().getId() != ready.revisionId()
                || incidents.existsByRequestIdAndIncidentTypeAndStatus(ready.requestId(), "ROUTING_ERROR", "OPEN")
                || !Boolean.TRUE.equals(jdbc.queryForObject(
                    "SELECT EXISTS(SELECT 1 FROM workflow_activations WHERE id = ? AND status = 'ACTIVE')",
                    Boolean.class, ready.activationId()))) return;
        if (failure == null && (ready.childStatus() == null || "APPROVED".equals(ready.childStatus()))) {
            execution.resume(request, ready.activationId(), ready.key(), Instant.now());
            return;
        }
        var incident = new WorkflowIncidentJpaEntity();
        incident.setRequest(request);
        incident.setRevision(request.getCurrentRevision());
        incident.setWorkflowVersion(request.getWorkflowVersion());
        incident.setStep(steps.findByWorkflowVersionIdAndStepKey(request.getWorkflowVersion().getId(), ready.key()).orElseThrow());
        incident.setIncidentType("ROUTING_ERROR");
        UUID event = UUID.randomUUID();
        incident.setOperationKey(event);
        incident.setErrorCode(failure == null ? "CHILD_DID_NOT_COMPLETE" : failure);
        incidents.save(incident);
        jdbc.update("""
                INSERT INTO request_events(event_key, request_id, revision_id, event_type, reason)
                VALUES (?, ?, ?, 'ROUTING_ERROR', ?)
                """, event, ready.requestId(), ready.revisionId(), incident.getErrorCode());
        jdbc.update("""
                INSERT INTO audit_logs(event_key, request_id, revision_id, action, entity_type, entity_id)
                VALUES (?, ?, ?, 'ROUTING_ERROR', 'ACTIVATION', ?)
                """, event, ready.requestId(), ready.revisionId(), Long.toString(ready.activationId()));
        jdbc.update("""
                INSERT INTO notifications(event_key, user_id, notification_type, request_id, title)
                SELECT ?, u.id, 'ROUTING_ERROR', ?, 'Hồ sơ gặp sự cố điều phối'
                FROM users u JOIN user_roles ur ON u.id = ur.user_id JOIN roles r ON r.id = ur.role_id
                WHERE u.is_active AND r.code = 'ROLE_ADMIN'
                """, event, ready.requestId());
    }
}
