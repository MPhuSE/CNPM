package com.flowops.requests;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.requests.application.RevisionChangeClassifier;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class RevisionChangeClassifierTest {
    private static final String SCHEMA = """
            {"fields":[
              {"key":"amount","type":"vnd"},
              {"key":"quantity","type":"number"},
              {"key":"name","type":"text"},
              {"key":"url","type":"url"},
              {"key":"enabled","type":"bool"}
            ]}
            """;

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void equivalentAmountsAndNumbersDoNotProduceDiffs() throws Exception {
        var before = json("""
                {"quantity":1,"amount":"000120000000000000000000","name":"A","enabled":true}
                """);
        var after = json("""
                {"enabled":true,"name":"A","amount":"120000000000000000000","quantity":1.00}
                """);
        var beforeSnapshot = before.deepCopy();
        var afterSnapshot = after.deepCopy();
        assertEquals(List.of(), RevisionChangeClassifier.changedFields(json(SCHEMA), before, after));
        assertEquals(beforeSnapshot, before);
        assertEquals(afterSnapshot, after);
    }

    @Test
    void exactDecimalAndVndChangesAreSorted() throws Exception {
        var before = json("""
                {"quantity":1.00000000000000000001,"amount":"12000000","url":"https://example.invalid/A"}
                """);
        var after = json("""
                {"url":"https://example.invalid/a","amount":"120000000","quantity":1.00000000000000000002}
                """);
        assertEquals(List.of("amount", "quantity", "url"),
                RevisionChangeClassifier.changedFields(json(SCHEMA), before, after));
    }

    @Test
    void preservesPresenceAndDoesNotCoerceLegacyInvalidOrUnknownFields() throws Exception {
        var before = json("""
                {"legacy":1,"name":"","quantity":"1","enabled":null,"amount":"invalid"}
                """);
        var after = json("""
                {"legacy":1.0,"quantity":1,"enabled":false,"amount":"1","url":"https://example.invalid"}
                """);
        assertEquals(List.of("amount", "enabled", "legacy", "name", "quantity", "url"),
                RevisionChangeClassifier.changedFields(json(SCHEMA), before, after));
        assertEquals(List.of("enabled"), RevisionChangeClassifier.changedFields(
                json(SCHEMA), json("{}"), json("{\"enabled\":null}")));
    }

    private JsonNode json(String value) throws IOException {
        return mapper.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).readTree(value);
    }
}
