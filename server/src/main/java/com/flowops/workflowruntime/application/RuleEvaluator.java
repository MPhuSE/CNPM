package com.flowops.workflowruntime.application;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import java.time.LocalDate;
import java.util.HashMap;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@Component
public class RuleEvaluator {
    public RuleEvaluator(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }


    private final ObjectMapper objectMapper;

    public boolean evaluate(String conditionJson, String formDataJson) {
        if (conditionJson == null || conditionJson.isBlank() || "{}".equals(conditionJson.trim())) {
            return true; // Default unconditional transition
        }

        try {
            Map<String, Object> condition = objectMapper.readValue(conditionJson, new TypeReference<>() {});
            Map<String, Object> formData = formDataJson != null && !formDataJson.isBlank()
                    ? objectMapper.readValue(formDataJson, new TypeReference<>() {})
                    : Map.of();

            return evaluateCondition(condition, formData);
        } catch (Exception e) {
            return false;
        }
    }

    public boolean evaluate(String conditionJson, String formDataJson, String schemaJson) {
        var reader = objectMapper.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS);
        try {
            JsonNode condition = reader.readTree(conditionJson);
            if (condition.isObject() && condition.isEmpty()) return true;
            JsonNode data = reader.readTree(formDataJson);
            Map<String, String> types = new HashMap<>();
            reader.readTree(schemaJson).path("fields").forEach(field ->
                    types.put(field.path("key").asText(), field.path("type").asText()));
            return evaluateTyped(condition, data, types);
        } catch (Exception ex) {
            throw new IllegalArgumentException("Invalid workflow rule or form data", ex);
        }
    }

    private boolean evaluateTyped(JsonNode condition, JsonNode data, Map<String, String> types) {
        if (condition.has("all") || condition.has("any")) {
            boolean all = condition.has("all");
            for (JsonNode child : condition.get(all ? "all" : "any")) {
                if (evaluateTyped(child, data, types) != all) return !all;
            }
            return all;
        }

        String field = condition.path("field").asText();
        String type = types.get(field);
        if (type == null) throw new IllegalArgumentException("Unknown rule field: " + field);
        JsonNode actual = data.get(field);
        if (actual == null || actual.isNull()) return false;
        String op = condition.path("op").asText();
        JsonNode expected = condition.path("value");
        if (op.equals("IN")) {
            for (JsonNode candidate : expected) {
                if (compareTyped(type, actual, candidate) == 0) return true;
            }
            return false;
        }
        int comparison = compareTyped(type, actual, expected);
        return switch (op) {
            case "EQ" -> comparison == 0;
            case "NE" -> comparison != 0;
            case "GT" -> comparison > 0;
            case "GTE" -> comparison >= 0;
            case "LT" -> comparison < 0;
            case "LTE" -> comparison <= 0;
            default -> throw new IllegalArgumentException("Unknown rule operator: " + op);
        };
    }

    private int compareTyped(String type, JsonNode actual, JsonNode expected) {
        return switch (type) {
            case "number", "vnd" -> new BigDecimal(actual.asText()).compareTo(new BigDecimal(expected.asText()));
            case "date" -> LocalDate.parse(actual.asText()).compareTo(LocalDate.parse(expected.asText()));
            case "bool" -> {
                if (!actual.isBoolean() || !expected.isBoolean()) throw new IllegalArgumentException("Expected boolean");
                yield Boolean.compare(actual.booleanValue(), expected.booleanValue());
            }
            case "text", "select", "url" -> {
                if (!actual.isTextual() || !expected.isTextual()) throw new IllegalArgumentException("Expected string");
                yield actual.textValue().compareTo(expected.textValue());
            }
            default -> throw new IllegalArgumentException("Unknown rule field type: " + type);
        };
    }

    @SuppressWarnings("unchecked")
    private boolean evaluateCondition(Map<String, Object> condition, Map<String, Object> formData) {
        if (condition.isEmpty()) return true;

        // Check compound 'all' (AND)
        if (condition.containsKey("all")) {
            List<Map<String, Object>> subConditions = (List<Map<String, Object>>) condition.get("all");
            return subConditions.stream().allMatch(c -> evaluateCondition(c, formData));
        }

        // Check compound 'any' (OR)
        if (condition.containsKey("any")) {
            List<Map<String, Object>> subConditions = (List<Map<String, Object>>) condition.get("any");
            return subConditions.stream().anyMatch(c -> evaluateCondition(c, formData));
        }

        // Single predicate: field, op, value
        String field = (String) condition.get("field");
        String op = (String) condition.get("op");
        Object targetValue = condition.get("value");

        if (field == null || op == null) return true;

        Object actualValue = formData.get(field);
        if (actualValue == null) return false;

        return compareValues(actualValue, op, targetValue);
    }

    private boolean compareValues(Object actual, String op, Object target) {
        // Try numeric / monetary comparison
        try {
            BigDecimal actualNum = new BigDecimal(actual.toString().trim());
            BigDecimal targetNum = new BigDecimal(target.toString().trim());
            int cmp = actualNum.compareTo(targetNum);

            return switch (op) {
                case "EQ" -> cmp == 0;
                case "NE" -> cmp != 0;
                case "GT" -> cmp > 0;
                case "GTE" -> cmp >= 0;
                case "LT" -> cmp < 0;
                case "LTE" -> cmp <= 0;
                default -> false;
            };
        } catch (NumberFormatException ignored) {
            // Fallback to string comparison
            String actualStr = actual.toString();
            String targetStr = target != null ? target.toString() : null;

            return switch (op) {
                case "EQ" -> Objects.equals(actualStr, targetStr);
                case "NE" -> !Objects.equals(actualStr, targetStr);
                default -> false;
            };
        }
    }

}
