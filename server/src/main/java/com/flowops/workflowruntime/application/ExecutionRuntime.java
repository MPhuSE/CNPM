package com.flowops.workflowruntime.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.infrastructure.persistence.*;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.workflowconfig.api.dto.ExecutionGraph;
import com.flowops.workflowconfig.api.dto.ExecutionGraph.*;
import com.flowops.workflowconfig.application.WorkflowValidationException;
import com.flowops.workflowconfig.application.WorkflowValidator;
import com.flowops.workflowconfig.infrastructure.persistence.*;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;

/** Called inside the owning transaction, with the request locked before its tasks. */
@Service
public class ExecutionRuntime {
    public record WorkCompletion(List<String> completedItems, JsonNode input, JsonNode output) {}
    public record WorkItem(int number, String label, boolean complete) {}
    public record ActiveStep(String id, String stepKey, String name, String kind, Instant dueAt, String childRequestId) {}
    public record WorkResult(String label, JsonNode value) {}
    public record RunStep(String key, String name, String kind, String status, List<String> next, Integer x, Integer y,
                          List<WorkResult> results) {}

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final WorkflowValidator forms;
    private final RuleEvaluator rules;
    private final AssignmentResolver assignments;
    private final WorkflowTaskWriter writer;
    private final WorkflowEngine legacy;
    private final SpringDataWorkflowStepRepository steps;
    private final SpringDataWorkflowVersionRepository versions;
    private final SpringDataRequestRepository requests;
    private final SpringDataRequestRevisionRepository revisions;
    private final SpringDataTaskRepository tasks;
    private final SpringDataUserRepository users;
    private final SpringDataIncidentRepository incidents;

