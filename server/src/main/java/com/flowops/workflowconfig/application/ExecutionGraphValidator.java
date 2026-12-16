package com.flowops.workflowconfig.application;

import com.flowops.workflowconfig.api.dto.ExecutionGraph.Kind;
import com.flowops.workflowconfig.api.dto.ExecutionGraph.Node;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.Draft;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.Violation;
import org.springframework.stereotype.Component;

import java.util.*;

@Component
public class ExecutionGraphValidator {
    private final WorkflowValidator forms;

    public ExecutionGraphValidator(WorkflowValidator forms) {
        this.forms = forms;
    }

    public List<Violation> validate(Draft draft) {
        var nodes = draft.graph().nodes();
        if (nodes == null || nodes.isEmpty() || nodes.size() > 100)
            return error("graph.nodes", "A workflow must contain 1 to 100 nodes");
        var stepKeys = new HashSet<String>();
        draft.steps().forEach(step -> { if (step != null) stepKeys.add(step.stepKey()); });
        if (!nodes.keySet().equals(stepKeys) || !nodes.containsKey(draft.startStepKey()))
            return error("graph.nodes", "Every node must match a configured step and the start must exist");
        if (!draft.transitions().isEmpty())
            return error("transitions", "Version 2 transitions are configured on graph nodes");

        List<Violation> violations = new ArrayList<>();
        nodes.forEach((key, node) -> validateNode(draft, key, node, violations));
        if (!violations.isEmpty()) return violations;
        Set<String> reachable = new HashSet<>();
        if (!acyclic(draft.startStepKey(), nodes, new HashSet<>(), reachable) || reachable.size() != nodes.size())
            return error("graph.nodes", "All nodes must be reachable and the graph must be acyclic");
        validateForks(draft.startStepKey(), nodes, violations);
        validateConditions(draft, nodes, violations);
        return violations;
    }

    private void validateNode(Draft draft, String key, Node node, List<Violation> errors) {
        String path = "graph.nodes." + key;
        if (node == null || node.kind() == null) {
            errors.add(new Violation(path, "Node kind is required"));
            return;
        }
        var edges = node.outgoing();
        if (edges.stream().anyMatch(edge -> edge == null || edge.to() == null
                || !draft.graph().nodes().containsKey(edge.to()))) {
            errors.add(new Violation(path, "Edge must target an existing node"));
            return;
        }
        boolean validEdges = switch (node.kind()) {
            case END -> edges.isEmpty();
            case FORK -> edges.size() >= 2 && edges.stream().allMatch(edge -> edge.isDefault())
                    && edges.stream().map(edge -> edge.to()).distinct().count() == edges.size();
            case CONDITION -> edges.size() >= 2 && edges.getLast().isDefault()
                    && edges.stream().filter(edge -> edge.isDefault()).count() == 1;
            default -> edges.size() == 1 && edges.getFirst().isDefault();
        };
        if (!validEdges) errors.add(new Violation(path + ".edges", "Invalid outgoing edges for " + node.kind()));
        var approvers = node.approvers();
        if (!approvers.isEmpty() && (node.kind() != Kind.APPROVAL || node.approvalMode() == null
                || approvers.size() > 25 || approvers.stream().anyMatch(id -> id == null || id < 1)
                || new HashSet<>(approvers).size() != approvers.size()))
            errors.add(new Violation(path + ".approverIds", "An approval block requires a mode and distinct approvers"));
        if (approvers.isEmpty() && node.approvalMode() != null)
            errors.add(new Violation(path + ".approvalMode", "Select the approvers for this mode"));
        if ((!node.checks().isEmpty() || !node.items().isEmpty() || node.inputSchema() != null || node.outputSchema() != null)
                && node.kind() != Kind.WORK)
            errors.add(new Violation(path, "Checklist and stage forms belong to work nodes"));
        if (node.returnSla() != null && node.kind() != Kind.WORK)
            errors.add(new Violation(path + ".returnSla", "Return SLA applies to work nodes"));
        if (node.checks().size() > 30 || node.checks().stream().anyMatch(item -> item == null || item.isBlank() || item.length() > 200)
                || new HashSet<>(node.checks()).size() != node.checks().size())
            errors.add(new Violation(path + ".checklist", "Checklist items must be distinct non-empty labels"));
        if (node.items().size() > 30 || node.items().stream().anyMatch(item -> item == null || item.isBlank() || item.length() > 200)
                || new HashSet<>(node.items()).size() != node.items().size())
            errors.add(new Violation(path + ".workItems", "Work items must be distinct non-empty labels"));
        if ((node.inputSchema() != null && !forms.isValidSchema(node.inputSchema()))
                || (node.outputSchema() != null && !forms.isValidSchema(node.outputSchema())))
            errors.add(new Violation(path, "Invalid stage form schema"));
        if (hasAttachments(node.inputSchema()) || hasAttachments(node.outputSchema()))
            errors.add(new Violation(path, "Attachments belong to the request form"));
        if (node.kind() == Kind.WAIT && (node.waitSeconds() == null || node.waitSeconds() < 1 || node.waitSeconds() > 2_592_000))
            errors.add(new Violation(path + ".waitSeconds", "Wait must be between 1 second and 30 days"));
        if (node.kind() == Kind.CHILD && (node.childVersionId() == null || node.childVersionId() < 1))
            errors.add(new Violation(path + ".childVersionId", "Select a published workflow version"));
    }

