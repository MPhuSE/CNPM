package com.flowops.shared.infrastructure;

import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import com.flowops.identity.application.RateLimitException;
import com.flowops.identity.application.PasswordPolicyException;
import com.flowops.organization.application.OrganizationInputException;
import com.flowops.organization.application.TaskImpactUnavailableException;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.validation.FieldError;
import org.springframework.web.ErrorResponse;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import com.flowops.workflowconfig.application.WorkflowValidationException;
import org.springframework.http.converter.HttpMessageNotReadableException;

import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@RestControllerAdvice
public class GlobalExceptionHandler {
    @ExceptionHandler(software.amazon.awssdk.core.exception.SdkException.class)
    public ResponseEntity<ErrorResponseDto> handleStorageUnavailable(software.amazon.awssdk.core.exception.SdkException ex) {
        String trace = UUID.randomUUID().toString();
        org.slf4j.LoggerFactory.getLogger(GlobalExceptionHandler.class).warn("Attachment storage request failed [{}]", trace, ex);
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(ErrorResponseDto.builder()
                .code("ATTACHMENT_STORAGE_UNAVAILABLE").message("Kho lưu trữ chứng từ tạm thời chưa sẵn sàng")
                .traceId(trace).build());
    }

    @ExceptionHandler(org.springframework.web.multipart.MaxUploadSizeExceededException.class)
    public ResponseEntity<ErrorResponseDto> handleUploadTooLarge() {
        return ResponseEntity.status(413).body(ErrorResponseDto.builder().code("ATTACHMENT_TOO_LARGE")
                .message("Tệp vượt quá giới hạn 10 MB").traceId(UUID.randomUUID().toString()).build());
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ErrorResponseDto> handleInvalidParameter(MethodArgumentTypeMismatchException ex) {
        return ResponseEntity.badRequest().body(ErrorResponseDto.builder().code("INVALID_INPUT")
                .message("Tham số không hợp lệ: " + ex.getName()).traceId(UUID.randomUUID().toString()).build());
    }

    @ExceptionHandler(OrganizationInputException.class)
    public ResponseEntity<ErrorResponseDto> handleOrganizationInput(OrganizationInputException ex) {
        return ResponseEntity.badRequest().body(ErrorResponseDto.builder().code("INVALID_INPUT")
                .message(ex.getMessage()).traceId(UUID.randomUUID().toString()).build());
    }

    @ExceptionHandler(TaskImpactUnavailableException.class)
    public ResponseEntity<ErrorResponseDto> handleTaskImpactUnavailable(TaskImpactUnavailableException ex) {
        return ResponseEntity.status(503).body(ErrorResponseDto.builder().code("TASK_IMPACT_UNAVAILABLE")
                .message(ex.getMessage()).traceId(UUID.randomUUID().toString()).build());
    }

    @ExceptionHandler(RateLimitException.class)
    public ResponseEntity<ErrorResponseDto> handleRateLimit(RateLimitException ex) {
        return ResponseEntity.status(429).header(HttpHeaders.RETRY_AFTER, String.valueOf(ex.getRetryAfterSeconds()))
                .body(ErrorResponseDto.builder().code("RATE_LIMITED").message(ex.getMessage())
                        .traceId(UUID.randomUUID().toString()).build());
    }

    @ExceptionHandler(PasswordPolicyException.class)
    public ResponseEntity<ErrorResponseDto> handleBadInput(PasswordPolicyException ex) {
        return ResponseEntity.badRequest().body(ErrorResponseDto.builder().code("INVALID_INPUT")
                .message("Dữ liệu đầu vào không hợp lệ").traceId(UUID.randomUUID().toString()).build());
    }

    @ExceptionHandler(EntityNotFoundException.class)
    public ResponseEntity<ErrorResponseDto> handleNotFound(EntityNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(
                ErrorResponseDto.builder()
                        .code(ex.getCode())
                        .message(ex.getMessage())
                        .traceId(UUID.randomUUID().toString())
                        .build()
        );
    }

    @ExceptionHandler(ConcurrencyConflictException.class)
    public ResponseEntity<ErrorResponseDto> handleConflict(ConcurrencyConflictException ex) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(
                ErrorResponseDto.builder()
                        .code(ex.getCode())
                        .message(ex.getMessage())
                        .traceId(UUID.randomUUID().toString())
                        .build()
        );
    }

