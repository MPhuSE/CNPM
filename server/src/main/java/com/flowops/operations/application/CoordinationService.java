package com.flowops.operations.application;

import com.flowops.approvals.domain.AssignmentState;
import com.flowops.approvals.domain.TaskStatus;
import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.identity.domain.RoleCode;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.operations.api.dto.CoordinationItemDto;
import com.flowops.operations.infrastructure.persistence.SpringDataIncidentRepository;
import com.flowops.operations.infrastructure.persistence.WorkflowIncidentJpaEntity;
import com.flowops.requests.domain.RequestStatus;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.shared.domain.ForbiddenActionException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;

@Service
public class CoordinationService {

    private final SpringDataTaskRepository taskRepository;
    private final SpringDataIncidentRepository incidentRepository;
    private final SpringDataUserRepository userRepository;

    public CoordinationService(
            SpringDataTaskRepository taskRepository,
            SpringDataIncidentRepository incidentRepository,
            SpringDataUserRepository userRepository
    ) {
        this.taskRepository = taskRepository;
        this.incidentRepository = incidentRepository;
        this.userRepository = userRepository;
    }

    @Transactional(readOnly = true)
    public PageResponse<CoordinationItemDto> getCoordinationQueue(
            RequestStatus requestStatus,
            String flag,
            Boolean overdue,
            Long adminUserId,
            int page,
            int size
    ) {
        int safePage = Math.max(0, page);
        int safeSize = Math.min(100, Math.max(1, size));

        UserJpaEntity admin = userRepository.findById(adminUserId)
                .orElseThrow(() -> new EntityNotFoundException("Người dùng", adminUserId));
        if (!Boolean.TRUE.equals(admin.getIsActive())) {
            throw new ForbiddenActionException("USER_INACTIVE", "Tài khoản đã bị vô hiệu hóa");
        }
        if (admin.getRoles().stream().noneMatch(r -> RoleCode.ROLE_ADMIN.name().equals(r.getCode()))) {
            throw new ForbiddenActionException("ACCESS_DENIED", "Chỉ Quản trị viên mới có quyền truy cập hàng đợi điều phối");
        }

        Instant now = Instant.now();
        Map<Long, CoordinationItemDto> byRequest = new LinkedHashMap<>();

        // 1. All PENDING tasks with NEEDS_ASSIGNMENT
        List<TaskJpaEntity> needsAssignmentTasks = taskRepository.findByStatusAndAssignmentState(
                TaskStatus.PENDING, AssignmentState.NEEDS_ASSIGNMENT);
        for (TaskJpaEntity t : needsAssignmentTasks) {
            CoordinationItemDto item = byRequest.computeIfAbsent(
                    t.getRequest().getId(), id -> initFromRequest(t.getRequest()));
            attachTask(item, t, now);
            item.setNeedsAssignment(true);
        }

        // 2. All OPEN incidents (ASSIGNMENT_REQUIRED / ROUTING_ERROR)
        List<WorkflowIncidentJpaEntity> openIncidents = incidentRepository.findByStatus("OPEN");
        for (WorkflowIncidentJpaEntity inc : openIncidents) {
            RequestJpaEntity req = inc.getRequest();
            CoordinationItemDto item = byRequest.computeIfAbsent(req.getId(), id -> initFromRequest(req));
            if (inc.getTask() != null && item.getTaskId() == null && inc.getTask().getStatus() == TaskStatus.PENDING) {
                attachTask(item, inc.getTask(), now);
            }
            if ("ASSIGNMENT_REQUIRED".equals(inc.getIncidentType())) {
                item.setNeedsAssignment(true);
            } else if ("ROUTING_ERROR".equals(inc.getIncidentType())) {
                item.setHasRoutingError(true);
            }
            item.getOpenIncidents().add(new CoordinationItemDto.IncidentSummaryDto(
                    String.valueOf(inc.getId()),
                    inc.getIncidentType(),
                    inc.getErrorCode(),
                    inc.getStatus(),
                    inc.getOpenedAt()
            ));
        }

        // 3. Ensure active PENDING task is attached for any request that only came from an incident without task ref
        List<Long> reqIdsWithoutTask = byRequest.values().stream()
                .filter(i -> i.getTaskId() == null)
                .map(i -> Long.valueOf(i.getRequestId()))
                .toList();
        if (!reqIdsWithoutTask.isEmpty()) {
            List<TaskJpaEntity> pendingTasks = taskRepository.findByRequestIdInAndStatus(reqIdsWithoutTask, TaskStatus.PENDING);
            for (TaskJpaEntity t : pendingTasks) {
                CoordinationItemDto item = byRequest.get(t.getRequest().getId());
                if (item != null && item.getTaskId() == null) {
                    attachTask(item, t, now);
                    if (t.getAssignmentState() == AssignmentState.NEEDS_ASSIGNMENT) {
                        item.setNeedsAssignment(true);
                    }
                }
            }
        }

        // 4. If user explicitly filters overdue=true without flag, also include overdue pending tasks
        if (Boolean.TRUE.equals(overdue) && (flag == null || flag.isBlank())) {
            for (TaskJpaEntity t : taskRepository.findOverdueTasks(now)) {
                CoordinationItemDto item = byRequest.computeIfAbsent(
                        t.getRequest().getId(), id -> initFromRequest(t.getRequest()));
                if (item.getTaskId() == null) {
                    attachTask(item, t, now);
                }
                item.setOverdue(true);
            }
        }

        // 5. Apply independent filters (AND semantics)
        List<CoordinationItemDto> filtered = byRequest.values().stream()
                .filter(item -> requestStatus == null || item.getRequestStatus() == requestStatus)
                .filter(item -> {
                    if (flag == null || flag.isBlank()) return true;
                    if ("NEEDS_ASSIGNMENT".equalsIgnoreCase(flag)) return item.isNeedsAssignment();
                    if ("ROUTING_ERROR".equalsIgnoreCase(flag)) return item.isHasRoutingError();
                    return true;
                })
                .filter(item -> overdue == null || item.isOverdue() == overdue)
                .toList();

        int fromIdx = Math.min(safePage * safeSize, filtered.size());
        int toIdx = Math.min(fromIdx + safeSize, filtered.size());
        List<CoordinationItemDto> pageItems = filtered.subList(fromIdx, toIdx);

        return PageResponse.of(pageItems, safePage, safeSize, filtered.size());
    }