    private void validateConditions(Draft draft, Map<String, Node> nodes, List<Violation> errors) {
        nodes.forEach((key, node) -> {
            if (node.kind() != Kind.CONDITION) return;
            Map<String, com.fasterxml.jackson.databind.JsonNode> outputs = new HashMap<>();
            nodes.forEach((source, step) -> {
                if (step.kind() == Kind.WORK && step.outputSchema() != null
                        && !reachableWithout(draft.startStepKey(), key, source, nodes, new HashSet<>())) {
                    outputs.put(source, step.outputSchema());
                }
            });
            for (int index = 0; index < node.outgoing().size() - 1; index++) {
                if (!forms.isValidExecutionCondition(node.outgoing().get(index).when(), draft.formSchema(), outputs))
                    errors.add(new Violation("graph.nodes." + key + ".edges[" + index + "].when",
                            "Use a compatible form field or an output of a step completed on every incoming path"));
            }
        });
    }

    private boolean reachableWithout(String start, String target, String excluded, Map<String, Node> nodes,
                                     Set<String> visited) {
        if (start.equals(excluded) || !visited.add(start)) return false;
        if (start.equals(target)) return true;
        return nodes.get(start).outgoing().stream()
                .anyMatch(edge -> reachableWithout(edge.to(), target, excluded, nodes, visited));
    }

    private boolean hasAttachments(com.fasterxml.jackson.databind.JsonNode schema) {
        if (schema == null) return false;
        for (var field : schema.path("fields")) {
            if ("attachment".equals(field.path("type").asText())) return true;
        }
        return false;
    }

    private boolean acyclic(String key, Map<String, Node> nodes, Set<String> visiting, Set<String> visited) {
        if (visiting.contains(key)) return false;
        if (visited.contains(key)) return true;
        visiting.add(key);
        for (var edge : nodes.get(key).outgoing()) {
            if (!acyclic(edge.to(), nodes, visiting, visited)) return false;
        }
        visiting.remove(key);
        visited.add(key);
        return true;
    }

    private void validateForks(String start, Map<String, Node> nodes, List<Violation> errors) {
        Map<String, String> joins = new HashMap<>();
        nodes.forEach((key, fork) -> {
            if (fork.kind() != Kind.FORK) return;
            String join = fork.joinKey();
            if (join == null || !nodes.containsKey(join) || nodes.get(join).kind() != Kind.JOIN
                    || joins.putIfAbsent(join, key) != null || start.equals(join)) {
                errors.add(new Violation("graph.nodes." + key, "Fork requires its own join"));
                return;
            }
            Set<String> branchNodes = new HashSet<>();
            for (var branch : fork.outgoing()) {
                Set<String> path = new HashSet<>();
                if (join.equals(branch.to()) || !traceBranch(branch.to(), join, nodes, path)
                        || !Collections.disjoint(branchNodes, path)) {
                    errors.add(new Violation("graph.nodes." + key, "Branches must stay separate until their join"));
                    return;
                }
                branchNodes.addAll(path);
            }
            nodes.forEach((source, node) -> {
                if (branchNodes.contains(source) || source.equals(key)) return;
                if (node.outgoing().stream().anyMatch(edge -> branchNodes.contains(edge.to()) || join.equals(edge.to())))
                    errors.add(new Violation("graph.nodes." + source, "A parallel branch must be entered through its fork"));
            });
        });
        nodes.forEach((key, node) -> {
            if (node.kind() == Kind.JOIN && !joins.containsKey(key))
                errors.add(new Violation("graph.nodes." + key, "Join requires a paired fork"));
        });
    }

    private boolean traceBranch(String key, String join, Map<String, Node> nodes, Set<String> visited) {
        if (key.equals(join)) return true;
        var node = nodes.get(key);
        if (node.kind() == Kind.FORK || node.kind() == Kind.JOIN || node.kind() == Kind.END) return false;
        return !visited.add(key) || node.outgoing().stream().allMatch(edge -> traceBranch(edge.to(), join, nodes, visited));
    }

    private List<Violation> error(String path, String message) {
        return List.of(new Violation(path, message));
    }
}
