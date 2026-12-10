package com.flowops.reporting;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
import com.flowops.reporting.api.dto.DashboardDrillDownItemDto;
import com.flowops.reporting.api.dto.DashboardMetricsDto;
import com.flowops.reporting.application.DashboardService;
import com.flowops.reporting.domain.DashboardMetricKey;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.requests.infrastructure.persistence.SpringDataRequestRepository;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowDefinitionJpaEntity;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowStepJpaEntity;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowVersionJpaEntity;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Proxy;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Objects;

import static org.junit.jupiter.api.Assertions.*;

class DashboardServiceUnitTest {

    private Instant refTime;
    private WorkflowDefinitionJpaEntity wfProc;
    private WorkflowDefinitionJpaEntity wfAccess;
    private RequestJpaEntity draftReq;
    private RequestJpaEntity submittedResubmittedReq;
    private RequestJpaEntity outOfRangeReq;
    private TaskJpaEntity dueSoonTask;
    private TaskJpaEntity overdueNeedsAssignTask;
    private WorkflowIncidentJpaEntity routingIncident;

    @BeforeEach
    void setUp() {
        // 2026-12-08 10:00:00+07:00 = 2026-12-08T03:00:00Z
        refTime = Instant.parse("2026-12-08T03:00:00Z");

        UserJpaEntity alice = new UserJpaEntity();
        alice.setId(10L);
        alice.setFullName("Alice");

        wfProc = new WorkflowDefinitionJpaEntity();
        wfProc.setId(1L);
        wfProc.setName("Mua sắm");
        WorkflowVersionJpaEntity verProc = new WorkflowVersionJpaEntity();
        verProc.setId(11L);
        verProc.setWorkflowDefinition(wfProc);
        verProc.setVersionNo(1);

        wfAccess = new WorkflowDefinitionJpaEntity();
        wfAccess.setId(2L);
        wfAccess.setName("Cấp quyền");
        WorkflowVersionJpaEntity verAccess = new WorkflowVersionJpaEntity();
        verAccess.setId(21L);
        verAccess.setWorkflowDefinition(wfAccess);
        verAccess.setVersionNo(1);

        WorkflowStepJpaEntity step = new WorkflowStepJpaEntity();
        step.setId(30L);
        step.setStepName("Finance");

        draftReq = new RequestJpaEntity();
        draftReq.setId(100L);
        draftReq.setTitle("Draft Only");
        draftReq.setStatus(RequestStatus.DRAFT);
        draftReq.setRequester(alice);
        draftReq.setWorkflowVersion(verProc);

        // Submitted at 2026-12-08 00:30+07:00 (2026-12-07T17:30:00Z), resubmitted later
        submittedResubmittedReq = new RequestJpaEntity();
        submittedResubmittedReq.setId(101L);
        submittedResubmittedReq.setRequestCode("REQ-101");
        submittedResubmittedReq.setTitle("Resubmitted Purchase");
        submittedResubmittedReq.setStatus(RequestStatus.PENDING);
        submittedResubmittedReq.setRequester(alice);
        submittedResubmittedReq.setWorkflowVersion(verProc);
        submittedResubmittedReq.setCurrentStep(step);
        submittedResubmittedReq.setFirstSubmittedAt(Instant.parse("2026-12-07T17:30:00Z"));
        submittedResubmittedReq.setLastSubmittedAt(Instant.parse("2026-12-08T02:00:00Z"));

        // Submitted on 2026-12-07 23:30+07:00 (2026-12-07T16:30:00Z) -> outside 2026-12-08 UTC+7
        outOfRangeReq = new RequestJpaEntity();
        outOfRangeReq.setId(102L);
        outOfRangeReq.setRequestCode("REQ-102");
        outOfRangeReq.setTitle("Yesterday Request");
        outOfRangeReq.setStatus(RequestStatus.APPROVED);
        outOfRangeReq.setRequester(alice);
        outOfRangeReq.setWorkflowVersion(verAccess);
        outOfRangeReq.setFirstSubmittedAt(Instant.parse("2026-12-07T16:30:00Z"));

        dueSoonTask = new TaskJpaEntity();
        dueSoonTask.setId(201L);
        dueSoonTask.setRequest(submittedResubmittedReq);
        dueSoonTask.setWorkflowVersion(verProc);
        dueSoonTask.setWorkflowStep(step);
        dueSoonTask.setStatus(TaskStatus.PENDING);
        dueSoonTask.setAssignmentState(AssignmentState.ASSIGNED);
        dueSoonTask.setDueAt(refTime.plus(2, ChronoUnit.HOURS)); // within 0-4h

        overdueNeedsAssignTask = new TaskJpaEntity();
        overdueNeedsAssignTask.setId(202L);
        overdueNeedsAssignTask.setRequest(submittedResubmittedReq);
        overdueNeedsAssignTask.setWorkflowVersion(verProc);
        overdueNeedsAssignTask.setWorkflowStep(step);
        overdueNeedsAssignTask.setStatus(TaskStatus.PENDING);
        overdueNeedsAssignTask.setAssignmentState(AssignmentState.NEEDS_ASSIGNMENT);
        overdueNeedsAssignTask.setDueAt(refTime.minus(1, ChronoUnit.HOURS)); // overdue

        routingIncident = new WorkflowIncidentJpaEntity();
        routingIncident.setId(301L);
        routingIncident.setRequest(submittedResubmittedReq);
        routingIncident.setWorkflowVersion(verProc);
        routingIncident.setStep(step);
        routingIncident.setTask(overdueNeedsAssignTask);
        routingIncident.setIncidentType("ROUTING_ERROR");
        routingIncident.setStatus("OPEN");
        routingIncident.setErrorCode("NO_MATCH");
    }

