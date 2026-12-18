package com.flowops.requests.api.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;

import java.time.Instant;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record RequestWorkingCopyDto(String requestId, JsonNode formData, Long requestVersion, Long editVersion,
                                    Instant updatedAt, String baseRevisionId, Integer baseRevisionNo,
                                    String returnReason, String returnedByName, String returnedStepName) {}
