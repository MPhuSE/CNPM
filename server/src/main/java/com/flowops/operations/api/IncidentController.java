package com.flowops.operations.api;

import com.flowops.operations.api.dto.IncidentDto;
import com.flowops.operations.api.dto.IncidentDetailDto;
import com.flowops.operations.api.dto.RecoverIncidentRequest;
import com.flowops.approvals.application.TaskService;
import com.flowops.shared.infrastructure.SecurityUtils;
import jakarta.validation.Valid;
import java.util.UUID;
import com.flowops.operations.application.IncidentService;
import com.flowops.shared.application.dto.PageResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/incidents")
@Tag(name = "Incidents", description = "Quản lý sự cố vận hành hệ thống (Dành cho Admin)")
public class IncidentController {
    public IncidentController(IncidentService incidentService, TaskService tasks) {
        this.incidentService = incidentService;
        this.tasks = tasks;
    }


    private final IncidentService incidentService;
    private final TaskService tasks;

    @PostMapping("/{id}/recover")
    public ResponseEntity<Void> recover(@PathVariable Long id, @RequestHeader("Idempotency-Key") UUID key,
                                        @Valid @RequestBody RecoverIncidentRequest command) {
        tasks.recoverRouting(id, command, SecurityUtils.getRequiredCurrentUserId(), key);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    public ResponseEntity<IncidentDetailDto> getIncidentDetail(@PathVariable Long id) {
        return ResponseEntity.ok(incidentService.getIncidentDetail(id, SecurityUtils.getRequiredCurrentUserId()));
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

}