    public ExecutionRuntime(JdbcTemplate jdbc, ObjectMapper mapper, WorkflowValidator forms, RuleEvaluator rules,
                            AssignmentResolver assignments, WorkflowTaskWriter writer, WorkflowEngine legacy,
                            SpringDataWorkflowStepRepository steps, SpringDataWorkflowVersionRepository versions,
                            SpringDataRequestRepository requests, SpringDataRequestRevisionRepository revisions,
                            SpringDataTaskRepository tasks, SpringDataUserRepository users,
                            SpringDataIncidentRepository incidents) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.forms = forms;
        this.rules = rules;
        this.assignments = assignments;
        this.writer = writer;
        this.legacy = legacy;
        this.steps = steps;
        this.versions = versions;
        this.requests = requests;
        this.revisions = revisions;
        this.tasks = tasks;
        this.users = users;
        this.incidents = incidents;
    }

    public TaskJpaEntity start(RequestJpaEntity request, RequestRevisionJpaEntity revision, Instant now) {
        var graph = graph(request);
        var opened = new ArrayList<TaskJpaEntity>();
        enter(request, revision, graph, request.getWorkflowVersion().getStartStep().getStepKey(), null, now, opened);
        finishIfReady(request, revision, now);
        return opened.isEmpty() ? null : opened.getFirst();
    }

    public Node node(TaskJpaEntity task) {
        return graph(task.getRequest()).nodes().get(task.getWorkflowStep().getStepKey());
    }

    public List<WorkItem> workItems(TaskJpaEntity task) {
        return jdbc.query("""
                SELECT item_no, label, completed_at IS NOT NULL FROM workflow_work_items
                WHERE activation_id = ? ORDER BY item_no
                """, (rs, row) -> new WorkItem(rs.getInt(1), rs.getString(2), rs.getBoolean(3)), task.getActivationId());
    }

    public JsonNode stageInput(TaskJpaEntity task) {
        return read(jdbc.queryForObject("SELECT input::text FROM workflow_activations WHERE id = ?",
                String.class, task.getActivationId()));
    }

    public void setWorkItem(TaskJpaEntity task, int number, boolean complete, long actor) {
        if (task.getActivationId() == null || node(task).kind() != Kind.WORK)
            throw new BusinessRuleException("INVALID_WORK_ACTION", "Only work steps have work items");
        int updated = jdbc.update("""
                UPDATE workflow_work_items SET completed_at = CASE WHEN ? THEN NOW() ELSE NULL END,
                  completed_by = CASE WHEN ? THEN ? ELSE NULL END
                WHERE activation_id = ? AND item_no = ?
                """, complete, complete, actor, task.getActivationId(), number);
        if (updated == 0) throw new com.flowops.shared.domain.EntityNotFoundException("Work item", number);
        record(task.getRequest(), task.getRevision(), task.getWorkflowStep().getStepKey(),
                complete ? "WORK_ITEM_COMPLETED" : "WORK_ITEM_REOPENED");
    }

    public void validateWork(TaskJpaEntity task, WorkCompletion work) {
        var node = node(task);
        if (node.kind() != Kind.WORK || work == null || work.completedItems() == null
                || work.completedItems().size() != node.checks().size()
                || !new HashSet<>(work.completedItems()).equals(new HashSet<>(node.checks()))
                || workItems(task).stream().anyMatch(item -> !item.complete()))
            throw new BusinessRuleException("CHECKLIST_INCOMPLETE", "Complete the configured checklist first");
        var output = work.output() == null ? mapper.createObjectNode() : work.output();
        var schema = node.outputSchema() == null ? read("{\"fields\":[]}") : node.outputSchema();
        var errors = forms.validateFormData(schema, output, true);
        if (!errors.isEmpty()) throw new WorkflowValidationException(errors);
        var inputSchema = node.inputSchema() == null ? read("{\"fields\":[]}") : node.inputSchema();
        errors = forms.validateFormData(inputSchema, work.input() == null ? mapper.createObjectNode() : work.input(), true);
        if (!errors.isEmpty()) throw new WorkflowValidationException(errors);
    }

    public void advance(TaskJpaEntity task, WorkCompletion work, Instant now) {
        var request = task.getRequest();
        var revision = task.getRevision();
        var graph = graph(request);
        var key = task.getWorkflowStep().getStepKey();
        var node = graph.nodes().get(key);
        tasks.flush();
        if (node.approvalMode() == ApprovalMode.SEQUENTIAL
                && task.getApprovalSlot() + 1 < node.approvers().size()) {
            openSlot(request, revision, task.getWorkflowStep(), node, task.getActivationId(),
                    task.getApprovalSlot() + 1, now);
            return;
        }
        if (node.approvalMode() == ApprovalMode.ALL && tasks.existsByActivationIdAndStatus(task.getActivationId(), TaskStatus.PENDING))
            return;
        if (node.approvalMode() == ApprovalMode.ANY)
            cancelTasks(tasks.findByActivationIdAndStatus(task.getActivationId(), TaskStatus.PENDING), now);

        JsonNode output = work == null ? null : mapper.valueToTree(work);
        if (work != null && work.input() != null)
            jdbc.update("UPDATE workflow_activations SET input = ?::jsonb WHERE id = ?", work.input().toString(), task.getActivationId());
        completeNode(request, revision, graph, key, task.getActivationId(), output, now, new ArrayList<>());
        finishIfReady(request, revision, now);
    }

    public List<ActiveStep> activeSteps(RequestJpaEntity request) {
        if (request.getWorkflowVersion().getModelVersion() == 1 || request.getCurrentRevision() == null) return List.of();
        var graph = graph(request);
        return jdbc.query("""
                SELECT a.id, a.step_key, s.step_name, a.due_at, a.child_request_id
                FROM workflow_activations a JOIN workflow_steps s
                    ON s.workflow_version_id = ? AND s.step_key = a.step_key
                WHERE a.revision_id = ? AND a.status = 'ACTIVE' ORDER BY a.id
                """, (rs, index) -> new ActiveStep(rs.getString(1), rs.getString(2), rs.getString(3),
                graph.nodes().get(rs.getString(2)).kind().name(),
                rs.getTimestamp(4) == null ? null : rs.getTimestamp(4).toInstant(), rs.getString(5)),
                request.getWorkflowVersion().getId(), request.getCurrentRevision().getId());
    }

    public List<RunStep> runSteps(RequestJpaEntity request) {
        if (request.getWorkflowVersion().getModelVersion() == 1 || request.getCurrentRevision() == null) return List.of();
        var graph = graph(request);
        return jdbc.query("""
                SELECT s.step_key, s.step_name, COALESCE(a.status, 'NOT_STARTED'), a.output
                FROM workflow_steps s LEFT JOIN workflow_activations a
                    ON a.step_key = s.step_key AND a.revision_id = ?
                WHERE s.workflow_version_id = ? ORDER BY s.display_order
                """, (rs, row) -> {
                    var key = rs.getString(1);
                    var node = graph.nodes().get(key);
                    return new RunStep(key, rs.getString(2), node.kind().name(), rs.getString(3),
                            node.outgoing().stream().map(Edge::to).toList(), node.x(), node.y(),
                            workResults(node, rs.getString(4)));
                }, request.getCurrentRevision().getId(), request.getWorkflowVersion().getId());
    }

    private List<WorkResult> workResults(Node node, String stored) {
        if (node.kind() != Kind.WORK || node.outputSchema() == null || stored == null) return List.of();
        var output = read(stored).path("output");
        List<WorkResult> results = new ArrayList<>();
        node.outputSchema().path("fields").forEach(field -> {
            var value = output.path(field.path("key").asText());
            if (!value.isMissingNode() && !value.isNull()) results.add(new WorkResult(field.path("label").asText(), value));
        });
        return results;
    }

    public void cancel(RequestJpaEntity request, Instant now) {
        var childIds = jdbc.queryForList("""
                SELECT child_request_id FROM workflow_activations
                WHERE request_id = ? AND status = 'ACTIVE' AND child_request_id IS NOT NULL ORDER BY child_request_id
                """, Long.class, request.getId());
        cancelTasks(tasks.lockAllPendingByRequestId(request.getId()), now);
        jdbc.update("""
                UPDATE workflow_activations SET status = 'CANCELLED', completed_at = ?
                WHERE request_id = ? AND status = 'ACTIVE'
                """, Timestamp.from(now), request.getId());
        for (long childId : childIds) {
            var child = requests.lockById(childId).orElseThrow();
            if (child.getStatus() != RequestStatus.PENDING && child.getStatus() != RequestStatus.RETURNED) continue;
            cancel(child, now);
            child.setStatus(RequestStatus.CANCELLED);
            child.setCompletedAt(now);
            child.setCancelReason("Hồ sơ cha đã dừng lần chạy này");
            incidents.findAllByRequestIdAndStatus(childId, "OPEN").forEach(incident -> {
                incident.setStatus("CLOSED_CANCELLED");
                incident.setClosedAt(now);
            });
            record(child, child.getCurrentRevision(), child.getCurrentStep().getStepKey(), "CANCELLED");
        }
    }

    private void cancelTasks(List<TaskJpaEntity> pending, Instant now) {
        for (var task : pending) {
            task.setStatus(TaskStatus.CANCELLED);
            task.setCompletedAt(now);
            incidents.findAllByRequestIdAndStatus(task.getRequest().getId(), "OPEN").stream()
                    .filter(incident -> incident.getTask() != null && incident.getTask().getId().equals(task.getId()))
                    .forEach(incident -> {
                        incident.setStatus("CLOSED_CANCELLED");
                        incident.setClosedAt(now);
                    });
        }
    }

    private void enter(RequestJpaEntity request, RequestRevisionJpaEntity revision, ExecutionGraph graph,
                       String key, String predecessor, Instant now, List<TaskJpaEntity> opened) {
        Node node = graph.nodes().get(key);
        if (node.kind() == Kind.JOIN) {
            jdbc.update("""
                    INSERT INTO workflow_join_arrivals (revision_id, join_key, predecessor_key) VALUES(?, ?, ?)
                    ON CONFLICT DO NOTHING
                    """, revision.getId(), key, predecessor);
            int expected = graph.nodes().values().stream().filter(fork -> fork.kind() == Kind.FORK && key.equals(fork.joinKey()))
                    .findFirst().orElseThrow().outgoing().size();
            Long arrived = jdbc.queryForObject("""
                    SELECT count(*) FROM workflow_join_arrivals WHERE revision_id = ? AND join_key = ?
                    """, Long.class, revision.getId(), key);
            if (arrived < expected) return;
        }
        JsonNode input = node.kind() == Kind.WORK ? project(node.inputSchema(), read(revision.getFormData()))
                : mapper.createObjectNode();
        var dueAt = node.kind() == Kind.WAIT ? Timestamp.from(now.plusSeconds(node.waitSeconds())) : null;
        var ids = jdbc.queryForList("""
                INSERT INTO workflow_activations(request_id, revision_id, step_key, status, input, due_at)
                VALUES(?, ?, ?, 'ACTIVE', ?::jsonb, ?) ON CONFLICT DO NOTHING RETURNING id
                """, Long.class, request.getId(), revision.getId(), key, input.toString(), dueAt);
        if (ids.isEmpty()) return;
        long activation = ids.getFirst();
        record(request, revision, key, "STEP_STARTED");
        for (int index = 0; index < node.items().size(); index++)
            jdbc.update("INSERT INTO workflow_work_items (activation_id, item_no, label) VALUES (?, ?, ?)",
                    activation, index + 1, node.items().get(index));
        switch (node.kind()) {
            case APPROVAL, WORK -> {
                var step = steps.findByWorkflowVersionIdAndStepKey(request.getWorkflowVersion().getId(), key).orElseThrow();
                int slots = node.approvers().isEmpty() || node.approvalMode() == ApprovalMode.SEQUENTIAL
                        ? 1 : node.approvers().size();
                for (int slot = 0; slot < slots; slot++)
                    opened.add(openSlot(request, revision, step, node, activation, slot, now));
            }
            case WAIT -> { }
            case CHILD -> {
                long child = launchChild(request, revision, node.childVersionId(), now);
                jdbc.update("UPDATE workflow_activations SET child_request_id = ? WHERE id = ?", child, activation);
            }
            default -> completeNode(request, revision, graph, key, activation, null, now, opened);
        }
    }

    private TaskJpaEntity openSlot(RequestJpaEntity request, RequestRevisionJpaEntity revision, WorkflowStepJpaEntity step,
                                   Node node, long activation, int slot, Instant now) {
        var routing = RoutingResult.builder().nextStep(step).build();
        if (node.approvers().isEmpty()) {
            assignments.resolveAssignment(step, request, routing);
        } else {
            var candidate = users.findById(node.approvers().get(slot)).orElse(null);
            boolean eligible = assignments.isEligible(candidate, request);
            routing.setAssignee(eligible ? candidate : null);
            routing.setAssignmentState(eligible ? AssignmentState.ASSIGNED : AssignmentState.NEEDS_ASSIGNMENT);
        }
        return writer.openTask(request, revision, routing, UUID.randomUUID(), now, activation, slot);
    }

    private void completeNode(RequestJpaEntity request, RequestRevisionJpaEntity revision, ExecutionGraph graph,
                              String key, long activation, JsonNode output, Instant now, List<TaskJpaEntity> opened) {
        int updated = jdbc.update("""
                UPDATE workflow_activations SET status = 'DONE', completed_at = ?, output = ?::jsonb
                WHERE id = ? AND status = 'ACTIVE'
                """, Timestamp.from(now), output == null ? null : output.toString(), activation);
        if (updated == 0) throw new ConcurrencyConflictException("STEP_STALE", "Workflow step has already completed");
        record(request, revision, key, "STEP_COMPLETED");
        var node = graph.nodes().get(key);
        var edges = node.outgoing();
        if (node.kind() == Kind.CONDITION) {
            edges = edges.stream().filter(edge -> edge.isDefault() || rules.evaluate(edge.when().toString(),
                    revision.getFormData(), request.getWorkflowVersion().getFormSchema())).limit(1).toList();
        }
        for (var edge : edges) enter(request, revision, graph, edge.to(), key, now, opened);
    }

    private long launchChild(RequestJpaEntity parent, RequestRevisionJpaEntity parentRevision, long versionId, Instant now) {
        var version = versions.findById(versionId).orElseThrow();
        var form = project(read(version.getFormSchema()), read(parentRevision.getFormData()));
        return launchSubmitted(version, parent.getRequester(), parent.getTitle(), form, parent, now).getId();
    }

    RequestJpaEntity launchSubmitted(WorkflowVersionJpaEntity version, UserJpaEntity requester, String title,
                                     JsonNode form, RequestJpaEntity source, Instant now) {
        var errors = forms.validateFormData(read(version.getFormSchema()), form, true);
        if (!errors.isEmpty()) throw new WorkflowValidationException(errors);
        var child = new RequestJpaEntity();
        child.setRequester(requester);
        child.setWorkflowVersion(version);
        child.setTitle(title);
        if (source != null) {
            child.setSourceDepartment(source.getSourceDepartment());
            child.setSourceDepartmentManager(source.getSourceDepartmentManager());
            child.setSourceManager(source.getSourceManager());
            child.setSourceContext(source.getSourceContext());
        } else {
            var department = requester.getDepartment();
            child.setSourceDepartment(department);
            child.setSourceDepartmentManager(department == null ? null : department.getManager());
            child.setSourceManager(requester.getManager());
            var context = mapper.createObjectNode();
            context.put("departmentId", department == null ? null : department.getId().toString());
            context.put("departmentManagerId", child.getSourceDepartmentManager() == null ? null : child.getSourceDepartmentManager().getId().toString());
            context.put("managerId", child.getSourceManager() == null ? null : child.getSourceManager().getId().toString());
            child.setSourceContext(context.toString());
        }
        child.setCurrentStep(version.getStartStep());
        child.setStatus(RequestStatus.PENDING);
        child.setFirstSubmittedAt(now);
        child.setLastSubmittedAt(now);
        child = requests.saveAndFlush(child);
        child.setRequestCode(String.format(Locale.ROOT, "REQ-%d-%06d", now.atZone(ZoneOffset.UTC).getYear(), child.getId()));
        var revision = new RequestRevisionJpaEntity();
        revision.setRequest(child);
        revision.setRevisionNo(1);
        revision.setFormData(form.toString());
        revision.setChangedFields("[]");
        revision.setRestartRequired(true);
        revision.setResumeStep(version.getStartStep());
        revision.setSubmittedAt(now);
        revision.setSubmittedBy(requester);
        revision = revisions.saveAndFlush(revision);
        child.setCurrentRevision(revision);
        record(child, revision, version.getStartStep().getStepKey(), "SUBMITTED", source == null ? requester.getId() : null);
        if (version.getModelVersion() == 2) {
            start(child, revision, now);
        } else {
            var routing = legacy.start(child, version.getStartStep());
            if (routing.isRoutingError()) throw new BusinessRuleException("ROUTING_ERROR", routing.getErrorMessage());
            writer.openTask(child, revision, routing, UUID.randomUUID(), now);
        }
        return child;
    }

    public void resume(RequestJpaEntity request, long activation, String key, Instant now) {
        var revision = request.getCurrentRevision();
        completeNode(request, revision, graph(request), key, activation, null, now, new ArrayList<>());
        finishIfReady(request, revision, now);
    }

    public void retryFailedChild(RequestJpaEntity request, String key, Instant now) {
        var revision = request.getCurrentRevision();
        var ids = jdbc.queryForList("""
                SELECT a.id FROM workflow_activations a JOIN requests child ON child.id = a.child_request_id
                WHERE a.revision_id = ? AND a.step_key = ? AND a.status = 'ACTIVE'
                AND child.status IN ('CANCELLED', 'REJECTED')
                """, Long.class, revision.getId(), key);
        if (ids.isEmpty()) throw new ConcurrencyConflictException("CHILD_STALE", "Child workflow state has changed");
        var node = graph(request).nodes().get(key);
        var child = launchChild(request, revision, node.childVersionId(), now);
        jdbc.update("UPDATE workflow_activations SET child_request_id = ? WHERE id = ?", child, ids.getFirst());
        record(request, revision, key, "CHILD_RESTARTED");
    }

    private void finishIfReady(RequestJpaEntity request, RequestRevisionJpaEntity revision, Instant now) {
        Long count = jdbc.queryForObject("""
                SELECT count(*) FROM workflow_activations WHERE revision_id = ? AND status = 'ACTIVE'
                """, Long.class, revision.getId());
        if (count == 0) {
            request.setStatus(RequestStatus.APPROVED);
            request.setCompletedAt(now);
            record(request, revision, request.getCurrentStep().getStepKey(), "WORKFLOW_COMPLETED");
        }
    }

    private JsonNode project(JsonNode schema, JsonNode data) {
        var result = mapper.createObjectNode();
        if (schema != null) schema.path("fields").forEach(field -> {
            String key = field.path("key").asText();
            if (data.has(key)) result.set(key, data.get(key));
        });
        return result;
    }

    private ExecutionGraph graph(RequestJpaEntity request) {
        return mapper.convertValue(read(request.getWorkflowVersion().getGraph()), ExecutionGraph.class);
    }

    private JsonNode read(String json) {
        try {
            return mapper.readTree(json);
        } catch (com.fasterxml.jackson.core.JsonProcessingException error) {
            throw new IllegalStateException("Invalid persisted workflow JSON", error);
        }
    }

    private void record(RequestJpaEntity request, RequestRevisionJpaEntity revision, String key, String action) {
        record(request, revision, key, action, null);
    }

    private void record(RequestJpaEntity request, RequestRevisionJpaEntity revision, String key, String action, Long actorId) {
        UUID event = UUID.randomUUID();
        String details = mapper.createObjectNode().put("stepKey", key).toString();
        jdbc.update("""
                INSERT INTO request_events (event_key, request_id, revision_id, actor_id, event_type, details)
                VALUES (?, ?, ?, ?, ?, ?::jsonb)
                """, event, request.getId(), revision.getId(), actorId, action, details);
        jdbc.update("""
                INSERT INTO audit_logs (event_key, request_id, revision_id, actor_id, action, entity_type, entity_id, details)
                VALUES (?, ?, ?, ?, ?, 'REQUEST', ?, ?::jsonb)
                """, event, request.getId(), revision.getId(), actorId, action, request.getId().toString(), details);
        if ("WORKFLOW_COMPLETED".equals(action)) jdbc.update("""
                INSERT INTO notifications (event_key, user_id, notification_type, request_id, title)
                SELECT ?, recipient.user_id, 'REQUEST_APPROVED', ?, 'Hồ sơ đã hoàn thành'
                FROM (SELECT ?::bigint AS user_id UNION SELECT user_id FROM request_followers WHERE request_id = ?) recipient
                JOIN users u ON u.id = recipient.user_id AND u.is_active
                """, event, request.getId(), request.getRequester().getId(), request.getId());
    }
}
