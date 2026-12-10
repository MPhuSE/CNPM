package com.flowops.reporting.application;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
import com.flowops.reporting.api.dto.DashboardDrillDownItemDto;
import com.flowops.reporting.api.dto.DashboardMetricsDto;
import com.flowops.reporting.domain.DashboardMetricKey;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class DashboardService {

    public static final ZoneId HCM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final SpringDataRequestRepository requestRepository;
    private final SpringDataTaskRepository taskRepository;
    private final SpringDataIncidentRepository incidentRepository;

    public DashboardService(
            SpringDataRequestRepository requestRepository,
            SpringDataTaskRepository taskRepository,
            SpringDataIncidentRepository incidentRepository
    ) {
        this.requestRepository = requestRepository;
        this.taskRepository = taskRepository;
        this.incidentRepository = incidentRepository;
    }

    @Transactional(readOnly = true)
    public DashboardMetricsDto getMetrics(LocalDate fromDate, LocalDate toDate, Long workflowId, Instant asOf) {
        DateWindow window = resolveDateWindow(fromDate, toDate);
        Instant refTime = asOf != null ? asOf : Instant.now();
        Instant dueSoonLimit = refTime.plus(4, ChronoUnit.HOURS);

        List<RequestJpaEntity> filteredRequests = loadFilteredSubmittedRequests(window, workflowId);
        Set<Long> matchedRequestIds = filteredRequests.stream().map(RequestJpaEntity::getId).collect(Collectors.toSet());

        long pendingReq = filteredRequests.stream().filter(r -> r.getStatus() == RequestStatus.PENDING).count();
        long approvedReq = filteredRequests.stream().filter(r -> r.getStatus() == RequestStatus.APPROVED).count();
        long rejectedReq = filteredRequests.stream().filter(r -> r.getStatus() == RequestStatus.REJECTED).count();
        long returnedReq = filteredRequests.stream().filter(r -> r.getStatus() == RequestStatus.RETURNED).count();
        long cancelledReq = filteredRequests.stream().filter(r -> r.getStatus() == RequestStatus.CANCELLED).count();

        List<TaskJpaEntity> filteredPendingTasks = taskRepository.findByStatus(TaskStatus.PENDING).stream()
                .filter(t -> matchedRequestIds.contains(t.getRequest().getId()))
                .toList();

        long dueSoonTasks = filteredPendingTasks.stream()
                .filter(t -> isDueSoon(t, refTime, dueSoonLimit))
                .count();
        long overdueTasks = filteredPendingTasks.stream()
                .filter(t -> isOverdue(t, refTime))
                .count();
        long needsAssignment = filteredPendingTasks.stream()
                .filter(t -> t.getAssignmentState() == AssignmentState.NEEDS_ASSIGNMENT)
                .count();

        List<WorkflowIncidentJpaEntity> filteredOpenIncidents = incidentRepository.findByStatus("OPEN").stream()
                .filter(inc -> matchedRequestIds.contains(inc.getRequest().getId()))
                .toList();

        long routingErrorIncidents = filteredOpenIncidents.stream()
                .filter(inc -> "ROUTING_ERROR".equals(inc.getIncidentType()))
                .count();
        long assignmentRequiredIncidents = filteredOpenIncidents.stream()
                .filter(inc -> "ASSIGNMENT_REQUIRED".equals(inc.getIncidentType()))
                .count();

        DashboardMetricsDto dto = new DashboardMetricsDto();
        dto.setTotalSubmittedRequests(filteredRequests.size());
        dto.setPendingRequests(pendingReq);
        dto.setApprovedRequests(approvedReq);
        dto.setRejectedRequests(rejectedReq);
        dto.setReturnedRequests(returnedReq);
        dto.setCancelledRequests(cancelledReq);
        dto.setPendingTasks(filteredPendingTasks.size());
        dto.setDueSoonTasks(dueSoonTasks);
        dto.setOverdueTasks(overdueTasks);
        dto.setNeedsAssignmentTasks(needsAssignment);
        dto.setOpenIncidents(filteredOpenIncidents.size());
        dto.setRoutingErrorIncidents(routingErrorIncidents);
        dto.setAssignmentRequiredIncidents(assignmentRequiredIncidents);
        dto.setReferenceTime(refTime);

        DashboardMetricsDto.AppliedFiltersDto filters = new DashboardMetricsDto.AppliedFiltersDto();
        filters.setFromDate(fromDate != null ? fromDate.toString() : null);
        filters.setToDate(toDate != null ? toDate.toString() : null);
        filters.setFromUtc(window.fromUtc());
        filters.setToExclusiveUtc(window.toExclusiveUtc());
        filters.setWorkflowId(workflowId != null ? String.valueOf(workflowId) : null);
        filters.setTimezone(HCM_ZONE.getId());
        dto.setAppliedFilters(filters);

        return dto;
    }

    @Transactional(readOnly = true)
    public PageResponse<DashboardDrillDownItemDto> getDrillDown(
            DashboardMetricKey metric,
            LocalDate fromDate,
            LocalDate toDate,
            Long workflowId,
            Instant asOf,
            int page,
            int size
    ) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(100, Math.max(1, size));
        DateWindow window = resolveDateWindow(fromDate, toDate);
        Instant refTime = asOf != null ? asOf : Instant.now();
        Instant dueSoonLimit = refTime.plus(4, ChronoUnit.HOURS);

        List<RequestJpaEntity> filteredRequests = loadFilteredSubmittedRequests(window, workflowId);
        Set<Long> matchedRequestIds = filteredRequests.stream().map(RequestJpaEntity::getId).collect(Collectors.toSet());

        List<TaskJpaEntity> pendingTasks = taskRepository.findByStatus(TaskStatus.PENDING).stream()
                .filter(t -> matchedRequestIds.contains(t.getRequest().getId()))
                .toList();
        Map<Long, TaskJpaEntity> activeTaskByReqId = new HashMap<>();
        for (TaskJpaEntity t : pendingTasks) {
            activeTaskByReqId.putIfAbsent(t.getRequest().getId(), t);
        }

        List<WorkflowIncidentJpaEntity> openIncidents = incidentRepository.findByStatus("OPEN").stream()
                .filter(inc -> matchedRequestIds.contains(inc.getRequest().getId()))
                .toList();
        Map<Long, List<WorkflowIncidentJpaEntity>> openIncidentsByReqId = openIncidents.stream()
                .collect(Collectors.groupingBy(inc -> inc.getRequest().getId()));

        List<DashboardDrillDownItemDto> items = switch (metric) {
            case TOTAL_SUBMITTED -> filteredRequests.stream()
                    .map(r -> toRequestDrillDown(r, activeTaskByReqId.get(r.getId()), openIncidentsByReqId.get(r.getId()), refTime, dueSoonLimit))
                    .toList();
            case PENDING_REQUESTS -> filteredRequests.stream()
                    .filter(r -> r.getStatus() == RequestStatus.PENDING)
                    .map(r -> toRequestDrillDown(r, activeTaskByReqId.get(r.getId()), openIncidentsByReqId.get(r.getId()), refTime, dueSoonLimit))
                    .toList();
            case APPROVED_REQUESTS -> filteredRequests.stream()
                    .filter(r -> r.getStatus() == RequestStatus.APPROVED)
                    .map(r -> toRequestDrillDown(r, activeTaskByReqId.get(r.getId()), openIncidentsByReqId.get(r.getId()), refTime, dueSoonLimit))
                    .toList();
            case REJECTED_REQUESTS -> filteredRequests.stream()
                    .filter(r -> r.getStatus() == RequestStatus.REJECTED)
                    .map(r -> toRequestDrillDown(r, activeTaskByReqId.get(r.getId()), openIncidentsByReqId.get(r.getId()), refTime, dueSoonLimit))
                    .toList();
            case RETURNED_REQUESTS -> filteredRequests.stream()
                    .filter(r -> r.getStatus() == RequestStatus.RETURNED)
                    .map(r -> toRequestDrillDown(r, activeTaskByReqId.get(r.getId()), openIncidentsByReqId.get(r.getId()), refTime, dueSoonLimit))
                    .toList();
            case CANCELLED_REQUESTS -> filteredRequests.stream()
                    .filter(r -> r.getStatus() == RequestStatus.CANCELLED)
                    .map(r -> toRequestDrillDown(r, activeTaskByReqId.get(r.getId()), openIncidentsByReqId.get(r.getId()), refTime, dueSoonLimit))
                    .toList();
            case PENDING_TASKS -> pendingTasks.stream()
                    .map(t -> toTaskDrillDown(t, openIncidentsByReqId.get(t.getRequest().getId()), refTime, dueSoonLimit))
                    .toList();
            case DUE_SOON_TASKS -> pendingTasks.stream()
                    .filter(t -> isDueSoon(t, refTime, dueSoonLimit))
                    .map(t -> toTaskDrillDown(t, openIncidentsByReqId.get(t.getRequest().getId()), refTime, dueSoonLimit))
                    .toList();
            case OVERDUE_TASKS -> pendingTasks.stream()
                    .filter(t -> isOverdue(t, refTime))
                    .map(t -> toTaskDrillDown(t, openIncidentsByReqId.get(t.getRequest().getId()), refTime, dueSoonLimit))
                    .toList();
            case NEEDS_ASSIGNMENT_TASKS -> pendingTasks.stream()
                    .filter(t -> t.getAssignmentState() == AssignmentState.NEEDS_ASSIGNMENT)
                    .map(t -> toTaskDrillDown(t, openIncidentsByReqId.get(t.getRequest().getId()), refTime, dueSoonLimit))
                    .toList();
            case OPEN_INCIDENTS -> openIncidents.stream()
                    .map(inc -> toIncidentDrillDown(inc, activeTaskByReqId.get(inc.getRequest().getId()), refTime, dueSoonLimit))
                    .toList();
            case ROUTING_ERROR_INCIDENTS -> openIncidents.stream()
                    .filter(inc -> "ROUTING_ERROR".equals(inc.getIncidentType()))
                    .map(inc -> toIncidentDrillDown(inc, activeTaskByReqId.get(inc.getRequest().getId()), refTime, dueSoonLimit))
                    .toList();
        };

        int fromIdx = Math.min(safePage * safeSize, items.size());
        int toIdx = Math.min(fromIdx + safeSize, items.size());
        return PageResponse.of(items.subList(fromIdx, toIdx), safePage, safeSize, items.size());
    }

    private List<RequestJpaEntity> loadFilteredSubmittedRequests(DateWindow window, Long workflowId) {
        return requestRepository.findAll().stream()
                .filter(r -> r.getFirstSubmittedAt() != null && r.getStatus() != RequestStatus.DRAFT)
                .filter(r -> window.fromUtc() == null || !r.getFirstSubmittedAt().isBefore(window.fromUtc()))
                .filter(r -> window.toExclusiveUtc() == null || r.getFirstSubmittedAt().isBefore(window.toExclusiveUtc()))
                .filter(r -> workflowId == null || (
                        r.getWorkflowVersion() != null
                                && r.getWorkflowVersion().getWorkflowDefinition() != null
                                && Objects.equals(r.getWorkflowVersion().getWorkflowDefinition().getId(), workflowId)
                ))
                .sorted(Comparator.comparing(RequestJpaEntity::getFirstSubmittedAt).reversed())
                .toList();
    }

    private DateWindow resolveDateWindow(LocalDate fromDate, LocalDate toDate) {
        if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) {
            throw new BusinessRuleException("INVALID_DATE_RANGE", "Ngày bắt đầu không được lớn hơn ngày kết thúc");
        }
        Instant fromUtc = fromDate != null ? fromDate.atStartOfDay(HCM_ZONE).toInstant() : null;
        Instant toExclusiveUtc = toDate != null ? toDate.plusDays(1).atStartOfDay(HCM_ZONE).toInstant() : null;
        return new DateWindow(fromUtc, toExclusiveUtc);
    }

    private boolean isDueSoon(TaskJpaEntity t, Instant refTime, Instant dueSoonLimit) {
        return t.getDueAt() != null
                && !t.getDueAt().isBefore(refTime)
                && !t.getDueAt().isAfter(dueSoonLimit);
    }

    private boolean isOverdue(TaskJpaEntity t, Instant refTime) {
        return t.getDueAt() != null && t.getDueAt().isBefore(refTime);
    }

    private DashboardDrillDownItemDto toRequestDrillDown(
            RequestJpaEntity r,
            TaskJpaEntity activeTask,
            List<WorkflowIncidentJpaEntity> reqIncidents,
            Instant refTime,
            Instant dueSoonLimit
    ) {
        DashboardDrillDownItemDto dto = initRequestFields(r);
        if (activeTask != null) {
            attachTaskFields(dto, activeTask, refTime, dueSoonLimit);
        }
        attachIncidentFlags(dto, reqIncidents);
        return dto;
    }

    private DashboardDrillDownItemDto toTaskDrillDown(
            TaskJpaEntity t,
            List<WorkflowIncidentJpaEntity> reqIncidents,
            Instant refTime,
            Instant dueSoonLimit
    ) {
        DashboardDrillDownItemDto dto = initRequestFields(t.getRequest());
        attachTaskFields(dto, t, refTime, dueSoonLimit);
        attachIncidentFlags(dto, reqIncidents);
        return dto;
    }

    private DashboardDrillDownItemDto toIncidentDrillDown(
            WorkflowIncidentJpaEntity inc,
            TaskJpaEntity activeTask,
            Instant refTime,
            Instant dueSoonLimit
    ) {
        DashboardDrillDownItemDto dto = initRequestFields(inc.getRequest());
        if (inc.getTask() != null) {
            attachTaskFields(dto, inc.getTask(), refTime, dueSoonLimit);
        } else if (activeTask != null) {
            attachTaskFields(dto, activeTask, refTime, dueSoonLimit);
        }
        dto.setIncidentId(String.valueOf(inc.getId()));
        dto.setIncidentType(inc.getIncidentType());
        dto.setErrorCode(inc.getErrorCode());
        if ("ROUTING_ERROR".equals(inc.getIncidentType())) {
            dto.setHasRoutingError(true);
        } else if ("ASSIGNMENT_REQUIRED".equals(inc.getIncidentType())) {
            dto.setNeedsAssignment(true);
        }
        return dto;
    }

    private DashboardDrillDownItemDto initRequestFields(RequestJpaEntity r) {
        DashboardDrillDownItemDto dto = new DashboardDrillDownItemDto();
        dto.setRequestId(String.valueOf(r.getId()));
        dto.setRequestCode(r.getRequestCode());
        dto.setRequestTitle(r.getTitle());
        dto.setRequestStatus(r.getStatus());
        dto.setFirstSubmittedAt(r.getFirstSubmittedAt());
        dto.setLastSubmittedAt(r.getLastSubmittedAt());
        if (r.getRequester() != null) {
            dto.setRequesterName(r.getRequester().getFullName());
        }
        if (r.getWorkflowVersion() != null) {
            dto.setWorkflowVersionNo(r.getWorkflowVersion().getVersionNo());
            if (r.getWorkflowVersion().getWorkflowDefinition() != null) {
                dto.setWorkflowId(String.valueOf(r.getWorkflowVersion().getWorkflowDefinition().getId()));
                dto.setWorkflowName(r.getWorkflowVersion().getWorkflowDefinition().getName());
            }
        }
        if (r.getCurrentStep() != null) {
            dto.setStepName(r.getCurrentStep().getStepName());
        }
        return dto;
    }

    private void attachTaskFields(DashboardDrillDownItemDto dto, TaskJpaEntity t, Instant refTime, Instant dueSoonLimit) {
        dto.setTaskId(String.valueOf(t.getId()));
        if (t.getWorkflowStep() != null) {
            dto.setStepName(t.getWorkflowStep().getStepName());
        }
        dto.setAssignmentState(t.getAssignmentState());
        dto.setAssigneeName(t.getAssignee() != null ? t.getAssignee().getFullName() : null);
        dto.setDueAt(t.getDueAt());
        dto.setOverdue(isOverdue(t, refTime));
        dto.setDueSoon(isDueSoon(t, refTime, dueSoonLimit));
        if (t.getAssignmentState() == AssignmentState.NEEDS_ASSIGNMENT) {
            dto.setNeedsAssignment(true);
        }
    }

    private void attachIncidentFlags(DashboardDrillDownItemDto dto, List<WorkflowIncidentJpaEntity> reqIncidents) {
        if (reqIncidents == null) return;
        for (WorkflowIncidentJpaEntity inc : reqIncidents) {
            if ("ROUTING_ERROR".equals(inc.getIncidentType())) {
                dto.setHasRoutingError(true);
            } else if ("ASSIGNMENT_REQUIRED".equals(inc.getIncidentType())) {
                dto.setNeedsAssignment(true);
            }
        }
    }

    private record DateWindow(Instant fromUtc, Instant toExclusiveUtc) {}
}
