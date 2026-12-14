package com.flowops.workflowconfig.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.flowops.audit.infrastructure.persistence.AuditLogJpaEntity;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.organization.infrastructure.persistence.SpringDataApprovalGroupRepository;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.workflowconfig.api.dto.WorkflowCommands.*;
import com.flowops.workflowconfig.api.dto.ExecutionGraph;
import com.flowops.identity.infrastructure.persistence.SpringDataUserRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import com.flowops.shared.application.dto.PageResponse;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.EntityNotFoundException;
import com.flowops.workflowconfig.api.dto.WorkflowSummaryDto;
import com.flowops.workflowconfig.api.dto.WorkflowVersionDetailDto;
import com.flowops.workflowconfig.domain.VersionStatus;
import com.flowops.workflowconfig.infrastructure.persistence.*;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class WorkflowConfigService {
    public WorkflowConfigService(SpringDataWorkflowDefinitionRepository definitionRepository, SpringDataWorkflowVersionRepository versionRepository, SpringDataWorkflowStepRepository stepRepository, SpringDataWorkflowTransitionRepository transitionRepository, SpringDataUserRepository userRepository, ObjectMapper objectMapper, WorkflowValidator validator,
                                 SpringDataApprovalGroupRepository groupRepository, SpringDataAuditLogRepository auditRepository,
                                 ExecutionGraphValidator graphValidator) {
        this.definitionRepository = definitionRepository;
        this.versionRepository = versionRepository;
        this.stepRepository = stepRepository;
        this.transitionRepository = transitionRepository;
        this.userRepository = userRepository;
        this.objectMapper = objectMapper;
        this.validator = validator;
        this.groupRepository = groupRepository;
        this.auditRepository = auditRepository;
        this.graphValidator = graphValidator;
    }


    private final SpringDataWorkflowDefinitionRepository definitionRepository;
    private final SpringDataWorkflowVersionRepository versionRepository;
    private final SpringDataWorkflowStepRepository stepRepository;
    private final SpringDataWorkflowTransitionRepository transitionRepository;
    private final SpringDataUserRepository userRepository;
    private final ObjectMapper objectMapper;
    private final WorkflowValidator validator;
    private final SpringDataApprovalGroupRepository groupRepository;
    private final SpringDataAuditLogRepository auditRepository;
    private final ExecutionGraphValidator graphValidator;

    @Transactional(readOnly = true)
    public List<WorkflowSummaryDto> getAvailableWorkflows() {
        return versionRepository.findByStatus(VersionStatus.PUBLISHED).stream()
                .filter(v -> Boolean.TRUE.equals(v.getWorkflowDefinition().getIsActive()))
                .map(v -> WorkflowSummaryDto.builder()
                        .id(String.valueOf(v.getWorkflowDefinition().getId()))
                        .code(v.getWorkflowDefinition().getCode())
                        .name(v.getWorkflowDefinition().getName())
                        .description(v.getWorkflowDefinition().getDescription())
                        .isActive(v.getWorkflowDefinition().getIsActive())
                        .activeVersionNo(v.getVersionNo())
                        .activeVersionId(String.valueOf(v.getId()))
                        .formSchema(parseJson(v.getFormSchema()))
                        .build())
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public PageResponse<WorkflowSummaryDto> getAllWorkflows(int page, int size) {
        Page<WorkflowDefinitionJpaEntity> defPage = definitionRepository.findAll(PageRequest.of(page, size));
        List<WorkflowSummaryDto> items = defPage.getContent().stream()
                .map(this::summary)
                .collect(Collectors.toList());

        return PageResponse.of(items, defPage.getNumber(), defPage.getSize(), defPage.getTotalElements());
    }

    @Transactional(readOnly = true)
    public DefinitionDetail getDefinitionDetail(Long definitionId) {
        var definition = definitionRepository.findById(definitionId)
                .orElseThrow(() -> new EntityNotFoundException("Quy trình", definitionId));
        return new DefinitionDetail(definitionId.toString(), definition.getCode(), definition.getName(),
                versionRepository.findByWorkflowDefinitionIdOrderByVersionNoDesc(definitionId).stream()
                        .map(version -> getVersionDetail(version.getId())).toList());
    }

    public record DefinitionDetail(String id, String code, String name, List<WorkflowVersionDetailDto> versions) {}

    @Transactional(readOnly = true)
    public WorkflowVersionDetailDto getVersionDetail(Long versionId) {
        WorkflowVersionJpaEntity version = versionRepository.findById(versionId)
                .orElseThrow(() -> new EntityNotFoundException("Phiên bản quy trình", versionId));

        Object parsedSchema = parseJson(version.getFormSchema());

        List<WorkflowStepJpaEntity> steps = stepRepository.findByWorkflowVersionIdOrderByDisplayOrderAsc(versionId);
        List<WorkflowTransitionJpaEntity> transitions = transitionRepository.findByWorkflowVersionId(versionId);

        return WorkflowVersionDetailDto.builder()
                .id(String.valueOf(version.getId()))
                .workflowDefinitionId(String.valueOf(version.getWorkflowDefinition().getId()))
                .versionNo(version.getVersionNo())
                .status(version.getStatus())
                .formSchema(parsedSchema)
                .startStepKey(version.getStartStep() != null ? version.getStartStep().getStepKey() : null)
                .changeNote(version.getChangeNote())
                .lockVersion(version.getLockVersion())
                .graph(readGraph(version))
                .publishedAt(version.getPublishedAt())
                .steps(steps.stream().map(s -> WorkflowVersionDetailDto.StepDto.builder()
                        .id(String.valueOf(s.getId()))
                        .stepKey(s.getStepKey())
                        .stepName(s.getStepName())
                        .displayOrder(s.getDisplayOrder())
                        .assigneeType(s.getAssigneeType())
                        .assigneeUserId(s.getAssigneeUser() != null ? String.valueOf(s.getAssigneeUser().getId()) : null)
                        .assigneeGroupId(s.getAssigneeGroup() != null ? String.valueOf(s.getAssigneeGroup().getId()) : null)
                        .slaHours(s.getSlaHours())
                        .allowRequestChanges(s.getAllowRequestChanges())
                        .build()).collect(Collectors.toList()))
                .transitions(transitions.stream().map(t -> WorkflowVersionDetailDto.TransitionDto.builder()
                        .id(String.valueOf(t.getId()))
                        .fromStepKey(t.getFromStep().getStepKey())
                        .targetType(t.getTargetType())
                        .toStepKey(t.getToStep() != null ? t.getToStep().getStepKey() : null)
                        .conditionExpression(parseJson(t.getConditionExpression()))
                        .isDefault(t.getIsDefault())
                        .priority(t.getPriority())
                        .build()).collect(Collectors.toList()))
                .build();
    }

    @Transactional
    public WorkflowSummaryDto createDefinition(CreateDefinition command, Long actorId) {
        if (definitionRepository.findByCode(command.code()).isPresent()) {
            throw new ConcurrencyConflictException("WORKFLOW_CODE_EXISTS", "Workflow code already exists");
        }
        WorkflowDefinitionJpaEntity definition = new WorkflowDefinitionJpaEntity();
        definition.setCode(command.code());
        definition.setName(command.name());
        definition.setDescription(command.description());
        definition.setCreatedBy(user(actorId));
        return summary(definitionRepository.saveAndFlush(definition));
    }

    @Transactional
    public WorkflowSummaryDto updateDefinition(Long id, UpdateDefinition command) {
        WorkflowDefinitionJpaEntity definition = lockDefinition(id);
        checkVersion(definition.getLockVersion(), command.lockVersion());
        definition.setName(command.name());
        definition.setDescription(command.description());
        definition.setIsActive(command.active());
        return summary(definitionRepository.saveAndFlush(definition));
    }

    private WorkflowSummaryDto summary(WorkflowDefinitionJpaEntity def) {
        Optional<WorkflowVersionJpaEntity> published = versionRepository
                .findByWorkflowDefinitionIdAndStatus(def.getId(), VersionStatus.PUBLISHED);
        return WorkflowSummaryDto.builder()
                .id(String.valueOf(def.getId())).code(def.getCode()).name(def.getName())
                .description(def.getDescription()).isActive(def.getIsActive())
                .lockVersion(def.getLockVersion())
                .activeVersionNo(published.map(WorkflowVersionJpaEntity::getVersionNo).orElse(null))
                .activeVersionId(published.map(v -> String.valueOf(v.getId())).orElse(null))
                .build();
    }

    @Transactional
    public WorkflowVersionDetailDto createDraft(Long definitionId, CreateVersion command, Long actorId) {
        WorkflowDefinitionJpaEntity definition = lockDefinition(definitionId);
        if (versionRepository.findByWorkflowDefinitionIdAndStatus(definitionId, VersionStatus.DRAFT).isPresent()) {
            throw new ConcurrencyConflictException("DRAFT_EXISTS", "A draft already exists");
        }
        Draft source = null;
        if (command.cloneFromVersionId() != null) {
            WorkflowVersionJpaEntity original = versionRepository.findById(command.cloneFromVersionId())
                    .filter(v -> v.getWorkflowDefinition().getId().equals(definitionId))
                    .orElseThrow(() -> new EntityNotFoundException("Workflow version", command.cloneFromVersionId()));
            source = configuration(original);
        }
        WorkflowVersionJpaEntity draft = new WorkflowVersionJpaEntity();
        draft.setWorkflowDefinition(definition);
        draft.setVersionNo(versionRepository.findFirstByWorkflowDefinitionIdOrderByVersionNoDesc(definitionId)
                .map(v -> v.getVersionNo() + 1).orElse(1));
        draft.setCreatedBy(user(actorId));
        draft.setFormSchema("{\"fields\":[]}");
        draft = versionRepository.saveAndFlush(draft);
        if (source != null) {
            writeConfig(draft, source);
        }
        return getVersionDetail(draft.getId());
    }

    @Transactional
    public WorkflowVersionDetailDto updateDraft(Long id, Draft command) {
        WorkflowVersionJpaEntity draft = lockVersion(id, command.lockVersion());
        requireDraft(draft);
        if (draft.getModelVersion() == 2 && command.graph() == null)
            throw new BusinessRuleException("GRAPH_REQUIRED", "Edit this draft in the version 2 workflow designer");
        rejectInvalid(validateConfig(command, false));
        clearConfig(draft);
        writeConfig(draft, command);
        return getVersionDetail(id);
    }

    @Transactional
    public List<Violation> validateDraft(Long id, Long expectedVersion) {
        WorkflowVersionJpaEntity draft = lockVersion(id, expectedVersion);
        requireDraft(draft);
        return validateConfig(configuration(draft), true);
    }

    @Transactional
    public void deleteDraft(Long id, Long expectedVersion) {
        WorkflowVersionJpaEntity draft = lockVersion(id, expectedVersion);
        requireDraft(draft);
        clearConfig(draft);
        versionRepository.delete(draft);
    }

    @Transactional
    public void archiveVersion(Long id, Long expectedVersion, Long actorId) {
        WorkflowVersionJpaEntity version = lockVersion(id, expectedVersion);
        if (version.getStatus() != VersionStatus.PUBLISHED) {
            throw new BusinessRuleException("VERSION_NOT_PUBLISHED", "Only a published version can be archived");
        }
        version.setStatus(VersionStatus.ARCHIVED);
        writeAudit(version, user(actorId), "WORKFLOW_VERSION_ARCHIVED");
    }

    @Transactional
    public void publishVersion(Long id, Long expectedVersion, Long actorId) {
        WorkflowVersionJpaEntity draft = lockVersion(id, expectedVersion);
        requireDraft(draft);
        rejectInvalid(validateConfig(configuration(draft), true));
        UserJpaEntity publisher = user(actorId);
        Optional<WorkflowVersionJpaEntity> previous = versionRepository.findByWorkflowDefinitionIdAndStatus(
                draft.getWorkflowDefinition().getId(), VersionStatus.PUBLISHED);
        if (previous.isPresent()) {
            previous.get().setStatus(VersionStatus.ARCHIVED);
            // Release the partial unique index slot before writing the replacement.
            versionRepository.flush();
        }

        draft.setStatus(VersionStatus.PUBLISHED);
        draft.setPublishedBy(publisher);
        draft.setPublishedAt(Instant.now());
        versionRepository.flush();

        previous.ifPresent(version -> writeAudit(version, publisher, "WORKFLOW_VERSION_ARCHIVED"));
        writeAudit(draft, publisher, "WORKFLOW_VERSION_PUBLISHED");
    }

    private void writeAudit(WorkflowVersionJpaEntity version, UserJpaEntity actor, String action) {
        AuditLogJpaEntity event = new AuditLogJpaEntity();
        event.setEventKey(UUID.randomUUID());
        event.setActor(actor);
        event.setAction(action);
        event.setEntityType("WORKFLOW_VERSION");
        event.setEntityId(version.getId().toString());
        auditRepository.save(event);
    }

    private WorkflowDefinitionJpaEntity lockDefinition(Long id) {
        return definitionRepository.lockById(id)
                .orElseThrow(() -> new EntityNotFoundException("Workflow", id));
    }

    private WorkflowVersionJpaEntity lockVersion(Long id, Long expectedVersion) {
        Long definitionId = versionRepository.findDefinitionId(id)
                .orElseThrow(() -> new EntityNotFoundException("Workflow version", id));
        lockDefinition(definitionId);
        WorkflowVersionJpaEntity version = versionRepository.lockById(id)
                .orElseThrow(() -> new EntityNotFoundException("Workflow version", id));
        if (expectedVersion != null) checkVersion(version.getLockVersion(), expectedVersion);
        return version;
    }

    private void checkVersion(Long actual, Long expected) {
        if (!actual.equals(expected)) {
            throw new ConcurrencyConflictException("STALE_WORKFLOW_VERSION", "Reload the workflow and try again");
        }
    }

    private void requireDraft(WorkflowVersionJpaEntity version) {
        if (version.getStatus() != VersionStatus.DRAFT) {
            throw new BusinessRuleException("VERSION_NOT_DRAFT", "Only draft versions can be changed");
        }
    }

    private UserJpaEntity user(Long id) {
        return userRepository.findById(id).orElseThrow(() -> new EntityNotFoundException("User", id));
    }

    private Draft configuration(WorkflowVersionJpaEntity version) {
        List<Step> steps = stepRepository.findByWorkflowVersionIdOrderByDisplayOrderAsc(version.getId()).stream()
                .map(s -> new Step(s.getStepKey(), s.getStepName(), s.getDisplayOrder(), s.getAssigneeType(),
                        s.getAssigneeUser() == null ? null : s.getAssigneeUser().getId(),
                        s.getAssigneeGroup() == null ? null : s.getAssigneeGroup().getId(),
                        s.getSlaHours(), s.getAllowRequestChanges())).toList();
        List<Transition> transitions = transitionRepository.findByWorkflowVersionId(version.getId()).stream()
                .map(t -> new Transition(t.getFromStep().getStepKey(), t.getTargetType(),
                        t.getToStep() == null ? null : t.getToStep().getStepKey(),
                        parseJson(t.getConditionExpression()),
                        t.getIsDefault(), t.getPriority())).toList();
        return new Draft(version.getLockVersion(), parseJson(version.getFormSchema()),
                version.getStartStep() == null ? null : version.getStartStep().getStepKey(),
                version.getChangeNote(), steps, transitions, readGraph(version));
    }

    private ExecutionGraph readGraph(WorkflowVersionJpaEntity version) {
        return version.getGraph() == null ? null : objectMapper.convertValue(parseJson(version.getGraph()), ExecutionGraph.class);
    }

    private List<Violation> validateConfig(Draft draft, boolean ready) {
        List<Violation> violations = new ArrayList<>(validator.validate(draft, ready && draft.graph() == null));
        for (int i = 0; i < draft.steps().size(); i++) {
            Step step = draft.steps().get(i);
            if (step == null) continue;
            if (step.assigneeUserId() != null && !userRepository.existsById(step.assigneeUserId())) {
                violations.add(new Violation("steps[" + i + "].assigneeUserId", "Unknown user"));
            }
            if (step.assigneeGroupId() != null && !groupRepository.existsById(step.assigneeGroupId())) {
                violations.add(new Violation("steps[" + i + "].assigneeGroupId", "Unknown approval group"));
            }
        }
        if (draft.graph() != null && violations.isEmpty()) {
            violations.addAll(graphValidator.validate(draft));
            if (violations.isEmpty()) draft.graph().nodes().forEach((key, node) -> {
                if (node.approvers().stream().anyMatch(id -> !userRepository.existsById(id)))
                    violations.add(new Violation("graph.nodes." + key + ".approverIds", "Unknown approver"));
                if (node.kind() == ExecutionGraph.Kind.CHILD && versionRepository.findById(node.childVersionId())
                        .filter(version -> version.getPublishedAt() != null).isEmpty())
                    violations.add(new Violation("graph.nodes." + key + ".childVersionId", "Child version must have been published"));
            });
        }
        return violations;
    }

    private void rejectInvalid(List<Violation> violations) {
        if (!violations.isEmpty()) throw new WorkflowValidationException(violations);
    }

    private void clearConfig(WorkflowVersionJpaEntity draft) {
        draft.setStartStep(null);
        versionRepository.flush();
        transitionRepository.deleteAll(transitionRepository.findByWorkflowVersionId(draft.getId()));
        transitionRepository.flush();
        stepRepository.deleteAll(stepRepository.findByWorkflowVersionIdOrderByDisplayOrderAsc(draft.getId()));
        stepRepository.flush();
    }

    private void writeConfig(WorkflowVersionJpaEntity draft, Draft configuration) {
        Map<String, WorkflowStepJpaEntity> steps = new HashMap<>();
        for (Step spec : configuration.steps()) {
            WorkflowStepJpaEntity step = new WorkflowStepJpaEntity();
            step.setWorkflowVersion(draft);
            step.setStepKey(spec.stepKey());
            step.setStepName(spec.stepName());
            step.setDisplayOrder(spec.displayOrder());
            step.setAssigneeType(spec.assigneeType());
            if (spec.assigneeUserId() != null) step.setAssigneeUser(user(spec.assigneeUserId()));
            if (spec.assigneeGroupId() != null) {
                step.setAssigneeGroup(groupRepository.getReferenceById(spec.assigneeGroupId()));
            }
            step.setSlaHours(spec.slaHours());
            step.setAllowRequestChanges(!Boolean.FALSE.equals(spec.allowRequestChanges()));
            steps.put(spec.stepKey(), stepRepository.save(step));
        }
        for (Transition spec : configuration.transitions()) {
            WorkflowTransitionJpaEntity transition = new WorkflowTransitionJpaEntity();
            transition.setWorkflowVersion(draft);
            transition.setFromStep(steps.get(spec.fromStepKey()));
            transition.setTargetType(spec.targetType());
            transition.setToStep(steps.get(spec.toStepKey()));
            transition.setConditionExpression(spec.conditionExpression() == null ? "{}" : spec.conditionExpression().toString());
            transition.setIsDefault(Boolean.TRUE.equals(spec.isDefault()));
            transition.setPriority(spec.priority());
            transitionRepository.save(transition);
        }
        draft.setStartStep(steps.get(configuration.startStepKey()));
        draft.setChangeNote(configuration.changeNote());
        draft.setGraph(configuration.graph() == null ? null : objectMapper.valueToTree(configuration.graph()).toString());
        var schema = configuration.formSchema().deepCopy();
        schema.path("fields").forEach(field -> {
            if (field instanceof ObjectNode object) object.put("affectsApproval", true);
        });
        draft.setFormSchema(schema.toString());
        draft.setUpdatedAt(Instant.now());
        versionRepository.flush();
    }

    private JsonNode parseJson(String jsonStr) {
        if (jsonStr == null || jsonStr.isBlank()) return null;
        try {
            return objectMapper.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).readTree(jsonStr);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Invalid persisted workflow JSON", e);
        }
    }

}
