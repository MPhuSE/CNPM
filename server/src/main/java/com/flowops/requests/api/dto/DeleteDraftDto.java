package com.flowops.requests.api.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;

public record DeleteDraftDto(@NotNull @PositiveOrZero Long requestVersion) {}
