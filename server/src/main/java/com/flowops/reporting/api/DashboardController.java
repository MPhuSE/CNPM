package com.flowops.reporting.api;

import com.flowops.reporting.api.dto.DashboardDrillDownItemDto;
import com.flowops.reporting.api.dto.DashboardMetricsDto;
import com.flowops.reporting.application.DashboardService;
import com.flowops.reporting.domain.DashboardMetricKey;
import com.flowops.shared.application.dto.PageResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.time.LocalDate;

@RestController
@RequestMapping("/api/v1/dashboard")
@Tag(name = "Dashboard", description = "Số liệu vận hành và báo cáo tổng quan (Dành cho Admin)")
public class DashboardController {

    private final DashboardService dashboardService;

    public DashboardController(DashboardService dashboardService) {
        this.dashboardService = dashboardService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Lấy tổng hợp số liệu vận hành và SLA theo chuẩn UTC+7 (first_submitted_at)")
    public ResponseEntity<DashboardMetricsDto> getDashboardMetrics(
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
            @RequestParam(required = false) Long workflowId,
            @RequestParam(required = false) Instant asOf
    ) {
        return ResponseEntity.ok(dashboardService.getMetrics(fromDate, toDate, workflowId, asOf));
    }

    @GetMapping("/drill-down")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Xem danh sách chi tiết (drill-down) khớp bộ lọc & thời điểm tham chiếu của thẻ metric")
    public ResponseEntity<PageResponse<DashboardDrillDownItemDto>> getDrillDown(
            @RequestParam DashboardMetricKey metric,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
            @RequestParam(required = false) Long workflowId,
            @RequestParam(required = false) Instant asOf,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return ResponseEntity.ok(dashboardService.getDrillDown(metric, fromDate, toDate, workflowId, asOf, page, size));
    }
}
