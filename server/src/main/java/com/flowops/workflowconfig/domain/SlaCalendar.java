package com.flowops.workflowconfig.domain;

import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Set;

public record SlaCalendar(String zone, LocalTime opensAt, LocalTime closesAt,
                          Set<DayOfWeek> weekends, Set<LocalDate> holidays) {
    public boolean valid() {
        if (zone == null || opensAt == null || closesAt == null || !opensAt.isBefore(closesAt)
                || weekends == null || weekends.size() >= DayOfWeek.values().length || holidays == null) return false;
        try {
            ZoneId.of(zone);
            return weekends.stream().noneMatch(java.util.Objects::isNull)
                    && holidays.stream().noneMatch(java.util.Objects::isNull);
        } catch (java.time.DateTimeException invalidZone) {
            return false;
        }
    }

    public Instant deadline(Instant start, int hours) {
        var zoneId = ZoneId.of(zone);
        var date = start.atZone(zoneId).toLocalDate();
        var remaining = Duration.ofHours(hours);
        while (true) {
            if (!weekends.contains(date.getDayOfWeek()) && !holidays.contains(date)) {
                var opening = date.atTime(opensAt).atZone(zoneId).toInstant();
                var closing = date.atTime(closesAt).atZone(zoneId).toInstant();
                var cursor = start.isAfter(opening) ? start : opening;
                if (cursor.isBefore(closing)) {
                    var available = Duration.between(cursor, closing);
                    if (remaining.compareTo(available) <= 0) return cursor.plus(remaining);
                    remaining = remaining.minus(available);
                }
            }
            date = date.plusDays(1);
        }
    }
}
