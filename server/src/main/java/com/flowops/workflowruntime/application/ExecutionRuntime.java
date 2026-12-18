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
    public record WorkItem(int number, String label, boolean complete, String assigneeId, String assigneeName) {}
    public record ActiveStep(String id, String stepKey, String name, String kind, Instant dueAt, String childRequestId) {}
    public record WorkResult(String label, JsonNode value) {}
    public record StageAttempt(String stepKey, String stepName, int attempt, String status, Instant startedAt,
                               Instant completedAt, Instant dueAt, List<WorkResult> results) {}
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

    public boolean supportsAmendmentResume(RequestJpaEntity request) {
        return graph(request).nodes().values().stream().allMatch(node ->
                (node.kind() == Kind.APPROVAL || node.kind() == Kind.END)
                        && node.outgoing().size() <= 1 && node.approvers().size() <= 1);
    }

    public boolean hasAmendmentCheckpoint(RequestRevisionJpaEntity revision) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM workflow_amendment_checkpoints WHERE revision_id = ?)
                """, Boolean.class, revision.getId()));
    }

    public void suspendForAmendment(TaskJpaEntity returningTask, Instant now) {
        var request = returningTask.getRequest();
        long revisionId = returningTask.getRevision().getId();
        tasks.flush();
        jdbc.update("INSERT INTO workflow_amendment_checkpoints VALUES (?, ?)", revisionId, returningTask.getId());
        jdbc.update("""
                INSERT INTO workflow_amendment_activations
                SELECT revision_id, id FROM workflow_activations WHERE revision_id = ? AND status = 'ACTIVE'
                """, revisionId);
        jdbc.update("""
                INSERT INTO workflow_amendment_tasks
                SELECT revision_id, id FROM tasks WHERE revision_id = ? AND (status = 'PENDING' OR id = ?)
                """, revisionId, returningTask.getId());
        cancelTasks(tasks.lockAllPendingByRequestId(request.getId()), now);
        jdbc.update("""
                UPDATE workflow_activations SET status = 'CANCELLED', completed_at = ?
                WHERE revision_id = ? AND status = 'ACTIVE'
                """, Timestamp.from(now), revisionId);
    }

    public TaskJpaEntity restoreAmendment(RequestJpaEntity request, RequestRevisionJpaEntity revision,
                                        RequestRevisionJpaEntity base, Instant now) {
        long revisionId = revision.getId();
        long baseId = base.getId();
        jdbc.update("""
                INSERT INTO workflow_activations (request_id, revision_id, step_key, status, input, output, due_at,
                                                  child_request_id, attempt_no, created_at, completed_at)
                SELECT a.request_id, ?, a.step_key, CASE WHEN c.activation_id IS NULL THEN 'DONE' ELSE 'ACTIVE' END,
                    a.input, a.output, a.due_at, a.child_request_id, a.attempt_no,
                    CASE WHEN c.activation_id IS NULL THEN a.created_at ELSE ? END,
                    CASE WHEN c.activation_id IS NULL THEN a.completed_at ELSE NULL END
                FROM workflow_activations a LEFT JOIN workflow_amendment_activations c
                    ON c.revision_id = a.revision_id AND c.activation_id = a.id
                WHERE a.revision_id = ? AND (a.status = 'DONE' OR c.activation_id IS NOT NULL)
                """, revisionId, Timestamp.from(now), baseId);
        jdbc.update("""
                INSERT INTO workflow_work_items (activation_id, item_no, label, completed_at, completed_by, assignee_id)
                SELECT fresh.id, w.item_no, w.label, w.completed_at, w.completed_by, w.assignee_id
                FROM workflow_work_items w JOIN workflow_activations previous ON previous.id = w.activation_id
                JOIN workflow_activations fresh ON fresh.step_key = previous.step_key
                    AND fresh.attempt_no = previous.attempt_no AND fresh.revision_id = ?
                WHERE previous.revision_id = ?
                """, revisionId, baseId);
        jdbc.update("""
                INSERT INTO workflow_join_arrivals SELECT ?, join_key, predecessor_key
                FROM workflow_join_arrivals WHERE revision_id = ?
                """, revisionId, baseId);
        jdbc.update("""
                INSERT INTO workflow_inherited_decisions
                SELECT ?::bigint, id FROM tasks WHERE revision_id = ? AND action_taken = 'APPROVE'
                UNION SELECT ?::bigint, source_task_id FROM workflow_inherited_decisions WHERE revision_id = ?
                """, revisionId, baseId, revisionId, baseId);
        var graph = graph(request);
        var pending = jdbc.query("""
                SELECT t.id AS old_task, t.workflow_step_id, t.approval_slot, fresh.id AS activation, previous.step_key,
                       c.returning_task_id
                FROM workflow_amendment_tasks p JOIN tasks t ON t.id = p.task_id
                JOIN workflow_amendment_checkpoints c ON c.revision_id = p.revision_id
                JOIN workflow_activations previous ON previous.id = t.activation_id
                JOIN workflow_activations fresh ON fresh.revision_id = ? AND fresh.step_key = previous.step_key
                    AND fresh.attempt_no = previous.attempt_no
                WHERE p.revision_id = ? ORDER BY t.id
                """, (rs, row) -> new PendingAmendment(rs.getLong(1) == rs.getLong(6), rs.getLong(2), rs.getInt(3),
                        rs.getLong(4), rs.getString(5)), revisionId, baseId);
        TaskJpaEntity reopened = null;
        for (var item : pending) {
            var step = steps.getReferenceById(item.stepId());
            var task = openSlot(request, revision, step, graph.nodes().get(item.key()), item.activation(), item.slot(), now);
            if (item.returning()) reopened = task;
        }
        if (reopened == null) throw new IllegalStateException("The amendment checkpoint has no returning task");
        return reopened;
    }

    private record PendingAmendment(boolean returning, long stepId, int slot, long activation, String key) {}

    public List<com.flowops.requests.api.dto.RequestRevisionDto.EffectiveApproval> inheritedDecisions(long revisionId) {
        return jdbc.query("""
                SELECT t.id, s.id, s.step_key, s.step_name, t.completed_at, t.approval_slot
                FROM workflow_inherited_decisions d JOIN tasks t ON t.id = d.source_task_id
                JOIN workflow_steps s ON s.id = t.workflow_step_id
                WHERE d.revision_id = ? ORDER BY s.display_order, t.approval_slot
                """, (rs, row) -> new com.flowops.requests.api.dto.RequestRevisionDto.EffectiveApproval(
                rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(1), true,
                rs.getTimestamp(5).toInstant(), rs.getInt(6)), revisionId);
    }

    public TaskJpaEntity resumeAmendment(RequestJpaEntity request, RequestRevisionJpaEntity revision,
                                       RequestRevisionJpaEntity base, Instant now) {
        jdbc.update("""
                INSERT INTO workflow_activations (request_id, revision_id, step_key, status, input, output,
                                                  created_at, completed_at)
                SELECT request_id, ?, step_key, status, input, output, created_at, completed_at
                FROM workflow_activations WHERE revision_id = ? AND status = 'DONE'
                """, revision.getId(), base.getId());
        var opened = new ArrayList<TaskJpaEntity>();
        enter(request, revision, graph(request), revision.getResumeStep().getStepKey(), null, now, opened);
        return opened.getFirst();
    }

    public Node node(TaskJpaEntity task) {
        return graph(task.getRequest()).nodes().get(task.getWorkflowStep().getStepKey());
    }

    public List<WorkItem> workItems(TaskJpaEntity task) {
        return jdbc.query("""
                SELECT w.item_no, w.label, w.completed_at IS NOT NULL, w.assignee_id, u.full_name
                FROM workflow_work_items w LEFT JOIN users u ON u.id = w.assignee_id
                WHERE w.activation_id = ? ORDER BY w.item_no
                """, (rs, row) -> new WorkItem(rs.getInt(1), rs.getString(2), rs.getBoolean(3),
                rs.getString(4), rs.getString(5)), task.getActivationId());
    }

    public void assignWorkItem(TaskJpaEntity task, int number, Long assignee) {
        int updated = jdbc.update("""
                UPDATE workflow_work_items SET assignee_id = ?
                WHERE activation_id = ? AND item_no = ? AND completed_at IS NULL
                """, assignee, task.getActivationId(), number);
        if (updated == 0) throw new ConcurrencyConflictException("WORK_ITEM_STALE", "Công việc con đã thay đổi");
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
                FROM workflow_steps s LEFT JOIN LATERAL (
                    SELECT status, output FROM workflow_activations
                    WHERE step_key = s.step_key AND revision_id = ?
                    ORDER BY attempt_no DESC LIMIT 1
                ) a ON true
                WHERE s.workflow_version_id = ? ORDER BY s.display_order
                """, (rs, row) -> {
                    var key = rs.getString(1);
                    var node = graph.nodes().get(key);
                    return new RunStep(key, rs.getString(2), node.kind().name(), rs.getString(3),
                            node.outgoing().stream().map(Edge::to).toList(), node.x(), node.y(),
                            workResults(node, rs.getString(4)));
                }, request.getCurrentRevision().getId(), request.getWorkflowVersion().getId());
    }

    public List<StageAttempt> stageAttempts(RequestJpaEntity request) {
        if (request.getWorkflowVersion().getModelVersion() != 2) return List.of();
        var graph = graph(request);
        return jdbc.query("""
                SELECT a.step_key, s.step_name, a.attempt_no, a.status, a.created_at, a.completed_at,
                    t.due_at, a.output
                FROM workflow_activations a JOIN workflow_steps s
                  ON s.workflow_version_id = ? AND s.step_key = a.step_key
                LEFT JOIN tasks t ON t.activation_id = a.id AND t.approval_slot = 0
                WHERE a.request_id = ? AND ?::jsonb -> 'nodes' -> a.step_key ->> 'kind' = 'WORK' ORDER BY a.id
                """, (rs, row) -> new StageAttempt(rs.getString(1), rs.getString(2), rs.getInt(3), rs.getString(4),
                rs.getTimestamp(5).toInstant(), rs.getTimestamp(6) == null ? null : rs.getTimestamp(6).toInstant(),
                rs.getTimestamp(7) == null ? null : rs.getTimestamp(7).toInstant(),
                workResults(graph.nodes().get(rs.getString(1)), rs.getString(8))),
                request.getWorkflowVersion().getId(), request.getId(), request.getWorkflowVersion().getGraph());
    }

    public Optional<String> previousWorkStep(TaskJpaEntity task) {
        if (task.getActivationId() == null || task.getWorkflowVersion().getWorkflowDefinition().getKind()
                != com.flowops.workflowconfig.domain.WorkflowKind.WORKFLOW) return Optional.empty();
        var graph = graph(task.getRequest());
        if (graph.nodes().values().stream().anyMatch(node -> node.outgoing().size() > 1
                || node.kind() == Kind.CONDITION || node.kind() == Kind.FORK || node.kind() == Kind.JOIN)
                || node(task).kind() != Kind.WORK) return Optional.empty();
        String current = task.getWorkflowStep().getStepKey();
        return graph.nodes().entrySet().stream()
                .filter(entry -> entry.getValue().kind() == Kind.WORK
                        && entry.getValue().outgoing().stream().anyMatch(edge -> current.equals(edge.to())))
                .map(Map.Entry::getKey).filter(previous -> Boolean.TRUE.equals(jdbc.queryForObject("""
                        SELECT EXISTS(SELECT 1 FROM workflow_activations
                          WHERE revision_id = ? AND step_key = ? AND status = 'DONE')
                        """, Boolean.class, task.getRevision().getId(), previous))).findFirst();
    }

    public TaskJpaEntity returnToPreviousWork(TaskJpaEntity current, String previous, Instant now) {
        var revision = current.getRevision();
        var request = current.getRequest();
        var graph = graph(request);
        var oldDeadline = jdbc.query("""
                SELECT t.due_at FROM workflow_activations a JOIN tasks t ON t.activation_id = a.id
                WHERE a.revision_id = ? AND a.step_key = ? AND a.status = 'DONE'
                ORDER BY a.attempt_no DESC LIMIT 1
                """, rs -> rs.next() ? rs.getTimestamp(1) : null, revision.getId(), previous);
        if (jdbc.update("""
                UPDATE workflow_activations SET status = 'RETURNED', completed_at = ?
                WHERE id = ? AND status = 'ACTIVE'
                """, Timestamp.from(now), current.getActivationId()) != 1) {
            throw new ConcurrencyConflictException("STEP_STALE", "Workflow stage has already closed");
        }
        var opened = new ArrayList<TaskJpaEntity>();
        enter(request, revision, graph, previous, null, now, opened, true);
        var task = opened.getFirst();
        if (node(current).returnSla() == ReturnSla.KEEP) {
            task.setDueAt(oldDeadline == null ? null : oldDeadline.toInstant());
        }
        request.setCurrentStep(task.getWorkflowStep());
        return task;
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
                SELECT DISTINCT a.child_request_id FROM workflow_activations a
                LEFT JOIN workflow_amendment_activations s ON s.activation_id = a.id
                WHERE a.request_id = ? AND a.revision_id = ? AND a.child_request_id IS NOT NULL
                  AND (a.status = 'ACTIVE' OR s.activation_id IS NOT NULL)
                ORDER BY a.child_request_id
                """, Long.class, request.getId(), request.getCurrentRevision() == null ? null : request.getCurrentRevision().getId());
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
        enter(request, revision, graph, key, predecessor, now, opened, false);
    }

    private void enter(RequestJpaEntity request, RequestRevisionJpaEntity revision, ExecutionGraph graph,
                       String key, String predecessor, Instant now, List<TaskJpaEntity> opened, boolean returnAttempt) {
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
                WITH latest AS (
                    SELECT attempt_no, status FROM workflow_activations WHERE revision_id = ? AND step_key = ?
                    ORDER BY attempt_no DESC LIMIT 1
                )
                INSERT INTO workflow_activations(request_id, revision_id, step_key, status, input, due_at, attempt_no)
                SELECT ?, ?, ?, 'ACTIVE', ?::jsonb, ?, COALESCE((SELECT attempt_no + 1 FROM latest), 1)
                WHERE ? OR NOT EXISTS (SELECT 1 FROM latest WHERE status <> 'RETURNED')
                ON CONFLICT DO NOTHING RETURNING id
                """, Long.class, revision.getId(), key, request.getId(), revision.getId(), key, input.toString(), dueAt,
                returnAttempt);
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
            Map<String, RuleEvaluator.StepOutput> outputs = new HashMap<>();
            edges = edges.stream().filter(edge -> edge.isDefault() || rules.evaluate(edge.when().toString(),
                    revision.getFormData(), request.getWorkflowVersion().getFormSchema(),
                    source -> outputs.computeIfAbsent(source, step -> stepOutput(revision, graph, step))))
                    .limit(1).toList();
        }
        for (var edge : edges) enter(request, revision, graph, edge.to(), key, now, opened);
    }

    private RuleEvaluator.StepOutput stepOutput(RequestRevisionJpaEntity revision, ExecutionGraph graph, String source) {
        var node = graph.nodes().get(source);
        if (node == null || node.outputSchema() == null) return null;
        var outputs = jdbc.queryForList("""
                SELECT output::text FROM workflow_activations WHERE revision_id = ? AND step_key = ? AND status = 'DONE'
                ORDER BY attempt_no DESC LIMIT 1
                """, String.class, revision.getId(), source);
        if (outputs.isEmpty() || outputs.getFirst() == null) return null;
        return new RuleEvaluator.StepOutput(node.outputSchema(), read(outputs.getFirst()).path("output"));
    }

    private long launchChild(RequestJpaEntity parent, RequestRevisionJpaEntity parentRevision, long versionId, Instant now) {
        var version = versions.findById(versionId).orElseThrow();
        var form = project(read(version.getFormSchema()), read(parentRevision.getFormData()));
        return launchSubmitted(version, parent.getRequester(), parent.getTitle(), form, parent, now).getId();
    }

    RequestJpaEntity launchSubmitted(WorkflowVersionJpaEntity version, UserJpaEntity requester, String title,
                                     JsonNode form, RequestJpaEntity source, Instant now) {
        return launchSubmitted(version, requester, title, form, source, now, false);
    }

    RequestJpaEntity launchSubmitted(WorkflowVersionJpaEntity version, UserJpaEntity requester, String title,
                                     JsonNode form, RequestJpaEntity source, Instant now, boolean fromHandoff) {
        var errors = forms.validateFormData(read(version.getFormSchema()), form, true);
        if (!errors.isEmpty()) throw new WorkflowValidationException(errors);
        var child = new RequestJpaEntity();
        child.setHandoffGenerated(fromHandoff);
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
