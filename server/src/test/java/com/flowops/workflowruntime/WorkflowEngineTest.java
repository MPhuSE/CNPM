package com.flowops.workflowruntime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.approvals.domain.AssignmentState;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.requests.infrastructure.persistence.RequestRevisionJpaEntity;
import com.flowops.workflowconfig.domain.TargetType;
import com.flowops.workflowconfig.infrastructure.persistence.*;
import com.flowops.workflowruntime.application.AssignmentResolver;
import com.flowops.workflowruntime.application.RuleEvaluator;
import com.flowops.workflowruntime.application.WorkflowEngine;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class WorkflowEngineTest {
    private static final String RULE = """
            {"field":"amount","op":"GTE","value":10}
            """;
    private final SpringDataWorkflowTransitionRepository repository = mock(SpringDataWorkflowTransitionRepository.class);
    private final WorkflowEngine engine = new WorkflowEngine(repository, new RuleEvaluator(new ObjectMapper()), new AssignmentResolver());
    private final WorkflowVersionJpaEntity version = new WorkflowVersionJpaEntity();
    private final RequestJpaEntity request = new RequestJpaEntity();
    private final RequestRevisionJpaEntity revision = new RequestRevisionJpaEntity();
    private final WorkflowStepJpaEntity start = new WorkflowStepJpaEntity();

    @BeforeEach
    void setup() {
        version.setId(1L);
        version.setFormSchema("""
                {"fields":[{"key":"amount","type":"number"}]}
                """);
        request.setWorkflowVersion(version);
        start.setId(10L);
        start.setWorkflowVersion(version);
        revision.setFormData("{\"amount\":12}");
    }

    @Test
    void choosesHighestPriorityMatchThenDefault() {
        var next = new WorkflowStepJpaEntity();
        next.setId(20L);
        next.setWorkflowVersion(version);
        next.setAssigneeType(AssigneeType.GROUP);
        when(repository.findByFromStepIdOrderByPriorityAsc(start.getId())).thenReturn(List.of(
                edge(TargetType.STEP, next, false, 1, RULE), end()));

        var step = engine.evaluateNext(start, request, revision);
        assertSame(next, step.getNextStep());
        assertFalse(step.isEndApproved());
        assertEquals(AssignmentState.NEEDS_ASSIGNMENT, step.getAssignmentState());

        revision.setFormData("{\"amount\":1}");
        assertTrue(engine.evaluateNext(start, request, revision).isEndApproved());
    }

    @Test
    void rejectsCrossVersionTargetAndMissingStepTarget() {
        var foreignVersion = new WorkflowVersionJpaEntity();
        foreignVersion.setId(2L);
        var foreignStep = new WorkflowStepJpaEntity();
        foreignStep.setId(20L);
        foreignStep.setWorkflowVersion(foreignVersion);
        assertRoutingError(edge(TargetType.STEP, foreignStep, false, 1, RULE), end());
        assertRoutingError(edge(TargetType.STEP, null, false, 1, RULE), end());
    }

    @Test
    void rejectsBadDataMisorderedDefaultAndUnmatchedRules() {
        revision.setFormData("{\"amount\":\"12\"}");
        assertRoutingError(edge(TargetType.END_APPROVED, null, false, 1, RULE), end());
        revision.setFormData("{\"amount\":1}");
        assertRoutingError(edge(TargetType.END_APPROVED, null, false, 1, RULE));
        assertRoutingError(edge(TargetType.END_APPROVED, null, true, 1, "{}"),
                edge(TargetType.END_APPROVED, null, false, 2, RULE));
    }

    private void assertRoutingError(WorkflowTransitionJpaEntity... edges) {
        when(repository.findByFromStepIdOrderByPriorityAsc(start.getId())).thenReturn(List.of(edges));
        RoutingResult result = engine.evaluateNext(start, request, revision);
        assertTrue(result.isRoutingError());
        assertFalse(result.isEndApproved());
        assertNull(result.getNextStep());
    }

    private WorkflowTransitionJpaEntity end() {
        return edge(TargetType.END_APPROVED, null, true, 2, "{}");
    }

    private WorkflowTransitionJpaEntity edge(TargetType target, WorkflowStepJpaEntity next, boolean fallback,
                                              int priority, String condition) {
        var edge = new WorkflowTransitionJpaEntity();
        edge.setWorkflowVersion(version);
        edge.setFromStep(start);
        edge.setTargetType(target);
        edge.setToStep(next);
        edge.setIsDefault(fallback);
        edge.setPriority(priority);
        edge.setConditionExpression(condition);
        return edge;
    }
}
