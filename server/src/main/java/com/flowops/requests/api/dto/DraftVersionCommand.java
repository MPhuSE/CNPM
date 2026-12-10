package com.flowops.requests.api.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;

public record DraftVersionCommand(@NotNull @Positive Long targetVersionId,
                                  @NotNull @PositiveOrZero Long requestVersion,
                                  @NotNull @PositiveOrZero Long editVersion) {}
