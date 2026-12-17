package com.flowops.notifications.api.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.PositiveOrZero;

public record NotificationPageQuery(Boolean unread, @PositiveOrZero Integer page,
                                    @Min(1) @Max(100) Integer size) {
    public NotificationPageQuery {
        if (page == null) page = 0;
        if (size == null) size = 20;
    }
}
