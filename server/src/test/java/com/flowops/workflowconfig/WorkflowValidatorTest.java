package com.flowops.workflowconfig;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.*;
import com.flowops.workflowconfig.application.WorkflowValidator;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.domain.TargetType;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class WorkflowValidatorTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final WorkflowValidator validator = new WorkflowValidator();

    @Test
    void rejectsUnknownFieldsAndIncorrectValueTypes() throws Exception {
        var schema = mapper.readTree("""
                {"fields":[{"key":"amount","label":"Amount","type":"vnd","required":true},
                           {"key":"urgent","label":"Urgent","type":"bool"}]}
                """);
        var valid = mapper.readTree("""
                {"amount":"9007199254740993123456","urgent":false}
                """);
        assertTrue(validator.validateFormData(schema, valid, true).isEmpty());

        var invalid = mapper.readTree("""
                {"amount":10,"urgent":"true","extra":"unexpected"}
                """);
        assertEquals(List.of("formData.amount", "formData.urgent", "formData.extra"),
                validator.validateFormData(schema, invalid, true).stream().map(Violation::path).toList());
        assertFalse(validator.validateFormData(schema, mapper.createObjectNode(), true).isEmpty());
        assertTrue(validator.validateFormData(schema, mapper.createObjectNode(), false).isEmpty());
    }

    @Test
    void rejectsUndefinedRuleFieldAndUnknownType() throws Exception {
        var schema = mapper.readTree("""
                {"fields":[{"key":"amount","label":"Amount","type":"money"}]}
                """);
        var unknown = mapper.readTree("""
                {"field":"missing","op":"EQ","value":10}
                """);
        var draft = new Draft(0L, schema, "review", null, List.of(review()), List.of(
                new Transition("review", TargetType.END_APPROVED, null, unknown, false, 1),
                new Transition("review", TargetType.END_APPROVED, null, null, true, 2)));
        var paths = validator.validate(draft, true).stream().map(Violation::path).toList();
        assertTrue(paths.contains("formSchema.fields[0]"));
        assertTrue(paths.contains("transitions[0].conditionExpression"));
    }

    @Test
    void distinguishesIncompleteDraftAndCyclicPublishedGraph() throws Exception {
        var schema = mapper.readTree("{\"fields\":[]}");
        var incomplete = new Draft(0L, schema, null, null, List.of(review()), List.of());
        assertTrue(validator.validate(incomplete, false).isEmpty());
        assertFalse(validator.validate(incomplete, true).isEmpty());

        var cycle = new Draft(0L, schema, "review", null, List.of(review()), List.of(
                new Transition("review", TargetType.STEP, "review", null, true, 1)));
        assertEquals("transitions", validator.validate(cycle, true).getFirst().path());
    }

    @Test
    void rejectsUnreachableStepsAndTargetsOutsideDraft() throws Exception {
        var schema = mapper.readTree("{\"fields\":[]}");
        var other = new Step("other", "Other", 2, AssigneeType.REQUESTER_MANAGER, null, null, 24, true);
        var end = new Transition("review", TargetType.END_APPROVED, null, null, true, 1);
        var disconnected = new Draft(0L, schema, "review", null, List.of(review(), other), List.of(
                end, new Transition("other", TargetType.END_APPROVED, null, null, true, 1)));
        assertEquals("steps", validator.validate(disconnected, true).getFirst().path());

        var outside = new Draft(0L, schema, "review", null, List.of(review()), List.of(
                new Transition("review", TargetType.STEP, "another-version-step", null, true, 1)));
        assertEquals("transitions[0]", validator.validate(outside, true).getFirst().path());
    }

    @Test
    void requiresDefaultLastAndUniquePriority() throws Exception {
        var schema = mapper.readTree("""
                {"fields":[{"key":"urgent","label":"Urgent","type":"bool"}]}
                """);
        var predicate = mapper.readTree("""
                {"field":"urgent","op":"EQ","value":true}
                """);
        var end = new Transition("review", TargetType.END_APPROVED, null, null, true, 1);
        var rule = new Transition("review", TargetType.END_APPROVED, null, predicate, false, 2);
        var wrongOrder = new Draft(0L, schema, "review", null, List.of(review()), List.of(end, rule));
        assertEquals("steps.review", validator.validate(wrongOrder, true).getFirst().path());

        var duplicate = new Draft(0L, schema, "review", null, List.of(review()), List.of(
                end, new Transition("review", TargetType.END_APPROVED, null, predicate, false, 1)));
        assertEquals("transitions[1].priority", validator.validate(duplicate, true).getFirst().path());
    }

    private Step review() {
        return new Step("review", "Review", 1, AssigneeType.REQUESTER_MANAGER, null, null, 24, true);
    }
}
