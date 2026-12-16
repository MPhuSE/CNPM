package com.flowops.workflowruntime;

import com.flowops.workflowconfig.domain.SlaCalendar;
import org.junit.jupiter.api.Test;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SlaCalendarTest {
    @Test
    void workingHoursSkipTheWeekendAndConfiguredHoliday() {
        var calendar = new SlaCalendar("Asia/Ho_Chi_Minh", LocalTime.of(8, 0), LocalTime.of(17, 0),
                Set.of(DayOfWeek.SATURDAY, DayOfWeek.SUNDAY), Set.of(LocalDate.parse("2026-12-21")));
        assertTrue(calendar.valid());
        assertEquals(Instant.parse("2026-12-22T03:00:00Z"), calendar.deadline(Instant.parse("2026-12-18T09:00:00Z"), 3));
    }
}
