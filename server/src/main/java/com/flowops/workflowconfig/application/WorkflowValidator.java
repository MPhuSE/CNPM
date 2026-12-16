package com.flowops.workflowconfig.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.*;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.domain.RuleOperator;
import com.flowops.workflowconfig.domain.TargetType;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.time.LocalDate;
import java.util.*;

@Component
public class WorkflowValidator {
    private static final Set<String> TYPES = Set.of("text", "number", "vnd", "date", "select", "bool", "url", "attachment");
    private static final Set<String> FIELD_PROPERTIES = Set.of("key", "label", "type", "required",
            "affectsApproval", "min", "max", "integer", "maxLength", "options");

    public List<Violation> validate(Draft draft, boolean ready) {
        List<Violation> errors = new ArrayList<>();
        Map<String, JsonNode> fields = fields(draft.formSchema(), errors);
        Map<String, Step> steps = new LinkedHashMap<>();
        Set<Integer> orders = new HashSet<>();
        for (int i = 0; i < draft.steps().size(); i++) {
            Step step = draft.steps().get(i);
            String path = "steps[" + i + "]";
            if (step == null || blank(step.stepKey(), 100) || blank(step.stepName(), 200)
                    || step.displayOrder() == null || step.assigneeType() == null
                    || (step.slaHours() != null && step.slaHours() <= 0)) {
                errors.add(new Violation(path, "Invalid step properties"));
                continue;
            }
            if (steps.putIfAbsent(step.stepKey(), step) != null || !orders.add(step.displayOrder())) {
                errors.add(new Violation(path, "Duplicate step key or display order"));
            }
            if ((step.assigneeType() == AssigneeType.USER) != (step.assigneeUserId() != null)
                    || (step.assigneeType() == AssigneeType.GROUP) != (step.assigneeGroupId() != null)) {
                errors.add(new Violation(path, "Assignee references do not match assignee type"));
            }
        }
        if ((ready || draft.startStepKey() != null) && !steps.containsKey(draft.startStepKey())) {
            errors.add(new Violation("startStepKey", "Select an existing start step"));
        }

        Map<String, TreeMap<Integer, Transition>> outgoing = new HashMap<>();
        for (int i = 0; i < draft.transitions().size(); i++) {
            Transition transition = draft.transitions().get(i);
            String path = "transitions[" + i + "]";
            if (transition == null || !steps.containsKey(transition.fromStepKey())
                    || transition.targetType() == null || transition.priority() == null
                    || (transition.targetType() == TargetType.STEP
                        ? !steps.containsKey(transition.toStepKey()) : transition.toStepKey() != null)) {
                errors.add(new Violation(path, "Invalid transition source, target or priority"));
                continue;
            }
            if (outgoing.computeIfAbsent(transition.fromStepKey(), key -> new TreeMap<>())
                    .putIfAbsent(transition.priority(), transition) != null) {
                errors.add(new Violation(path + ".priority", "Duplicate priority for source step"));
            }
            JsonNode condition = transition.conditionExpression();
            boolean unconditional = condition == null || (condition.isObject() && condition.isEmpty());
            if (Boolean.TRUE.equals(transition.isDefault()) != unconditional
                    || (!unconditional && !validRule(condition, fields))) {
                errors.add(new Violation(path + ".conditionExpression", "Invalid condition or default transition"));
            }
        }
        if (ready) {
            for (String step : steps.keySet()) {
                TreeMap<Integer, Transition> rules = outgoing.get(step);
                if (rules == null || !Boolean.TRUE.equals(rules.lastEntry().getValue().isDefault())
                        || rules.values().stream().filter(t -> Boolean.TRUE.equals(t.isDefault())).count() != 1) {
                    errors.add(new Violation("steps." + step, "Expected exactly one default transition at the lowest precedence"));
                }
            }
            if (errors.isEmpty()) validateGraph(draft.startStepKey(), steps.keySet(), outgoing, errors);
        }
        return errors;
    }

