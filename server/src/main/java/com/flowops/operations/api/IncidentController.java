package com.flowops.operations.api;

import com.flowops.operations.api.dto.IncidentDetailDto;
import com.flowops.operations.api.dto.IncidentDto;
import com.flowops.operations.api.dto.RecoverIncidentRequest;
import com.flowops.operations.application.IncidentService;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.infrastructure.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/incidents")
@Tag(name = "Incidents", description = "Quản lý sự cố vận hành hệ thống (Dành cho Admin)")
public class IncidentController {

    private final IncidentService incidentService;

    public IncidentController(IncidentService incidentService) {
        this.incidentService = incidentService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Lấy danh sách các sự cố vận hành")
    public ResponseEntity<PageResponse<IncidentDto>> getIncidents(
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        return ResponseEntity.ok(incidentService.getIncidents(status, page, size));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Xem chi tiết sự cố vận hành và dấu vết lỗi an toàn (Dành cho Admin)")
    public ResponseEntity<IncidentDetailDto> getIncidentDetail(@PathVariable Long id) {
        Long adminId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(incidentService.getIncidentDetail(id, adminId));
    }

    @PostMapping("/{id}/recover")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Khôi phục sự cố vận hành trên phiên bản quy trình đã ghim (Dành cho Admin)")
    public ResponseEntity<IncidentDetailDto> recoverIncident(
            @PathVariable Long id,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody RecoverIncidentRequest req
    ) {
        Long adminId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(incidentService.recoverIncident(id, req, adminId, idempotencyKey));
    }
}