    @Test
    void utcPlus7WindowExcludesDraftsAndMatchesDrillDownTotals() {
        DashboardService service = new DashboardService(
                reqRepo(List.of(draftReq, submittedResubmittedReq, outOfRangeReq)),
                taskRepo(List.of(dueSoonTask, overdueNeedsAssignTask)),
                incRepo(List.of(routingIncident))
        );

        LocalDate dec8 = LocalDate.of(2026, 12, 8);
        DashboardMetricsDto metrics = service.getMetrics(dec8, dec8, 1L, refTime);

        assertEquals(Instant.parse("2026-12-07T17:00:00Z"), metrics.getAppliedFilters().getFromUtc());
        assertEquals(Instant.parse("2026-12-08T17:00:00Z"), metrics.getAppliedFilters().getToExclusiveUtc());
        assertEquals(1, metrics.getTotalSubmittedRequests());
        assertEquals(1, metrics.getPendingRequests());
        assertEquals(0, metrics.getApprovedRequests());
        assertEquals(2, metrics.getPendingTasks());
        assertEquals(1, metrics.getDueSoonTasks());
        assertEquals(1, metrics.getOverdueTasks());
        assertEquals(1, metrics.getNeedsAssignmentTasks());
        assertEquals(1, metrics.getRoutingErrorIncidents());

        // Drill-down totals must match metrics exactly
        PageResponse<DashboardDrillDownItemDto> ddSubmitted = service.getDrillDown(DashboardMetricKey.TOTAL_SUBMITTED, dec8, dec8, 1L, refTime, 0, 20);
        assertEquals(metrics.getTotalSubmittedRequests(), ddSubmitted.getTotal());

        PageResponse<DashboardDrillDownItemDto> ddDueSoon = service.getDrillDown(DashboardMetricKey.DUE_SOON_TASKS, dec8, dec8, 1L, refTime, 0, 20);
        assertEquals(metrics.getDueSoonTasks(), ddDueSoon.getTotal());

        PageResponse<DashboardDrillDownItemDto> ddOverdue = service.getDrillDown(DashboardMetricKey.OVERDUE_TASKS, dec8, dec8, 1L, refTime, 0, 20);
        assertEquals(metrics.getOverdueTasks(), ddOverdue.getTotal());

        PageResponse<DashboardDrillDownItemDto> ddRouting = service.getDrillDown(DashboardMetricKey.ROUTING_ERROR_INCIDENTS, dec8, dec8, 1L, refTime, 0, 20);
        assertEquals(metrics.getRoutingErrorIncidents(), ddRouting.getTotal());
    }

    @Test
    void invalidDateRangeThrowsBusinessRuleException() {
        DashboardService service = new DashboardService(
                reqRepo(List.of()), taskRepo(List.of()), incRepo(List.of())
        );
        assertThrows(BusinessRuleException.class, () ->
                service.getMetrics(LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 8), null, refTime));
    }

    private SpringDataRequestRepository reqRepo(List<RequestJpaEntity> data) {
        return (SpringDataRequestRepository) Proxy.newProxyInstance(
                SpringDataRequestRepository.class.getClassLoader(),
                new Class<?>[]{SpringDataRequestRepository.class},
                (p, m, a) -> "findAll".equals(m.getName()) ? data : null);
    }

    private SpringDataTaskRepository taskRepo(List<TaskJpaEntity> data) {
        return (SpringDataTaskRepository) Proxy.newProxyInstance(
                SpringDataTaskRepository.class.getClassLoader(),
                new Class<?>[]{SpringDataTaskRepository.class},
                (p, m, a) -> "findByStatus".equals(m.getName())
                        ? data.stream().filter(t -> t.getStatus() == a[0]).toList()
                        : null);
    }

    private SpringDataIncidentRepository incRepo(List<WorkflowIncidentJpaEntity> data) {
        return (SpringDataIncidentRepository) Proxy.newProxyInstance(
                SpringDataIncidentRepository.class.getClassLoader(),
                new Class<?>[]{SpringDataIncidentRepository.class},
                (p, m, a) -> "findByStatus".equals(m.getName())
                        ? data.stream().filter(i -> Objects.equals(i.getStatus(), a[0])).toList()
                        : null);
    }
}