    private CoordinationItemDto initFromRequest(RequestJpaEntity req) {
        CoordinationItemDto dto = new CoordinationItemDto();
        dto.setRequestId(String.valueOf(req.getId()));
        dto.setRequestCode(req.getRequestCode());
        dto.setRequestTitle(req.getTitle());
        dto.setRequestStatus(req.getStatus());
        dto.setRequestVersion(req.getLockVersion());
        if (req.getRequester() != null) {
            dto.setRequesterId(String.valueOf(req.getRequester().getId()));
            dto.setRequesterName(req.getRequester().getFullName());
        }
        if (req.getWorkflowVersion() != null) {
            dto.setPinnedWorkflowVersionId(String.valueOf(req.getWorkflowVersion().getId()));
            dto.setPinnedWorkflowVersionNo(req.getWorkflowVersion().getVersionNo());
            if (req.getWorkflowVersion().getWorkflowDefinition() != null) {
                dto.setWorkflowName(req.getWorkflowVersion().getWorkflowDefinition().getName());
            }
        }
        if (req.getCurrentStep() != null) {
            dto.setCurrentStepName(req.getCurrentStep().getStepName());
        }
        return dto;
    }

    private void attachTask(CoordinationItemDto dto, TaskJpaEntity t, Instant now) {
        dto.setTaskId(String.valueOf(t.getId()));
        dto.setTaskStatus(t.getStatus());
        dto.setAssignmentState(t.getAssignmentState());
        dto.setAssigneeType(t.getWorkflowStep().getAssigneeType());
        if (t.getAssignee() != null) {
            dto.setAssigneeId(String.valueOf(t.getAssignee().getId()));
            dto.setAssigneeName(t.getAssignee().getFullName());
        }
        if (t.getCandidateGroup() != null) {
            dto.setCandidateGroupName(t.getCandidateGroup().getName());
        }
        dto.setDueAt(t.getDueAt());
        dto.setOverdue(t.getDueAt() != null && now.isAfter(t.getDueAt()));
        dto.setTaskVersion(t.getLockVersion());
        if (dto.getCurrentStepName() == null && t.getWorkflowStep() != null) {
            dto.setCurrentStepName(t.getWorkflowStep().getStepName());
        }
    }
}