    @ExceptionHandler(ForbiddenActionException.class)
    public ResponseEntity<ErrorResponseDto> handleForbidden(ForbiddenActionException ex) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(
                ErrorResponseDto.builder()
                        .code(ex.getCode())
                        .message(ex.getMessage())
                        .traceId(UUID.randomUUID().toString())
                        .build()
        );
    }

    @ExceptionHandler(WorkflowValidationException.class)
    public ResponseEntity<ErrorResponseDto> handleWorkflowValidation(WorkflowValidationException ex) {
        return ResponseEntity.unprocessableEntity().body(ErrorResponseDto.builder()
                .code(ex.getCode()).message(ex.getMessage()).traceId(UUID.randomUUID().toString())
                .details(ex.getViolations().stream().map(v -> ErrorResponseDto.ErrorDetail.builder()
                        .field(v.path()).reason(v.message()).build()).toList()).build());
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ErrorResponseDto> handleUnreadableInput(HttpMessageNotReadableException ex) {
        return ResponseEntity.badRequest().body(ErrorResponseDto.builder().code("INVALID_INPUT")
                .message("Dữ liệu đầu vào không hợp lệ").traceId(UUID.randomUUID().toString()).build());
    }

    @ExceptionHandler(BusinessRuleException.class)
    public ResponseEntity<ErrorResponseDto> handleBusinessRule(BusinessRuleException ex) {
        return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(
                ErrorResponseDto.builder()
                        .code(ex.getCode())
                        .message(ex.getMessage())
                        .traceId(UUID.randomUUID().toString())
                        .build()
        );
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponseDto> handleValidation(MethodArgumentNotValidException ex) {
        List<ErrorResponseDto.ErrorDetail> details = ex.getBindingResult().getFieldErrors().stream()
                .map(err -> ErrorResponseDto.ErrorDetail.builder()
                        .field(err.getField())
                        .reason(err.getDefaultMessage())
                        .build())
                .collect(Collectors.toList());

        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
                ErrorResponseDto.builder()
                        .code("INVALID_INPUT")
                        .message("Dữ liệu đầu vào không hợp lệ")
                        .details(details)
                        .traceId(UUID.randomUUID().toString())
                        .build()
        );
    }

    @ExceptionHandler(MissingRequestHeaderException.class)
    public ResponseEntity<ErrorResponseDto> handleMissingHeader(MissingRequestHeaderException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
                ErrorResponseDto.builder()
                        .code("MISSING_HEADER")
                        .message("Thiếu header bắt buộc: " + ex.getHeaderName())
                        .traceId(UUID.randomUUID().toString())
                        .build()
        );
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ErrorResponseDto> handleAccessDenied(AccessDeniedException ex) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(
                ErrorResponseDto.builder()
                        .code("ACCESS_DENIED")
                        .message("Bạn không có quyền thực hiện hành động này")
                        .traceId(UUID.randomUUID().toString())
                        .build()
        );
    }

    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<ErrorResponseDto> handleAuth(AuthenticationException ex) {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(
                ErrorResponseDto.builder()
                        .code("UNAUTHORIZED")
                        .message("Xác thực không thành công hoặc phiên đã hết hạn")
                        .traceId(UUID.randomUUID().toString())
                        .build()
        );
    }

    @ExceptionHandler({HttpRequestMethodNotSupportedException.class, NoResourceFoundException.class})
    public ResponseEntity<ErrorResponseDto> handleUnsupportedRoute(ErrorResponse error) {
        boolean methodNotAllowed = error.getStatusCode().value() == HttpStatus.METHOD_NOT_ALLOWED.value();
        return ResponseEntity.status(error.getStatusCode()).headers(error.getHeaders()).body(
                ErrorResponseDto.builder()
                        .code(methodNotAllowed ? "METHOD_NOT_ALLOWED" : "NOT_FOUND")
                        .message(methodNotAllowed ? "Phương thức HTTP không được hỗ trợ" : "Không tìm thấy tài nguyên")
                        .traceId(UUID.randomUUID().toString())
                        .build()
        );
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponseDto> handleGeneric(Exception ex) {
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(
                ErrorResponseDto.builder()
                        .code("INTERNAL_ERROR")
                        .message("Đã xảy ra sự cố nội bộ trên máy chủ")
                        .traceId(UUID.randomUUID().toString())
                        .build()
        );
    }
}
