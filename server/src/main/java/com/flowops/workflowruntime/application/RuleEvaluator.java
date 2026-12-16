package com.flowops.workflowruntime.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.workflowconfig.domain.RuleOperator;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.Map;

@Component
public class RuleEvaluator {
    public record StepOutput(JsonNode schema, JsonNode data) {}
    private final ObjectMapper objectMapper;

    public RuleEvaluator(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    public boolean evaluate(String conditionJson, String formDataJson, String schemaJson) {
        return evaluate(conditionJson, formDataJson, schemaJson, step -> null);
    }

    public boolean evaluate(String conditionJson, String formDataJson, String schemaJson,
                            java.util.function.Function<String, StepOutput> outputs) {
        var reader = objectMapper.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS);
        try {
            JsonNode condition = reader.readTree(conditionJson);
            if (condition.isObject() && condition.isEmpty()) return true;

            JsonNode data = reader.readTree(formDataJson);
            JsonNode fields = reader.readTree(schemaJson).path("fields");
            if (!data.isObject() || !fields.isArray()) {
                throw new IllegalArgumentException("Expected form data object and schema fields");
            }
            Map<String, String> types = new HashMap<>();
            fields.forEach(field -> types.put(field.path("key").asText(), field.path("type").asText()));
            return evaluateTyped(condition, data, types, outputs);
        } catch (JsonProcessingException | DateTimeParseException ex) {
            throw new IllegalArgumentException("Invalid workflow rule or form data", ex);
        }
    }

    private boolean evaluateTyped(JsonNode condition, JsonNode data, Map<String, String> types,
                                  java.util.function.Function<String, StepOutput> outputs) {
        if (!condition.isObject() || condition.isEmpty()) {
            throw new IllegalArgumentException("Expected a rule object");
        }
        boolean all = condition.has("all");
        if (all || condition.has("any")) {
            JsonNode children = condition.get(all ? "all" : "any");
            if (condition.size() != 1 || !children.isArray() || children.isEmpty()) {
                throw new IllegalArgumentException("Invalid rule group");
            }
            boolean result = all;
            for (JsonNode child : children) {
                boolean match = evaluateTyped(child, data, types, outputs);
                result = all ? result && match : result || match;
            }
            return result;
        }

        String field = condition.path("field").asText();
        String type = types.get(field);
        boolean fromOutput = condition.has("sourceStep");
        if (fromOutput) {
            var output = outputs.apply(condition.path("sourceStep").asText());
            if (output == null) throw new IllegalArgumentException("Step output is unavailable");
            type = null;
            for (var definition : output.schema().path("fields")) {
                if (field.equals(definition.path("key").asText())) type = definition.path("type").asText();
            }
            data = output.data();
        }
        if (condition.size() != (fromOutput ? 4 : 3) || !condition.path("field").isTextual() || type == null) {
            throw new IllegalArgumentException("Invalid rule field");
        }
        RuleOperator operator = RuleOperator.valueOf(condition.path("op").asText());
        if (!operator.supports(type)) throw new IllegalArgumentException("Unsupported operator for field type");

        JsonNode actual = data.get(field);
        boolean present = actual != null && !actual.isNull();
        if (present) validateType(type, actual);

        JsonNode expected = condition.path("value");
        if (operator == RuleOperator.IN) {
            if (!expected.isArray() || expected.isEmpty()) {
                throw new IllegalArgumentException("IN requires a nonempty array");
            }
            boolean match = false;
            for (JsonNode candidate : expected) {
                validateType(type, candidate);
                if (present && compare(type, actual, candidate) == 0) match = true;
            }
            return match;
        }

        validateType(type, expected);
        if (!present) return false;
        int comparison = compare(type, actual, expected);
        return switch (operator) {
            case EQ -> comparison == 0;
            case NE -> comparison != 0;
            case GT -> comparison > 0;
            case GTE -> comparison >= 0;
            case LT -> comparison < 0;
            case LTE -> comparison <= 0;
            case IN -> throw new IllegalStateException("IN is evaluated as membership");
        };
    }

    private void validateType(String type, JsonNode value) {
        boolean valid = switch (type) {
            case "number" -> value.isNumber();
            case "vnd" -> value.isTextual() && value.textValue().matches("[0-9]+")
                    && new BigDecimal(value.textValue()).signum() > 0;
            case "date" -> value.isTextual() && value.textValue().matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")
                    && LocalDate.parse(value.textValue()) != null;
            case "bool" -> value.isBoolean();
            case "text", "select", "url" -> value.isTextual();
            default -> false;
        };
        if (!valid) throw new IllegalArgumentException("Invalid operand for field type " + type);
    }

    private int compare(String type, JsonNode actual, JsonNode expected) {
        return switch (type) {
            case "number" -> actual.decimalValue().compareTo(expected.decimalValue());
            case "vnd" -> new BigDecimal(actual.textValue()).compareTo(new BigDecimal(expected.textValue()));
            case "date" -> actual.textValue().compareTo(expected.textValue());
            case "bool" -> Boolean.compare(actual.booleanValue(), expected.booleanValue());
            default -> actual.textValue().compareTo(expected.textValue());
        };
    }
}
