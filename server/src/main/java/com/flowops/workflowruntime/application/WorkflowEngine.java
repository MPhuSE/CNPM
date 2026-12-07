package com.flowops.workflowruntime.application;

import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.requests.infrastructure.persistence.RequestRevisionJpaEntity;
import com.flowops.workflowconfig.domain.TargetType;
import com.flowops.workflowconfig.infrastructure.persistence.SpringDataWorkflowTransitionRepository;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowStepJpaEntity;
import com.flowops.workflowconfig.infrastructure.persistence.WorkflowTransitionJpaEntity;
import com.flowops.workflowruntime.domain.RoutingResult;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Objects;

@Service
public class WorkflowEngine {
    public WorkflowEngine(SpringDataWorkflowTransitionRepository transitionRepository, RuleEvaluator ruleEvaluator, AssignmentResolver assignmentResolver) {
        this.transitionRepository = transitionRepository;
        this.ruleEvaluator = ruleEvaluator;
        this.assignmentResolver = assignmentResolver;
    }


    private final SpringDataWorkflowTransitionRepository transitionRepository;
    private final RuleEvaluator ruleEvaluator;
    private final AssignmentResolver assignmentResolver;

    public RoutingResult start(RequestJpaEntity request, WorkflowStepJpaEntity startStep) {
        if (!belongsToVersion(startStep, request.getWorkflowVersion().getId())) {
            return RoutingResult.error("Bước bắt đầu không thuộc phiên bản quy trình của hồ sơ");
        }
        return routeTo(startStep, request);
    }

    public RoutingResult evaluateNext(WorkflowStepJpaEntity currentStep, RequestJpaEntity request, RequestRevisionJpaEntity revision) {
        var version = request.getWorkflowVersion();
        Long versionId = version.getId();
        if (!belongsToVersion(currentStep, versionId)) {
            return RoutingResult.error("Bước hiện tại không thuộc phiên bản quy trình của hồ sơ");
        }

        List<WorkflowTransitionJpaEntity> transitions =
                transitionRepository.findByFromStepIdOrderByPriorityAsc(currentStep.getId());
        // The design treats a step without outgoing edges as a terminal step.
        if (transitions.isEmpty()) return RoutingResult.endApproved();

        Integer lastPriority = null;
        for (int i = 0; i < transitions.size(); i++) {
            WorkflowTransitionJpaEntity transition = transitions.get(i);
            Integer priority = transition.getPriority();
            boolean isDefault = Boolean.TRUE.equals(transition.getIsDefault());
            boolean emptyCondition = transition.getConditionExpression() != null
                    && transition.getConditionExpression().matches("\\s*\\{\\s*}\\s*");
            if (priority == null || (lastPriority != null && priority <= lastPriority)
                    || isDefault != emptyCondition || (isDefault && i != transitions.size() - 1)
                    || !validTarget(transition, currentStep, versionId)) {
                return RoutingResult.error("Cấu hình chuyển tiếp không hợp lệ ở bước: " + currentStep.getStepName());
            }
            lastPriority = priority;
        }

        for (WorkflowTransitionJpaEntity transition : transitions) {
            try {
                if (!ruleEvaluator.evaluate(transition.getConditionExpression(), revision.getFormData(),
                        version.getFormSchema())) continue;
            } catch (IllegalArgumentException ex) {
                return RoutingResult.error("Dữ liệu không phù hợp với điều kiện ở bước: " + currentStep.getStepName());
            }

            if (transition.getTargetType() == TargetType.END_APPROVED) return RoutingResult.endApproved();

            return routeTo(transition.getToStep(), request);
        }
        return RoutingResult.error("Không tìm thấy nhánh chuyển tiếp phù hợp từ bước: " + currentStep.getStepName());
    }

    private RoutingResult routeTo(WorkflowStepJpaEntity step, RequestJpaEntity request) {
        if (step.getAssigneeType() == null) return RoutingResult.error("Bước duyệt thiếu kiểu phân công");
        RoutingResult result = RoutingResult.builder().targetType(TargetType.STEP).nextStep(step).build();
        assignmentResolver.resolveAssignment(step, request, result);
        return result;
    }

    private boolean validTarget(WorkflowTransitionJpaEntity transition, WorkflowStepJpaEntity currentStep, Long versionId) {
        if (transition.getWorkflowVersion() == null || !versionId.equals(transition.getWorkflowVersion().getId())
                || !belongsToVersion(transition.getFromStep(), versionId)
                || !Objects.equals(currentStep.getId(), transition.getFromStep().getId())) return false;

        return transition.getTargetType() == TargetType.END_APPROVED
                ? transition.getToStep() == null
                : transition.getTargetType() == TargetType.STEP && belongsToVersion(transition.getToStep(), versionId);
    }

    private boolean belongsToVersion(WorkflowStepJpaEntity step, Long versionId) {
        return versionId != null && step != null && step.getWorkflowVersion() != null
                && versionId.equals(step.getWorkflowVersion().getId());
    }
}
