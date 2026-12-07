package com.flowops.workflowruntime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.workflowruntime.application.RuleEvaluator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertThrows;

class RuleEvaluatorTest {

    private RuleEvaluator ruleEvaluator;

    private static final String SCHEMA = """
            {"fields":[{"key":"amount","type":"vnd"},{"key":"item","type":"text"},
                       {"key":"urgent","type":"bool"},{"key":"quantity","type":"number"}]}
            """;

    @BeforeEach
    void setUp() {
        ruleEvaluator = new RuleEvaluator(new ObjectMapper());
    }

    @Test
    void supportsAndOrAndMembershipWithExactTypedComparison() {
        String rule = """
                {"all":[{"field":"amount","op":"GT","value":"9007199254740992999999"},
                        {"any":[{"field":"item","op":"IN","value":["001","002"]},
                                 {"field":"urgent","op":"EQ","value":true}]}]}
                """;
        assertTrue(ruleEvaluator.evaluate(rule,
                """
                {"amount":"9007199254740993000000","item":"001","urgent":false}
                """, SCHEMA));
        assertFalse(ruleEvaluator.evaluate(rule,
                """
                {"amount":"9007199254740993000000","item":"1","urgent":false}
                """, SCHEMA));
        assertTrue(ruleEvaluator.evaluate(rule,
                """
                {"amount":"9007199254740993000000","item":"1","urgent":true}
                """, SCHEMA));
    }

    @Test
    void rejectsBadTypesAndUnsupportedOperatorsEvenInsideOr() {
        assertThrows(IllegalArgumentException.class, () -> ruleEvaluator.evaluate("""
                {"any":[{"field":"urgent","op":"EQ","value":true},
                         {"field":"quantity","op":"GTE","value":1}]}
                """, """
                {"urgent":true,"quantity":"2"}
                """, SCHEMA));
        assertThrows(IllegalArgumentException.class, () -> ruleEvaluator.evaluate("""
                {"field":"quantity","op":"EVAL","value":1}
                """, "{}", SCHEMA));
        assertThrows(IllegalArgumentException.class, () -> ruleEvaluator.evaluate("""
                {"field":"amount","op":"IN","value":[1]}
                """, "{}", SCHEMA));
        assertFalse(ruleEvaluator.evaluate("""
                {"field":"quantity","op":"NE","value":1}
                """, "{}", SCHEMA));
        assertTrue(ruleEvaluator.evaluate("{}", "{}", SCHEMA));
    }
}
