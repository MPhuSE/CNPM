package com.flowops.requests.api;

import com.flowops.requests.api.dto.*;
import com.flowops.reporting.api.TableExport;
import com.flowops.requests.application.RequestService;
import com.flowops.requests.domain.RequestListMode;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.workflowconfig.domain.WorkflowKind;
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
    @Operation(summary = "Lấy danh sách hồ sơ của người dùng hiện tại")
    @org.springframework.transaction.annotation.Transactional(readOnly = true,
            isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public ResponseEntity<?> getMyRequests(
            @RequestParam(required = false) RequestStatus status,
            @RequestParam(required = false) String workflow,
            @RequestParam(required = false) WorkflowKind kind,
            @RequestParam(defaultValue = "MINE") RequestListMode scope,
            @RequestParam(required = false) LocalDate from,
            @RequestParam(required = false) LocalDate to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) TableExport.Format format
    ) {
        Long requesterId = SecurityUtils.getRequiredCurrentUserId();
        if (format != null) {
            var rows = TableExport.allPages(index -> requestService.getRequests(requesterId, status,
                    workflow, from, to, index, 100, kind, scope));
            return TableExport.write(format, "requests", TableExport.row("ID", "Mã hồ sơ", "Tiêu đề", "Mẫu",
                    "Người gửi", "Trạng thái", "Gửi lần đầu", "Gửi gần nhất", "Hoàn thành"),
                    rows.stream().map(row -> TableExport.row(row.getId(), row.getRequestCode(), row.getTitle(),
                            row.getWorkflowName(), row.getRequesterName(), row.getStatus(), row.getFirstSubmittedAt(),
                            row.getLastSubmittedAt(), row.getCompletedAt())).toList());
        }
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

    @GetMapping("/{id}/stage-attempts")
    public ResponseEntity<?> getStageAttempts(@PathVariable Long id,
                                               @RequestParam(required = false) TableExport.Format format) {
        var attempts = requestService.getStageAttempts(id, SecurityUtils.getRequiredCurrentUserId());
        if (format == null) return ResponseEntity.ok(attempts);
        return TableExport.write(format, "stage-attempts", TableExport.row("Mã giai đoạn", "Giai đoạn", "Lần",
                "Trạng thái", "Bắt đầu", "Kết thúc", "Hạn", "Kết quả"),
                attempts.stream().map(row -> TableExport.row(row.stepKey(), row.stepName(), row.attempt(),
                        row.status(), row.startedAt(), row.completedAt(), row.dueAt(),
                        row.results().stream().map(result -> result.label() + " = " + result.value().asText())
                                .collect(java.util.stream.Collectors.joining("\n")))).toList());
    }

    @PostMapping(value = "/{id}/attachments", consumes = org.springframework.http.MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<com.flowops.requests.application.RequestAttachments.Reference> uploadAttachment(
            @PathVariable long id, @RequestParam String field, @RequestParam org.springframework.web.multipart.MultipartFile file)
            throws java.io.IOException {
        return ResponseEntity.status(HttpStatus.CREATED).body(requestService.uploadAttachment(id, field,
                SecurityUtils.getRequiredCurrentUserId(), file.getOriginalFilename(), file.getBytes()));
    }

    @GetMapping("/{id}/attachments/{file}")
    public ResponseEntity<byte[]> downloadAttachment(@PathVariable long id, @PathVariable UUID file,
                                                       @RequestParam(required = false) Long revisionId) {
        var download = requestService.downloadAttachment(id, revisionId, file, SecurityUtils.getRequiredCurrentUserId());
        return ResponseEntity.ok()
                .contentType(org.springframework.http.MediaType.parseMediaType(download.mediaType()))
                .header("Content-Disposition", org.springframework.http.ContentDisposition.attachment()
                        .filename(download.name(), java.nio.charset.StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .cacheControl(org.springframework.http.CacheControl.noStore())
                .body(download.bytes());
    }
}
