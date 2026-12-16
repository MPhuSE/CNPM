package com.flowops.requests.api.dto;

import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;
import java.util.List;

public final class RequestRevisionDto {
    private RequestRevisionDto() {}

    @Schema(name = "RequestRevisionSummary")
    public record Summary(String id, String requestId, int revisionNo, Instant submittedAt,
                          String submittedByName, JsonNode changedFields, boolean restartRequired,
                          String resumeStepId, String resumeStepKey, String resumeStepName) {}

    @Schema(name = "RequestRevisionDetail")
    public record Detail(String id, String requestId, int revisionNo, Instant submittedAt,
                         String submittedByName, JsonNode changedFields, boolean restartRequired,
                         String resumeStepId, String resumeStepKey, String resumeStepName,
                         JsonNode formData, JsonNode formSchema, List<EffectiveApproval> effectiveApprovals) {
        public Detail(Summary summary, JsonNode formData, JsonNode formSchema, List<EffectiveApproval> effectiveApprovals) {
            this(summary.id(), summary.requestId(), summary.revisionNo(), summary.submittedAt(),
                    summary.submittedByName(), summary.changedFields(), summary.restartRequired(),
                    summary.resumeStepId(), summary.resumeStepKey(), summary.resumeStepName(),
                    formData, formSchema, effectiveApprovals);
        }
    }

    public record EffectiveApproval(String workflowStepId, String stepKey, String stepName,
                                    String sourceTaskId, boolean isInherited, Instant createdAt) {}
}