    private void validateGraph(String start, Set<String> steps, Map<String, TreeMap<Integer, Transition>> outgoing,
                               List<Violation> errors) {
        Map<String, Integer> incoming = new HashMap<>();
        steps.forEach(step -> incoming.put(step, 0));
        outgoing.values().forEach(edges -> edges.values().forEach(edge -> {
            if (edge.targetType() == TargetType.STEP) incoming.merge(edge.toStepKey(), 1, Integer::sum);
        }));

        Deque<String> queue = new ArrayDeque<>();
        incoming.forEach((step, count) -> {
            if (count == 0) queue.addLast(step);
        });
        int sorted = 0;
        while (!queue.isEmpty()) {
            String step = queue.removeFirst();
            sorted++;
            for (Transition edge : outgoing.get(step).values()) {
                if (edge.targetType() == TargetType.STEP
                        && incoming.merge(edge.toStepKey(), -1, Integer::sum) == 0) {
                    queue.addLast(edge.toStepKey());
                }
            }
        }
        if (sorted != steps.size()) {
            errors.add(new Violation("transitions", "Workflow contains a cycle"));
        }

        Set<String> reachable = new HashSet<>();
        reachable.add(start);
        queue.addLast(start);
        while (!queue.isEmpty()) {
            for (Transition edge : outgoing.get(queue.removeFirst()).values()) {
                if (edge.targetType() == TargetType.STEP && reachable.add(edge.toStepKey())) {
                    queue.addLast(edge.toStepKey());
                }
            }
        }
        if (reachable.size() != steps.size()) {
            errors.add(new Violation("steps", "All steps must be reachable from the start step"));
        }
    }

    private Map<String, JsonNode> fields(JsonNode schema, List<Violation> errors) {
        Map<String, JsonNode> fields = new LinkedHashMap<>();
        if (schema == null || !schema.isObject() || schema.size() != 1 || !schema.path("fields").isArray()) {
            errors.add(new Violation("formSchema", "Expected a fields array"));
            return fields;
        }
        for (int i = 0; i < schema.path("fields").size(); i++) {
            JsonNode field = schema.path("fields").get(i);
            String path = "formSchema.fields[" + i + "]";
            String key = field.path("key").asText("");
            if (!field.isObject() || !field.path("key").isTextual() || key.isBlank()
                    || !field.path("label").isTextual() || field.path("label").asText().isBlank()
                    || !TYPES.contains(field.path("type").asText()) || !validFieldProperties(field)) {
                errors.add(new Violation(path, "Invalid field definition or unsupported property"));
            } else if (fields.putIfAbsent(key, field) != null) {
                errors.add(new Violation(path + ".key", "Duplicate field key"));
            }
        }
        return fields;
    }

    public boolean isValidCondition(JsonNode rule, JsonNode schema) {
        return validRule(rule, fields(schema, new ArrayList<>()));
    }

    public boolean isValidSchema(JsonNode schema) {
        List<Violation> errors = new ArrayList<>();
        fields(schema, errors);
        return errors.isEmpty();
    }

    private boolean validFieldProperties(JsonNode field) {
        String type = field.path("type").asText();
        boolean numeric = type.equals("number") || type.equals("vnd");
        if (type.equals("select") && (!field.path("options").isArray() || field.path("options").isEmpty())) return false;
        var names = field.fieldNames();
        while (names.hasNext()) {
            String name = names.next();
            if (!FIELD_PROPERTIES.contains(name)) return false;
            JsonNode value = field.get(name);
            boolean valid = switch (name) {
                case "required" -> value.isBoolean();
                case "affectsApproval" -> value.isBoolean();
                case "integer" -> numeric && value.isBoolean();
                case "min", "max" -> numeric && value.isNumber();
                case "maxLength" -> type.equals("text") && value.isIntegralNumber()
                        && value.canConvertToInt() && value.intValue() > 0;
                case "options" -> type.equals("select") && validOptions(value);
                default -> true;
            };
            if (!valid) return false;
        }
        return !field.has("min") || !field.has("max")
                || field.get("min").decimalValue().compareTo(field.get("max").decimalValue()) <= 0;
    }

    private boolean validOptions(JsonNode options) {
        if (!options.isArray() || options.isEmpty()) return false;
        Set<String> values = new HashSet<>();
        for (JsonNode option : options) {
            if (!option.isObject() || option.size() != 2 || !option.path("label").isTextual()
                    || !option.path("value").isTextual() || option.path("value").asText().isBlank()
                    || !values.add(option.path("value").asText())) return false;
        }
        return true;
    }

    public List<Violation> validateFormData(JsonNode schema, JsonNode data, boolean requireFields) {
        List<Violation> errors = new ArrayList<>();
        // Published legacy schemas can contain policies that predate the configuration validator.
        Map<String, JsonNode> fields = new LinkedHashMap<>();
        if (schema != null) {
            schema.path("fields").forEach(field -> fields.put(field.path("key").asText(), field));
        }
        if (data == null || !data.isObject()) return List.of(new Violation("formData", "Expected an object"));
        data.fields().forEachRemaining(entry -> {
            JsonNode field = fields.get(entry.getKey());
            if (field == null || !validValue(field, entry.getValue())) {
                errors.add(new Violation("formData." + entry.getKey(), "Unknown field or invalid value"));
            }
        });
        if (requireFields) {
            fields.forEach((key, field) -> {
                if (field.path("required").asBoolean() && (!data.hasNonNull(key)
                        || ("attachment".equals(field.path("type").asText()) && data.path(key).isEmpty()))) {
                    errors.add(new Violation("formData." + key, "Required field"));
                }
            });
        }
        return errors;
    }

