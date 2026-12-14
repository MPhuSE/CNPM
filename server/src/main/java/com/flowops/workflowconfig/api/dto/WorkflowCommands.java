package com.flowops.workflowconfig.api.dto;

import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.workflowconfig.domain.AssigneeType;
import com.flowops.workflowconfig.domain.TargetType;
import jakarta.validation.constraints.*;
import java.util.List;

public final class WorkflowCommands {
    private WorkflowCommands() {}

    public record CreateDefinition(@NotBlank @Size(max = 100) String code,
                                   @NotBlank @Size(max = 200) String name, String description) {}
    public record UpdateDefinition(@NotBlank @Size(max = 200) String name, String description,
                                   @NotNull Boolean active, @NotNull Long lockVersion) {}
    public record CreateVersion(Long cloneFromVersionId) {}
    public record VersionCommand(@NotNull Long lockVersion) {}
    public record Draft(@NotNull Long lockVersion, @NotNull JsonNode formSchema, String startStepKey,
                        String changeNote, @NotNull List<Step> steps, @NotNull List<Transition> transitions,
                        ExecutionGraph graph) implements StrictCommand {
        public Draft(Long lockVersion, JsonNode formSchema, String startStepKey, String changeNote,
                     List<Step> steps, List<Transition> transitions) {
            this(lockVersion, formSchema, startStepKey, changeNote, steps, transitions, null);
        }
    }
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
