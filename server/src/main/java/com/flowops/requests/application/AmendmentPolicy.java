package com.flowops.requests.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowTransitionRepository;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowVersionJpaEntity;
import org.springframework.stereotype.Component;

import java.util.HashSet;
import java.util.Set;
import java.util.TreeSet;

@Component
public class AmendmentPolicy {
    private final ObjectMapper mapper;
    private final SpringDataWorkflowTransitionRepository transitions;

    public AmendmentPolicy(ObjectMapper mapper, SpringDataWorkflowTransitionRepository transitions) {
        this.mapper = mapper;
        this.transitions = transitions;
    }

    public Set<String> routingFields(WorkflowVersionJpaEntity version) {
        Set<String> fields = new HashSet<>();
        if (version.getModelVersion() == 1) {
            transitions.findByWorkflowVersionId(version.getId()).forEach(edge ->
                    collectFields(read(edge.getConditionExpression()), fields));
        } else {
            read(version.getGraph()).path("nodes").forEach(node -> node.path("edges").forEach(edge ->
                    collectFields(edge.path("when"), fields)));
        }
        return fields;
    }

    public Set<String> changedFields(WorkflowVersionJpaEntity version, JsonNode before, JsonNode after) {
        var types = new java.util.HashMap<String, String>();
        read(version.getFormSchema()).path("fields").forEach(field ->
                types.put(field.path("key").asText(), field.path("type").asText()));
        Set<String> fields = new TreeSet<>();
        before.fieldNames().forEachRemaining(fields::add);
        after.fieldNames().forEachRemaining(fields::add);
        fields.removeIf(key -> sameValue(types.get(key), before.path(key), after.path(key)));
        return fields;
    }

    public boolean affectsApproval(WorkflowVersionJpaEntity version, Set<String> changed) {
        if (changed.isEmpty()) return false;
        Set<String> informationalFields = new HashSet<>();
        read(version.getFormSchema()).path("fields").forEach(field -> {
            var classification = field.path("affectsApproval");
            if (classification.isBoolean() && !classification.booleanValue()) {
                informationalFields.add(field.path("key").asText());
            }
        });
        informationalFields.removeAll(routingFields(version));
        return !informationalFields.containsAll(changed);
    }

    private boolean sameValue(String type, JsonNode before, JsonNode after) {
        if ((before.isNull() || before.isMissingNode()) && (after.isNull() || after.isMissingNode())) return true;
        if (before.isNumber() && after.isNumber()) return before.decimalValue().compareTo(after.decimalValue()) == 0;
        if ("attachment".equals(type) && emptyAttachmentList(before) && emptyAttachmentList(after)) return true;
        if ("vnd".equals(type) && before.asText().matches("[0-9]+") && after.asText().matches("[0-9]+"))
            return new java.math.BigInteger(before.asText()).equals(new java.math.BigInteger(after.asText()));
        return before.equals(after);
    }

    private boolean emptyAttachmentList(JsonNode value) {
        return value.isNull() || value.isMissingNode() || (value.isArray() && value.isEmpty());
    }

    private void collectFields(JsonNode condition, Set<String> fields) {
        if (!condition.has("sourceStep") && condition.path("field").isTextual()) fields.add(condition.path("field").textValue());
        condition.path("all").forEach(child -> collectFields(child, fields));
        condition.path("any").forEach(child -> collectFields(child, fields));
    }

    private JsonNode read(String json) {
        try {
            return mapper.readTree(json);
        } catch (com.fasterxml.jackson.core.JsonProcessingException error) {
            throw new IllegalStateException("Invalid pinned workflow configuration", error);
        }
    }
}