    private boolean validRule(JsonNode node, Map<String, JsonNode> fields) {
        return validRule(node, fields, Map.of());
    }

    public boolean isValidExecutionCondition(JsonNode rule, JsonNode formSchema, Map<String, JsonNode> outputSchemas) {
        Map<String, JsonNode> fields = new HashMap<>();
        formSchema.path("fields").forEach(field -> fields.put(field.path("key").asText(), field));
        Map<String, Map<String, JsonNode>> outputs = new HashMap<>();
        outputSchemas.forEach((step, schema) -> {
            Map<String, JsonNode> output = new HashMap<>();
            schema.path("fields").forEach(field -> output.put(field.path("key").asText(), field));
            outputs.put(step, output);
        });
        return validRule(rule, fields, outputs);
    }

    private boolean validRule(JsonNode node, Map<String, JsonNode> fields, Map<String, Map<String, JsonNode>> outputs) {
        if (!node.isObject() || node.isEmpty()) return false;
        if (node.size() == 1 && (node.has("all") || node.has("any"))) {
            JsonNode children = node.elements().next();
            if (!children.isArray() || children.isEmpty()) return false;
            for (JsonNode child : children) if (!validRule(child, fields, outputs)) return false;
            return true;
        }
        boolean fromOutput = node.has("sourceStep");
        if (fromOutput && !node.path("sourceStep").isTextual()) return false;
        var source = fromOutput ? outputs.getOrDefault(node.path("sourceStep").asText(), Map.of()) : fields;
        JsonNode field = source.get(node.path("field").asText());
        String type = field == null ? "" : field.path("type").asText();
        if (node.size() != (fromOutput ? 4 : 3) || !node.path("field").isTextual() || field == null) return false;
        RuleOperator operator;
        try {
            operator = RuleOperator.valueOf(node.path("op").asText());
        } catch (IllegalArgumentException ex) {
            return false;
        }
        if (!operator.supports(type)) return false;
        JsonNode value = node.path("value");
        if (operator == RuleOperator.IN) {
            if (!value.isArray() || value.isEmpty()) return false;
            for (JsonNode option : value) if (!validValue(field, option)) return false;
            return true;
        }
        return validValue(field, value);
    }

    private boolean validValue(JsonNode field, JsonNode value) {
        try {
            return switch (field.path("type").asText()) {
                case "text" -> value.isTextual() && value.asText().length() <= field.path("maxLength").asInt(Integer.MAX_VALUE);
                case "number" -> value.isNumber() && (!field.path("integer").asBoolean()
                        || value.decimalValue().stripTrailingZeros().scale() <= 0) && inRange(field, value.decimalValue());
                case "vnd" -> value.isTextual() && value.asText().matches("[0-9]+")
                        && new java.math.BigDecimal(value.asText()).signum() > 0
                        && inRange(field, new java.math.BigDecimal(value.asText()));
                case "date" -> value.isTextual() && value.asText().matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")
                        && LocalDate.parse(value.asText()) != null;
                case "select" -> value.isTextual() && containsOption(field.path("options"), value);
                case "bool" -> value.isBoolean();
                case "url" -> value.isTextual() && validUrl(value.asText());
                case "attachment" -> validAttachments(value);
                default -> false;
            };
        } catch (IllegalArgumentException | java.time.DateTimeException invalid) {
            return false;
        }
    }

    private boolean validAttachments(JsonNode value) {
        if (!value.isArray() || value.size() > com.flowops.requests.application.RequestAttachments.MAX_FILES) return false;
        Set<String> ids = new HashSet<>();
        for (var file : value) {
            var id = file.path("id");
            var name = file.path("name");
            if (!file.isObject() || file.size() != 2 || !id.isTextual() || !name.isTextual()
                    || name.asText().isBlank() || name.asText().length() > 250
                    || !id.asText().matches("[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}")
                    || !ids.add(id.asText())) return false;
        }
        return true;
    }

    private boolean inRange(JsonNode field, java.math.BigDecimal value) {
        return (!field.has("min") || value.compareTo(field.get("min").decimalValue()) >= 0)
                && (!field.has("max") || value.compareTo(field.get("max").decimalValue()) <= 0);
    }

    private boolean containsOption(JsonNode options, JsonNode value) {
        for (JsonNode option : options) {
            if (value.equals(option) || value.equals(option.path("value"))) return true;
        }
        return false;
    }

    private boolean validUrl(String value) {
        URI uri = URI.create(value);
        return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null;
    }

    private boolean blank(String value, int maxLength) {
        return value == null || value.isBlank() || value.length() > maxLength;
    }
}
