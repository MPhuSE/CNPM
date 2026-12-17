package com.flowops.requests.api;

import com.flowops.requests.api.dto.*;
import com.flowops.requests.application.RequestService;
import com.flowops.requests.domain.RequestListMode;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.workflowconfig.domain.WorkflowKind;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.infrastructure.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;
import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/v1/requests")
@Tag(name = "Requests", description = "Quản lý vòng đời hồ sơ: Tạo nháp, Gửi, Bổ sung, Hủy")
public class RequestController {
    public RequestController(RequestService requestService) {
        this.requestService = requestService;
    }


    private final RequestService requestService;

    @GetMapping
    @Operation(summary = "Lấy danh sách hồ sơ trong phạm vi được phép")
    public ResponseEntity<PageResponse<RequestSummaryDto>> getRequests(
            @RequestParam(required = false) RequestStatus status,
            @RequestParam(required = false) String workflow,
            @RequestParam(required = false) WorkflowKind kind,
            @RequestParam(defaultValue = "MINE") RequestListMode scope,
            @RequestParam(required = false) LocalDate from,
            @RequestParam(required = false) LocalDate to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size
    ) {
        Long requesterId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(requestService.getRequests(requesterId, status, workflow, from, to, page, size, kind, scope));
    }

    @GetMapping("/{id}")
    @Operation(summary = "Xem chi tiết một hồ sơ")
    public ResponseEntity<RequestDetailDto> getRequestDetail(@PathVariable Long id) {
        Long callerId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(requestService.getRequestDetail(id, callerId));
    }

    @PostMapping
    @Operation(summary = "Tạo bản nháp hồ sơ mới (DRAFT)")
    public ResponseEntity<RequestDetailDto> createDraft(@Valid @RequestBody CreateDraftRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) UUID key) {
        Long requesterId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.status(HttpStatus.CREATED).body(requestService.createDraft(request, requesterId, key));
    }

    @PatchMapping("/{id}/draft")
    @Operation(summary = "Cập nhật bản nháp hồ sơ")
    public ResponseEntity<RequestDetailDto> updateDraft(
            @PathVariable Long id,
            @Valid @RequestBody UpdateDraftDto dto
    ) {
        Long requesterId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(requestService.updateDraft(id, dto, requesterId));
    }

    @PatchMapping("/{id}/edit")
    @Operation(summary = "Lưu bản bổ sung của hồ sơ bị trả lại")
    public RequestDetailDto updateReturned(@PathVariable Long id, @Valid @RequestBody UpdateDraftDto dto) {
        return requestService.updateReturned(id, dto, SecurityUtils.getRequiredCurrentUserId());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Xóa nháp chưa từng gửi")
    public void deleteDraft(@PathVariable Long id, @Valid @RequestBody DeleteDraftDto dto) {
        requestService.deleteDraft(id, dto, SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/{id}/edit")
    public RequestWorkingCopyDto getWorkingCopy(@PathVariable Long id) {
        return requestService.getWorkingCopy(id, SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/{id}/revisions")
    public List<RequestRevisionDto.Summary> getRevisions(@PathVariable Long id) {
        return requestService.getRevisions(id, SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/{id}/revisions/{revisionId}")
    public RequestRevisionDto.Detail getRevisionDetail(@PathVariable Long id, @PathVariable Long revisionId) {
        return requestService.getRevisionDetail(id, revisionId, SecurityUtils.getRequiredCurrentUserId());
    }

    @GetMapping("/{id}/timeline")
    public Object getTimeline(@PathVariable Long id, @RequestParam(required = false) Long revisionId,
                              @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return requestService.getTimeline(id, revisionId, SecurityUtils.getRequiredCurrentUserId(), page, size);
    }

    @PostMapping("/{id}/draft-version")
    public RequestDetailDto migrateDraft(@PathVariable Long id, @Valid @RequestBody DraftVersionCommand command,
                                        @RequestHeader(value = "Idempotency-Key", required = false) UUID key) {
        return requestService.migrateDraft(id, command, SecurityUtils.getRequiredCurrentUserId(), key);
    }

    @PostMapping("/{id}/submit")
    @Operation(summary = "Gửi hồ sơ lần đầu để phê duyệt")
    public ResponseEntity<RequestDetailDto> submitRequest(
            @PathVariable Long id,
            @RequestHeader("Idempotency-Key") UUID commandKey,
            @Valid @RequestBody SubmitRequestDto dto
    ) {
        Long requesterId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(requestService.submitRequest(id, dto, requesterId, commandKey));
    }

    @PostMapping("/{id}/resubmit")
    @Operation(summary = "Gửi lại hồ sơ sau khi bổ sung (RETURNED -> PENDING)")
    public ResponseEntity<RequestDetailDto> resubmitRequest(
            @PathVariable Long id,
            @RequestHeader("Idempotency-Key") UUID key,
            @Valid @RequestBody ResubmitRequestDto dto
    ) {
        Long requesterId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(requestService.resubmitRequest(id, dto, requesterId, key));
    }

    @PostMapping("/{id}/cancel")
    @Operation(summary = "Hủy hồ sơ")
    public ResponseEntity<RequestDetailDto> cancelRequest(
            @PathVariable Long id,
            @RequestHeader("Idempotency-Key") UUID commandKey,
            @Valid @RequestBody CancelRequestDto dto
    ) {
        Long requesterId = SecurityUtils.getRequiredCurrentUserId();
        return ResponseEntity.ok(requestService.cancelRequest(id, dto, requesterId, commandKey));
    }

    @GetMapping("/{id}/execution")
    public java.util.List<com.flowops.workflowruntime.application.ExecutionRuntime.RunStep> getExecution(@PathVariable Long id) {
        return requestService.getExecution(id, SecurityUtils.getRequiredCurrentUserId());
    }
}
