package com.flowops.requests.application;

import com.fasterxml.jackson.databind.JsonNode;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeSet;

/** Compares form snapshots after the working copy has been validated against its pinned schema. */
public final class RevisionChangeClassifier {
    private RevisionChangeClassifier() {}

    public static List<String> changedFields(JsonNode schema, JsonNode base, JsonNode workingCopy) {
        Map<String, String> types = new HashMap<>();
        schema.path("fields").forEach(field -> types.put(field.path("key").asText(), field.path("type").asText()));

        var keys = new TreeSet<String>();
        base.fieldNames().forEachRemaining(keys::add);
        workingCopy.fieldNames().forEachRemaining(keys::add);
        return keys.stream()
                .filter(key -> !equivalent(types.getOrDefault(key, ""), base.get(key), workingCopy.get(key)))
                .toList();
    }

    private static boolean equivalent(String type, JsonNode before, JsonNode after) {
        if (Objects.equals(before, after)) return true;
        if (before == null || after == null) return false;

        return switch (type) {
            case "number" -> before.isNumber() && after.isNumber()
                    && before.decimalValue().compareTo(after.decimalValue()) == 0;
            case "vnd" -> isVnd(before) && isVnd(after)
                    && new BigDecimal(before.textValue()).compareTo(new BigDecimal(after.textValue())) == 0;
            default -> false;
        };
    }

    private static boolean isVnd(JsonNode value) {
        return value.isTextual() && value.textValue().matches("[0-9]+");
    }
}
