package com.flowops.organization.application;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.HashSet;
import java.util.Set;

public final class OrganizationInput {
    private OrganizationInput() {}

    public static void fields(JsonNode body, String... allowed) {
        if (body == null || !body.isObject()) throw new OrganizationInputException("JSON object required");
        Set<String> names = Set.of(allowed);
        body.fieldNames().forEachRemaining(name -> {
            if (!names.contains(name)) throw new OrganizationInputException("Unknown field: " + name);
        });
    }

    public static String text(JsonNode body, String field, boolean required, int max) {
        JsonNode value = body.get(field);
        if (value == null && !required) return null;
        if (value == null || !value.isTextual() || value.textValue().isBlank() || value.textValue().length() > max)
            throw new OrganizationInputException("Invalid " + field);
        return value.textValue();
    }

    public static Long id(JsonNode body, String field) {
        JsonNode value = body.get(field);
        if (value == null || value.isNull()) return null;
        if (!value.isTextual() || !value.textValue().matches("[1-9][0-9]*"))
            throw new OrganizationInputException("Invalid " + field);
        try { return Long.valueOf(value.textValue()); }
        catch (NumberFormatException ex) { throw new OrganizationInputException("Invalid " + field); }
    }

    public static Set<Long> ids(JsonNode body, String field) {
        JsonNode value = body.get(field);
        if (value == null || !value.isArray()) throw new OrganizationInputException("Invalid " + field);
        Set<Long> ids = new HashSet<>();
        for (JsonNode item : value) {
            if (!item.isTextual() || !item.textValue().matches("[1-9][0-9]*"))
                throw new OrganizationInputException("Invalid " + field);
            try { if (!ids.add(Long.valueOf(item.textValue()))) throw new OrganizationInputException("Duplicate " + field); }
            catch (NumberFormatException ex) { throw new OrganizationInputException("Invalid " + field); }
        }
        return ids;
    }

    public static Boolean bool(JsonNode body, String field) {
        JsonNode value = body.get(field);
        if (value == null) return null;
        if (!value.isBoolean()) throw new OrganizationInputException("Invalid " + field);
        return value.booleanValue();
    }

    public static Long version(JsonNode body) {
        JsonNode value = body.get("lockVersion");
        if (value == null || !value.isIntegralNumber() || !value.canConvertToLong() || value.longValue() < 0)
            throw new OrganizationInputException("lockVersion is required");
        return value.longValue();
    }
}
