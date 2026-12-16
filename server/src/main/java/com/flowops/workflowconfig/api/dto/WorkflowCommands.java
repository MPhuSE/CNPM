package com.flowops.workflowconfig.api.dto;

import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import com.fasterxml.jackson.databind.ser.std.ToStringSerializer;
import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.domain.TargetType;
import com.flowops.workflowconfig.domain.WorkflowKind;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.Map;

public final class WorkflowCommands {
    private WorkflowCommands() {}

    public record CreateDefinition(@NotBlank @Size(max = 100) String code,
                                   @NotBlank @Size(max = 200) String name, String description, WorkflowKind kind) {
        public CreateDefinition(String code, String name, String description) {
            this(code, name, description, null);
        }
    }
    public record UpdateDefinition(@NotBlank @Size(max = 200) String name, String description,
                                   @NotNull Boolean active, @NotNull Long lockVersion) {}
    public record CreateVersion(Long cloneFromVersionId) {}
    public record VersionCommand(@NotNull Long lockVersion) {}
    public record Draft(@NotNull Long lockVersion, @NotNull JsonNode formSchema, String startStepKey,
                        String changeNote, @NotNull List<Step> steps, @NotNull List<Transition> transitions,
                        ExecutionGraph graph, Handoff handoff, com.flowops.workflowconfig.domain.SlaCalendar slaCalendar)
            implements StrictCommand {
        public Draft(Long lockVersion, JsonNode formSchema, String startStepKey, String changeNote,
                     List<Step> steps, List<Transition> transitions, ExecutionGraph graph, Handoff handoff) {
            this(lockVersion, formSchema, startStepKey, changeNote, steps, transitions, graph, handoff, null);
        }
        public Draft(Long lockVersion, JsonNode formSchema, String startStepKey, String changeNote,
                     List<Step> steps, List<Transition> transitions) {
            this(lockVersion, formSchema, startStepKey, changeNote, steps, transitions, null, null);
        }
        public Draft(Long lockVersion, JsonNode formSchema, String startStepKey, String changeNote,
                     List<Step> steps, List<Transition> transitions, ExecutionGraph graph) {
            this(lockVersion, formSchema, startStepKey, changeNote, steps, transitions, graph, null);
        }
    }
    public record Handoff(@JsonSerialize(using = ToStringSerializer.class) Long targetVersionId,
                          Map<String, String> fieldMapping) {}
    public record Step(String stepKey, String stepName, Integer displayOrder, AssigneeType assigneeType,
                       Long assigneeUserId, Long assigneeGroupId, Integer slaHours, Boolean allowRequestChanges) implements StrictCommand {}
    public record Transition(String fromStepKey, TargetType targetType, String toStepKey,
                             JsonNode conditionExpression, Boolean isDefault, Integer priority) implements StrictCommand {}
    public interface StrictCommand {
        @JsonAnySetter
        default void rejectUnknownProperty(String name, JsonNode ignored) {
            throw new IllegalArgumentException("Unknown configuration property: " + name);
        }
    }

    public record Violation(String path, String message) {}
}
