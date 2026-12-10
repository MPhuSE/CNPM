package com.flowops.operations.api;

import com.flowops.operations.api.dto.CoordinationItemDto;
import com.flowops.operations.application.CoordinationService;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.infrastructure.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/coordination")
@Tag(name = "Coordination", description = "Hàng đợi điều phối & xử lý sự cố (Dành cho Admin)")
public class CoordinationController {

    private final CoordinationService coordinationService;

    public CoordinationController(CoordinationService coordinationService) {
        this.coordinationService = coordinationService;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('ROLE_ADMIN')")
    @Operation(summary = "Lấy hàng đợi điều phối hợp nhất (1 dòng/hồ sơ, bộ lọc độc lập theo trạng thái, cờ sự cố và quá hạn SLA)")
    public ResponseEntity<PageResponse<CoordinationItemDto>> getCoordinationQueue(
            @RequestParam(required = false) RequestStatus requestStatus,
            @RequestParam(required = false) String flag,
            @RequestParam(required = false) Boolean overdue,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        Long adminId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(coordinationService.getCoordinationQueue(requestStatus, flag, overdue, adminId, page, size));
    }
}
