import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SlaCalendar } from '@/shared/types/workflow';
import { SlaCalendarEditor } from './SlaCalendarEditor';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { ArrowLeft, Copy, Plus, Save, Trash2 } from 'lucide-react';

export type AssignmentType = 'USER' | 'GROUP' | 'DEPARTMENT_MANAGER' | 'REQUESTER_MANAGER';
export type JoinMode = 'AND' | 'OR';
export type BranchTargetType = 'STEP' | 'END';

export interface WorkflowBranchItem {
  id: string;
  name: string;
  conditionExpr: string;
  priority: number;
  isDefault: boolean;
  targetType: BranchTargetType;
  targetStepKey: string;
}

export interface WorkflowStepItem {
  id: string;
  stepKey: string;
  name: string;
  assignmentType: AssignmentType;
  assignmentTarget: string;
  slaHours: number;
  joinMode: JoinMode;
  branches: WorkflowBranchItem[];
}

export interface ValidationViolation {
  path: string;
  message: string;
}

interface EditorFormState {
  name: string;
  category: string;
  changeNote: string;
  formSchemaJson: string;
  slaCalendar: SlaCalendar | null;
  steps: WorkflowStepItem[];
}

const DEFAULT_SCHEMA = '{\n  "steps": [],\n  "fields": []\n}';

function createClientId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function createEmptyBranch(index = 0): WorkflowBranchItem {
  return {
    id: createClientId('br'),
    name: index === 0 ? 'Mặc định' : `Nhánh ${index + 1}`,
    conditionExpr: index === 0 ? '' : '{"field":"approved","op":"EQ","value":true}',
    priority: index + 1,
    isDefault: index === 0,
    targetType: 'END',
    targetStepKey: '',
  };
}

function createEmptyStep(index = 0): WorkflowStepItem {
  return {
    id: createClientId('st'),
    stepKey: `STEP_${index + 1}`,
    name: `Bước ${index + 1}`,
    assignmentType: 'GROUP',
    assignmentTarget: '',
    slaHours: 24,
    joinMode: 'AND',
    branches: [createEmptyBranch(0)],
  };
}

function normalizeSteps(rawSteps: any): WorkflowStepItem[] {
  if (!Array.isArray(rawSteps)) return [];

  const validAssignments: AssignmentType[] = ['USER', 'GROUP', 'DEPARTMENT_MANAGER', 'REQUESTER_MANAGER'];
  const validJoins: JoinMode[] = ['AND', 'OR'];
  const validTargets: BranchTargetType[] = ['STEP', 'END'];

  return rawSteps.map((st: any, sIdx: number) => {
    const assignmentType: AssignmentType = validAssignments.includes(st?.assignmentType)
      ? st.assignmentType
      : 'GROUP';
    const joinMode: JoinMode = validJoins.includes(st?.joinMode) ? st.joinMode : 'AND';
    const rawBranches = Array.isArray(st?.branches) ? st.branches : [];

    const branches: WorkflowBranchItem[] = rawBranches.map((br: any, bIdx: number) => {
      const targetType: BranchTargetType = validTargets.includes(br?.targetType)
        ? br.targetType
        : br?.targetStepKey
          ? 'STEP'
          : 'END';

      return {
        id: br?.id != null ? String(br.id) : createClientId('br'),
        name: typeof br?.name === 'string' ? br.name : `Nhánh ${bIdx + 1}`,
        conditionExpr: typeof br?.conditionExpr === 'string' ? br.conditionExpr : '',
        priority: Number.isFinite(Number(br?.priority)) ? Number(br.priority) : bIdx + 1,
        isDefault: Boolean(br?.isDefault),
        targetType,
        targetStepKey: targetType === 'STEP' ? String(br?.targetStepKey ?? '') : '',
      };
    });

    return {
      id: st?.id != null ? String(st.id) : createClientId('st'),
      stepKey:
        typeof st?.stepKey === 'string' && st.stepKey.trim()
          ? st.stepKey
          : `STEP_${sIdx + 1}`,
      name: typeof st?.name === 'string' ? st.name : `Bước ${sIdx + 1}`,
      assignmentType,
      assignmentTarget:
        st?.assignmentTarget != null ? String(st.assignmentTarget) : '',
      slaHours: Number.isFinite(Number(st?.slaHours)) ? Number(st.slaHours) : 24,
      joinMode,
      branches,
    };
  });
}

function syncStepsIntoSchemaJson(schemaJson: string, steps: WorkflowStepItem[]): string {
  try {
    const parsed = JSON.parse(schemaJson);
    const baseObj = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : { fields: [] };

    return JSON.stringify(
      {
        ...baseObj,
        steps: steps.map((st) => ({
          stepKey: st.stepKey.trim(),
          name: st.name.trim(),
          assignmentType: st.assignmentType,
          assignmentTarget: st.assignmentTarget.trim(),
          slaHours: Number(st.slaHours) || 0,
          joinMode: st.joinMode,
          branches: st.branches.map((br) => ({
            name: br.name.trim(),
            conditionExpr: br.conditionExpr.trim(),
            priority: Number(br.priority) || 1,
            isDefault: Boolean(br.isDefault),
            targetType: br.targetType,
            targetStepKey: br.targetType === 'STEP' ? br.targetStepKey.trim() : null,
          })),
        })),
      },
      null,
      2
    );
  } catch {
    return schemaJson;
  }
}

function buildFormFromVersion(
  ver: any,
  workflowName: string
): EditorFormState {
  let formattedSchema = DEFAULT_SCHEMA;
  let parsedSteps: WorkflowStepItem[] = [];

  if (typeof ver?.formSchemaJson === 'string' && ver.formSchemaJson.trim()) {
    try {
      const parsed = JSON.parse(ver.formSchemaJson);
      formattedSchema = JSON.stringify(parsed, null, 2);
      parsedSteps = normalizeSteps(parsed?.steps);
    } catch {
      formattedSchema = ver.formSchemaJson;
    }
  } else if (ver?.formSchema) {
    formattedSchema = JSON.stringify(ver.formSchema, null, 2);
  } else if (ver?.schema) {
    formattedSchema = JSON.stringify(ver.schema, null, 2);
    parsedSteps = normalizeSteps(ver.schema?.steps);
  }

  if (Array.isArray(ver?.steps) && ver.steps.length > 0) {
    parsedSteps = normalizeSteps(ver.steps.map((step: any) => ({
      ...step,
      name: step.stepName,
      assignmentType: step.assigneeType,
      assignmentTarget: step.assigneeUserId ?? step.assigneeGroupId,
      branches: (ver.transitions ?? []).filter((edge: any) => edge.fromStepKey === step.stepKey)
        .map((edge: any) => ({ ...edge, conditionExpr: edge.isDefault ? '' : JSON.stringify(edge.conditionExpression),
          targetType: edge.targetType === 'END_APPROVED' ? 'END' : edge.targetType, targetStepKey: edge.toStepKey })),
    })));
    formattedSchema = syncStepsIntoSchemaJson(formattedSchema, parsedSteps);
  }

  return {
    name: ver?.name ?? workflowName ?? '',
    category: ver?.category ?? 'General',
    changeNote: ver?.changeNote ?? '',
    formSchemaJson: formattedSchema,
    slaCalendar: ver?.slaCalendar ?? null,
    steps: parsedSteps,
  };
}

function extractViolations(err: any): ValidationViolation[] {
  const rawList =
    err?.violations ||
    err?.errors ||
    err?.data?.violations ||
    err?.data?.errors ||
    err?.response?.data?.violations;

  if (!Array.isArray(rawList)) return [];

  return rawList
    .map((item: any) => ({
      path: String(item?.path ?? item?.field ?? 'general'),
      message: String(item?.message ?? item?.defaultMessage ?? 'Giá trị không hợp lệ'),
    }))
    .filter((v) => Boolean(v.message));
}

function validateStepsAndBranches(steps: WorkflowStepItem[]): ValidationViolation[] {
  const list: ValidationViolation[] = [];
  const seenKeys = new Set<string>();
  const validStepKeys = new Set(
    steps.map((s) => s.stepKey.trim()).filter(Boolean)
  );

  steps.forEach((step, sIdx) => {
    const key = step.stepKey.trim();
    if (!key) {
      list.push({
        path: `steps[${sIdx}].stepKey`,
        message: 'stepKey không được để trống.',
      });
    } else if (seenKeys.has(key)) {
      list.push({
        path: `steps[${sIdx}].stepKey`,
        message: `stepKey "${key}" bị trùng lặp.`,
      });
    } else {
      seenKeys.add(key);
    }

    if (!step.assignmentTarget.trim()) {
      list.push({
        path: `steps[${sIdx}].assignmentTarget`,
        message: 'Vui lòng nhập đối tượng phân công (assignmentTarget).',
      });
    }

    if (Number(step.slaHours) <= 0) {
      list.push({
        path: `steps[${sIdx}].slaHours`,
        message: 'SLA phải lớn hơn 0 giờ.',
      });
    }

    step.branches.forEach((br, bIdx) => {
      if (Number(br.priority) <= 0) {
        list.push({
          path: `steps[${sIdx}].branches[${bIdx}].priority`,
          message: 'Priority nhánh phải lớn hơn hoặc bằng 1.',
        });
      }

      if (br.targetType === 'STEP') {
        const targetKey = br.targetStepKey.trim();
        if (!targetKey) {
          list.push({
            path: `steps[${sIdx}].branches[${bIdx}].targetStepKey`,
            message: 'Nhánh đích STEP cần chọn hoặc nhập targetStepKey.',
          });
        } else if (validStepKeys.size > 0 && !validStepKeys.has(targetKey)) {
          list.push({
            path: `steps[${sIdx}].branches[${bIdx}].targetStepKey`,
            message: `Không tìm thấy stepKey đích "${targetKey}".`,
          });
        }
      }
    });
  });

  return list;
}

function ApprovalFieldSettings({ schemaJson, disabled, onChange }: {
  schemaJson: string;
  disabled: boolean;
  onChange: (json: string) => void;
}) {
  let schema: { fields?: { key: string; label: string; affectsApproval?: boolean }[] };
  try {
    schema = JSON.parse(schemaJson);
  } catch {
    return null;
  }
  if (!Array.isArray(schema?.fields) || !schema.fields.length) return null;
  const fields = schema.fields;
  return <fieldset className="space-y-2">
    <legend className="text-sm font-medium">Trường ảnh hưởng phê duyệt</legend>
    {fields.map((field, index) => field && typeof field.key === 'string' && (
      <label key={index} className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={field.affectsApproval !== false} disabled={disabled}
          onChange={(event) => onChange(JSON.stringify({
            ...schema,
            fields: fields.map((item, row) => row === index
              ? { ...item, affectsApproval: event.target.checked } : item),
          }, null, 2))} />
        {field.label || field.key}
      </label>
    ))}
  </fieldset>;
}

export const WorkflowEditorPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();


  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [violations, setViolations] = useState<ValidationViolation[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [cloningVersionId, setCloningVersionId] = useState<string | null>(null);
  const hydratedVersionKeyRef = useRef<string | null>(null);

  const [formState, setFormState] = useState<EditorFormState>({
    name: '',
    category: 'General',
    changeNote: '',
    formSchemaJson: DEFAULT_SCHEMA,
    slaCalendar: null,
    steps: [],
  });

  const { data: workflow, isLoading } = useQuery({
    queryKey: ['workflow-detail', id],
    queryFn: () => apiClient<any>(`${ENDPOINTS.WORKFLOWS}/${id}`),
    enabled: !!id,
  });

  const versions: any[] = workflow?.versions || [];

  const activeVersion = useMemo(() => {
    if (!versions.length) return null;
    return (
      versions.find((v: any) => v.id === selectedVersionId) ||
      versions.find((v: any) => v.status === 'DRAFT') ||
      versions[0]
    );
  }, [versions, selectedVersionId]);

  const isDraftEditable = activeVersion?.status === 'DRAFT';

  const violationsByPath = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const v of violations) {
      if (!map[v.path]) map[v.path] = [];
      map[v.path].push(v.message);
    }
    return map;
  }, [violations]);

  const getPathErrors = (path: string) => violationsByPath[path] || [];

  useEffect(() => {
    if (!workflow || versions.length === 0) return;
    const exists = versions.some((v: any) => v.id === selectedVersionId);
    if (!selectedVersionId || !exists) {
      const firstDraft = versions.find((v: any) => v.status === 'DRAFT');
      setSelectedVersionId((firstDraft || versions[0]).id);
    }
  }, [workflow, versions, selectedVersionId]);

  useEffect(() => {
    if (!workflow || !activeVersion) return;
    const versionKey = `${activeVersion.id}:${activeVersion.status}:${activeVersion.updatedAt ?? ''}`;
    if (hydratedVersionKeyRef.current === versionKey) return;

    hydratedVersionKeyRef.current = versionKey;
    setFormState(buildFormFromVersion(activeVersion, workflow.name));
    setError(null);
    setViolations([]);
  }, [workflow, activeVersion]);

  const publishMutation = useMutation({
    mutationFn: (versionId: string) =>
      apiClient(`${ENDPOINTS.WORKFLOW_VERSIONS}/${versionId}/publish`, {
        method: 'POST',
        body: JSON.stringify({ lockVersion: activeVersion?.lockVersion }),
      }),
    onSuccess: () => {
      setError(null);
      setViolations([]);
      setNotice('Đã xuất bản (PUBLISHED) phiên bản quy trình.');
      hydratedVersionKeyRef.current = null;
      queryClient.invalidateQueries({ queryKey: ['workflow-detail', id] });
    },
    onError: (err: any) => {
      setNotice(null);
      setViolations(extractViolations(err));
      setError(err?.message || 'Không thể xuất bản phiên bản này');
    },
  });

  const saveDraftMutation = useMutation({
    mutationFn: async (payload: EditorFormState) => {
      if (!activeVersion?.id) return null;
      const normalizedJson = syncStepsIntoSchemaJson(payload.formSchemaJson, payload.steps);
      JSON.parse(normalizedJson);

      return apiClient(`${ENDPOINTS.WORKFLOW_VERSIONS}/${activeVersion.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          lockVersion: activeVersion.lockVersion,
          formSchema: JSON.parse(payload.formSchemaJson),
          slaCalendar: payload.slaCalendar,
          startStepKey: payload.steps.some((step) => step.stepKey === activeVersion.startStepKey)
            ? activeVersion.startStepKey : payload.steps[0]?.stepKey.trim(),
          changeNote: payload.changeNote,
          steps: payload.steps.map((step, index) => {
            const previous = activeVersion.steps?.find((entry: any) => String(entry.id) === step.id);
            return {
              stepKey: step.stepKey.trim(),
              stepName: step.name.trim(),
              displayOrder: index + 1,
              assigneeType: step.assignmentType,
              assigneeUserId: step.assignmentType === 'USER' ? step.assignmentTarget.trim() || null : null,
              assigneeGroupId: step.assignmentType === 'GROUP' ? step.assignmentTarget.trim() || null : null,
              slaHours: Number(step.slaHours) || null,
              allowRequestChanges: previous?.allowRequestChanges ?? true,
            };
          }),
          transitions: payload.steps.flatMap((step) => step.branches.map((edge) => ({
            fromStepKey: step.stepKey.trim(),
            targetType: edge.targetType === 'END' ? 'END_APPROVED' : 'STEP',
            toStepKey: edge.targetType === 'STEP' ? edge.targetStepKey.trim() : null,
            conditionExpression: edge.isDefault ? {} : JSON.parse(edge.conditionExpr),
            isDefault: edge.isDefault,
            priority: Number(edge.priority) || 1,
          }))),
        }),
      });
    },
    onSuccess: (_data, variables) => {
      setError(null);
      setViolations([]);
      setNotice('Đã lưu thay đổi bản nháp (DRAFT).');
      const normalizedJson = syncStepsIntoSchemaJson(
        variables.formSchemaJson,
        variables.steps
      );
      setFormState((prev) => ({ ...prev, formSchemaJson: normalizedJson }));
      hydratedVersionKeyRef.current = null;
      queryClient.invalidateQueries({ queryKey: ['workflow-detail', id] });
    },
    onError: (err: any) => {
      setNotice(null);
      setViolations(extractViolations(err));
      setError(
        err?.message || 'Không thể lưu bản nháp. Dữ liệu form vẫn được giữ lại.'
      );
    },
  });

  const cloneDraftMutation = useMutation({
    mutationFn: async (sourceVersion: any) => {
      setCloningVersionId(sourceVersion.id);
      return apiClient(`${ENDPOINTS.WORKFLOWS}/${id}/versions`, {
        method: 'POST',
        body: JSON.stringify({
          cloneFromVersionId: sourceVersion.id,
        }),
      });
    },
    onSuccess: (created: any) => {
      setError(null);
      setViolations([]);
      setNotice('Đã tạo bản nháp mới (Clone DRAFT).');
      hydratedVersionKeyRef.current = null;
      if (created?.id) {
        setSelectedVersionId(created.id);
      }
      queryClient.invalidateQueries({ queryKey: ['workflow-detail', id] });
    },
    onError: (err: any) => {
      setNotice(null);
      setError(
        err?.message || 'Không thể clone phiên bản. Dữ liệu hiện tại được giữ lại.'
      );
    },
    onSettled: () => {
      setCloningVersionId(null);
    },
  });

  const handleSelectVersion = (versionId: string) => {
    if (versionId === selectedVersionId) return;
    setSelectedVersionId(versionId);
    setError(null);
    setViolations([]);
    setNotice(null);
  };

  const handleFieldChange = <K extends keyof EditorFormState>(
    key: K,
    value: EditorFormState[K]
  ) => {
    if (!isDraftEditable) return;
    setFormState((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'formSchemaJson' && typeof value === 'string') {
        try {
          const parsed = JSON.parse(value);
          if (Array.isArray(parsed?.steps)) {
            next.steps = normalizeSteps(parsed.steps);
          }
        } catch {
          // Giữ nguyên steps hiện tại nếu người dùng đang gõ dở JSON
        }
      }
      return next;
    });
  };

  const updateSteps = (updater: (prevSteps: WorkflowStepItem[]) => WorkflowStepItem[]) => {
    if (!isDraftEditable) return;
    setFormState((prev) => {
      const nextSteps = updater(prev.steps);
      return {
        ...prev,
        steps: nextSteps,
        formSchemaJson: syncStepsIntoSchemaJson(prev.formSchemaJson, nextSteps),
      };
    });
  };

  const handleAddStep = () => {
    updateSteps((prev) => [...prev, createEmptyStep(prev.length)]);
  };

  const handleRemoveStep = (stepIndex: number) => {
    updateSteps((prev) => prev.filter((_, idx) => idx !== stepIndex));
  };

  const handleStepFieldChange = <K extends keyof Omit<WorkflowStepItem, 'branches'>>(
    stepIndex: number,
    field: K,
    value: WorkflowStepItem[K]
  ) => {
    updateSteps((prev) =>
      prev.map((st, idx) => (idx === stepIndex ? { ...st, [field]: value } : st))
    );
  };

  const handleAddBranch = (stepIndex: number) => {
    updateSteps((prev) =>
      prev.map((st, idx) =>
        idx === stepIndex
          ? { ...st, branches: [...st.branches, createEmptyBranch(st.branches.length)] }
          : st
      )
    );
  };

  const handleRemoveBranch = (stepIndex: number, branchIndex: number) => {
    updateSteps((prev) =>
      prev.map((st, idx) =>
        idx === stepIndex
          ? { ...st, branches: st.branches.filter((_, bIdx) => bIdx !== branchIndex) }
          : st
      )
    );
  };

  const handleBranchFieldChange = <K extends keyof WorkflowBranchItem>(
    stepIndex: number,
    branchIndex: number,
    field: K,
    value: WorkflowBranchItem[K]
  ) => {
    updateSteps((prev) =>
      prev.map((st, idx) => {
        if (idx !== stepIndex) return st;
        const nextBranches = st.branches.map((br, bIdx) => {
          if (bIdx !== branchIndex) return br;
          const updated: WorkflowBranchItem = { ...br, [field]: value };
          if (field === 'targetType' && value === 'END') {
            updated.targetStepKey = '';
          }
          return updated;
        });
        return { ...st, branches: nextBranches };
      })
    );
  };

  const handleSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDraftEditable || saveDraftMutation.isPending) return;

    setError(null);
    setViolations([]);
    setNotice(null);

    const clientViolations: ValidationViolation[] = [];
    if (!formState.name.trim()) {
      clientViolations.push({
        path: 'name',
        message: 'Tên quy trình không được để trống.',
      });
    }

    try {
      JSON.parse(formState.formSchemaJson);
    } catch {
      clientViolations.push({
        path: 'formSchemaJson',
        message: 'Form schema chưa đúng định dạng JSON.',
      });
    }

    clientViolations.push(...validateStepsAndBranches(formState.steps));

    if (clientViolations.length > 0) {
      setViolations(clientViolations);
      setError('Có lỗi kiểm tra dữ liệu. Dữ liệu form vẫn được giữ lại.');
      return;
    }

    saveDraftMutation.mutate(formState);
  };

  if (isLoading || !workflow) {
    return <LoadingSpinner label="Đang tải chi tiết quy trình..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate('/workflows')}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{workflow.name}</h1>
            <p className="text-xs text-gray-500 font-mono">Mã: {workflow.code}</p>
          </div>
        </div>
      </div>

      {error && <Alert variant="error">{error}</Alert>}

      {violations.length > 0 && (
        <Alert variant="error">
          <div className="space-y-1">
            <div className="font-semibold">Chi tiết violations theo path:</div>
            <ul className="list-disc pl-5 text-xs space-y-0.5">
              {violations.map((v, i) => (
                <li key={`${v.path}-${i}`}>
                  <span className="font-mono font-semibold">{v.path}</span>: {v.message}
                </li>
              ))}
            </ul>
          </div>
        </Alert>
      )}

      {notice && <Alert variant="success">{notice}</Alert>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card title="Các phiên bản quy trình">
            <div className="space-y-4">
              {versions.map((ver: any) => {
                const isSelected = activeVersion?.id === ver.id;
                const isCloningThis =
                  cloningVersionId === ver.id && cloneDraftMutation.isPending;
                const badgeColor =
                  ver.status === 'PUBLISHED'
                    ? 'emerald'
                    : ver.status === 'DRAFT'
                      ? 'amber'
                      : 'gray';

                return (
                  <div
                    key={ver.id}
                    onClick={() => handleSelectVersion(ver.id)}
                    className={`p-4 rounded-xl border flex items-center justify-between cursor-pointer transition ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/40'
                        : 'border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-gray-900">
                          Phiên bản #{ver.versionNo}
                        </span>
                        <Badge color={badgeColor}>{ver.status}</Badge>
                      </div>
                      <p className="text-xs text-gray-500 mt-1">
                        {ver.changeNote || 'Không có ghi chú thay đổi'}
                      </p>
                    </div>

                    <div
                      className="flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => cloneDraftMutation.mutate(ver)}
                        disabled={cloneDraftMutation.isPending}
                        isLoading={isCloningThis}
                      >
                        <Copy className="w-4 h-4 mr-1" />
                        Clone DRAFT
                      </Button>

                      {ver.status === 'DRAFT' && (
                        <Button
                          size="sm"
                          onClick={() => publishMutation.mutate(ver.id)}
                          disabled={publishMutation.isPending}
                          isLoading={publishMutation.isPending}
                        >
                          Xuất bản (Publish)
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {activeVersion && (
            <Card
              title={`Trình chỉnh sửa — Phiên bản #${activeVersion.versionNo} (${activeVersion.status})`}
            >
              {!isDraftEditable && (
                <div className="mb-4">
                  <Alert variant="info">
                    Phiên bản đang ở trạng thái <strong>{activeVersion.status}</strong>{' '}
                    nên bị khóa sửa trực tiếp. Hãy bấm <strong>Clone DRAFT</strong> để
                    tạo bản nháp mới.
                  </Alert>
                </div>
              )}

              <form onSubmit={handleSaveDraft} className="space-y-5">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Tên quy trình
                  </label>
                  <input
                    type="text"
                    value={formState.name}
                    disabled={!isDraftEditable || saveDraftMutation.isPending}
                    onChange={(e) => handleFieldChange('name', e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100"
                  />
                  {getPathErrors('name').map((msg, idx) => (
                    <p key={idx} className="text-xs text-red-600 mt-1">
                      {msg}
                    </p>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Danh mục
                  </label>
                  <input
                    type="text"
                    value={formState.category}
                    disabled={!isDraftEditable || saveDraftMutation.isPending}
                    onChange={(e) => handleFieldChange('category', e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Ghi chú thay đổi
                  </label>
                  <input
                    type="text"
                    value={formState.changeNote}
                    disabled={!isDraftEditable || saveDraftMutation.isPending}
                    onChange={(e) => handleFieldChange('changeNote', e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:bg-gray-100"
                  />
                </div>

                {/* Steps & Branch Editor Typed (SCRUM-100) */}
                <div className="border-t pt-4 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-gray-900">
                        Steps & Branch Editor
                      </h3>
                      <p className="text-xs text-gray-500">
                        Cấu hình stepKey, assignment (4 kiểu), SLA, AND/OR và branch
                      </p>
                    </div>
                    {isDraftEditable && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={handleAddStep}
                        disabled={saveDraftMutation.isPending}
                      >
                        <Plus className="w-4 h-4 mr-1" />
                        Thêm Step
                      </Button>
                    )}
                  </div>

                  {formState.steps.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-gray-300 p-4 text-xs text-gray-500">
                      Chưa có step nào. Bấm <strong>Thêm Step</strong> để tạo bước quy trình.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {formState.steps.map((step, sIdx) => {
                        const stepKeyErrors = getPathErrors(`steps[${sIdx}].stepKey`);
                        const targetErrors = getPathErrors(
                          `steps[${sIdx}].assignmentTarget`
                        );
                        const slaErrors = getPathErrors(`steps[${sIdx}].slaHours`);

                        return (
                          <div
                            key={step.id}
                            className="rounded-xl border border-gray-200 p-4 space-y-4 bg-gray-50/50"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold uppercase tracking-wide text-gray-700">
                                Step #{sIdx + 1} — {step.stepKey || 'Chưa đặt key'}
                              </span>
                              {isDraftEditable && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => handleRemoveStep(sIdx)}
                                  disabled={saveDraftMutation.isPending}
                                >
                                  <Trash2 className="w-4 h-4 text-red-600" />
                                </Button>
                              )}
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-gray-700 mb-1">
                                  stepKey
                                </label>
                                <input
                                  type="text"
                                  value={step.stepKey}
                                  disabled={!isDraftEditable || saveDraftMutation.isPending}
                                  onChange={(e) =>
                                    handleStepFieldChange(sIdx, 'stepKey', e.target.value)
                                  }
                                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-mono disabled:bg-gray-100"
                                />
                                {stepKeyErrors.map((msg, i) => (
                                  <p key={i} className="text-xs text-red-600 mt-1">
                                    {msg}
                                  </p>
                                ))}
                              </div>

                              <div>
                                <label className="block text-xs font-medium text-gray-700 mb-1">
                                  Tên bước
                                </label>
                                <input
                                  type="text"
                                  value={step.name}
                                  disabled={!isDraftEditable || saveDraftMutation.isPending}
                                  onChange={(e) =>
                                    handleStepFieldChange(sIdx, 'name', e.target.value)
                                  }
                                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:bg-gray-100"
                                />
                              </div>

                              <div>
                                <label className="block text-xs font-medium text-gray-700 mb-1">
                                  Kiểu assignment
                                </label>
                                <select
                                  value={step.assignmentType}
                                  disabled={!isDraftEditable || saveDraftMutation.isPending}
                                  onChange={(e) =>
                                    handleStepFieldChange(
                                      sIdx,
                                      'assignmentType',
                                      e.target.value as AssignmentType
                                    )
                                  }
                                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:bg-gray-100"
                                >
                                  <option value="GROUP">GROUP</option>
                                  <option value="USER">USER</option>
                                  <option value="DEPARTMENT_MANAGER">DEPARTMENT_MANAGER</option>
                                  <option value="REQUESTER_MANAGER">REQUESTER_MANAGER</option>
                                </select>
                              </div>

                              <div>
                                <label className="block text-xs font-medium text-gray-700 mb-1">
                                  Đối tượng assignment
                                </label>
                                <input
                                  type="text"
                                  value={step.assignmentTarget}
                                  disabled={!isDraftEditable || saveDraftMutation.isPending}
                                  onChange={(e) =>
                                    handleStepFieldChange(
                                      sIdx,
                                      'assignmentTarget',
                                      e.target.value
                                    )
                                  }
                                  placeholder="VD: MANAGER, user-101, DEPT_HR..."
                                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:bg-gray-100"
                                />
                                {targetErrors.map((msg, i) => (
                                  <p key={i} className="text-xs text-red-600 mt-1">
                                    {msg}
                                  </p>
                                ))}
                              </div>

                              <div>
                                <label className="block text-xs font-medium text-gray-700 mb-1">
                                  SLA (giờ)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  value={step.slaHours}
                                  disabled={!isDraftEditable || saveDraftMutation.isPending}
                                  onChange={(e) =>
                                    handleStepFieldChange(
                                      sIdx,
                                      'slaHours',
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:bg-gray-100"
                                />
                                {slaErrors.map((msg, i) => (
                                  <p key={i} className="text-xs text-red-600 mt-1">
                                    {msg}
                                  </p>
                                ))}
                              </div>

                              <div>
                                <label className="block text-xs font-medium text-gray-700 mb-1">
                                  Chế độ điều kiện (AND / OR)
                                </label>
                                <select
                                  value={step.joinMode}
                                  disabled={!isDraftEditable || saveDraftMutation.isPending}
                                  onChange={(e) =>
                                    handleStepFieldChange(
                                      sIdx,
                                      'joinMode',
                                      e.target.value as JoinMode
                                    )
                                  }
                                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:bg-gray-100"
                                >
                                  <option value="AND">AND</option>
                                  <option value="OR">OR</option>
                                </select>
                              </div>
                            </div>

                            {/* Branches của Step */}
                            <div className="space-y-2 pt-2 border-t border-gray-200">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-medium text-gray-700">
                                  Branches
                                </span>
                                {isDraftEditable && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => handleAddBranch(sIdx)}
                                    disabled={saveDraftMutation.isPending}
                                  >
                                    <Plus className="w-3.5 h-3.5 mr-1" />
                                    Thêm Branch
                                  </Button>
                                )}
                              </div>

                              {step.branches.map((br, bIdx) => {
                                const priorityErrors = getPathErrors(
                                  `steps[${sIdx}].branches[${bIdx}].priority`
                                );
                                const branchTargetErrors = getPathErrors(
                                  `steps[${sIdx}].branches[${bIdx}].targetStepKey`
                                );

                                return (
                                  <div
                                    key={br.id}
                                    className="rounded-lg border border-gray-200 bg-white p-3 space-y-2"
                                  >
                                    <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                                      <div>
                                        <label className="block text-[11px] text-gray-600 mb-1">
                                          Tên nhánh
                                        </label>
                                        <input
                                          type="text"
                                          value={br.name}
                                          disabled={
                                            !isDraftEditable || saveDraftMutation.isPending
                                          }
                                          onChange={(e) =>
                                            handleBranchFieldChange(
                                              sIdx,
                                              bIdx,
                                              'name',
                                              e.target.value
                                            )
                                          }
                                          className="w-full rounded border border-gray-300 px-2.5 py-1 text-xs disabled:bg-gray-100"
                                        />
                                      </div>

                                      <div>
                                        <label className="block text-[11px] text-gray-600 mb-1">
                                          Priority
                                        </label>
                                        <input
                                          type="number"
                                          min={1}
                                          value={br.priority}
                                          disabled={
                                            !isDraftEditable || saveDraftMutation.isPending
                                          }
                                          onChange={(e) =>
                                            handleBranchFieldChange(
                                              sIdx,
                                              bIdx,
                                              'priority',
                                              Number(e.target.value)
                                            )
                                          }
                                          className="w-full rounded border border-gray-300 px-2.5 py-1 text-xs disabled:bg-gray-100"
                                        />
                                        {priorityErrors.map((msg, i) => (
                                          <p key={i} className="text-xs text-red-600 mt-0.5">
                                            {msg}
                                          </p>
                                        ))}
                                      </div>

                                      <div>
                                        <label className="block text-[11px] text-gray-600 mb-1">
                                          Đích (STEP / END)
                                        </label>
                                        <select
                                          value={br.targetType}
                                          disabled={
                                            !isDraftEditable || saveDraftMutation.isPending
                                          }
                                          onChange={(e) =>
                                            handleBranchFieldChange(
                                              sIdx,
                                              bIdx,
                                              'targetType',
                                              e.target.value as BranchTargetType
                                            )
                                          }
                                          className="w-full rounded border border-gray-300 px-2.5 py-1 text-xs disabled:bg-gray-100"
                                        >
                                          <option value="END">END</option>
                                          <option value="STEP">STEP</option>
                                        </select>
                                      </div>

                                      <div>
                                        <label className="block text-[11px] text-gray-600 mb-1">
                                          targetStepKey
                                        </label>
                                        <input
                                          type="text"
                                          value={br.targetStepKey}
                                          disabled={
                                            !isDraftEditable ||
                                            br.targetType !== 'STEP' ||
                                            saveDraftMutation.isPending
                                          }
                                          onChange={(e) =>
                                            handleBranchFieldChange(
                                              sIdx,
                                              bIdx,
                                              'targetStepKey',
                                              e.target.value
                                            )
                                          }
                                          placeholder={
                                            br.targetType === 'STEP' ? 'VD: STEP_2' : 'END'
                                          }
                                          className="w-full rounded border border-gray-300 px-2.5 py-1 text-xs font-mono disabled:bg-gray-100"
                                        />
                                        {branchTargetErrors.map((msg, i) => (
                                          <p key={i} className="text-xs text-red-600 mt-0.5">
                                            {msg}
                                          </p>
                                        ))}
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <label className="flex items-center gap-1.5 text-xs text-gray-700">
                                        <input
                                          type="checkbox"
                                          checked={br.isDefault}
                                          disabled={
                                            !isDraftEditable || saveDraftMutation.isPending
                                          }
                                          onChange={(e) =>
                                            handleBranchFieldChange(
                                              sIdx,
                                              bIdx,
                                              'isDefault',
                                              e.target.checked
                                            )
                                          }
                                        />
                                        <span>Default branch</span>
                                      </label>

                                      {isDraftEditable && step.branches.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveBranch(sIdx, bIdx)}
                                          className="text-xs text-red-600 hover:underline"
                                        >
                                          Xóa nhánh
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Form Schema (JSON)
                  </label>
                  <textarea
                    rows={6}
                    value={formState.formSchemaJson}
                    disabled={!isDraftEditable || saveDraftMutation.isPending}
                    onChange={(e) =>
                      handleFieldChange('formSchemaJson', e.target.value)
                    }
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 font-mono text-xs disabled:bg-gray-100"
                  />
                  {getPathErrors('formSchemaJson').map((msg, idx) => (
                    <p key={idx} className="text-xs text-red-600 mt-1">
                      {msg}
                    </p>
                  ))}
                </div>

                <ApprovalFieldSettings
                  schemaJson={formState.formSchemaJson}
                  disabled={!isDraftEditable || saveDraftMutation.isPending}
                  onChange={(json) => handleFieldChange('formSchemaJson', json)}
                />
                <SlaCalendarEditor calendar={formState.slaCalendar}
                  disabled={!isDraftEditable || saveDraftMutation.isPending}
                  onChange={(calendar) => handleFieldChange('slaCalendar', calendar)} />

                {isDraftEditable && (
                  <div className="pt-2">
                    <Button type="submit" isLoading={saveDraftMutation.isPending}>
                      <Save className="w-4 h-4 mr-1.5" />
                      Lưu bản nháp (DRAFT)
                    </Button>
                  </div>
                )}
              </form>
            </Card>
          )}
        </div>

        <div>
          <Card title="Quy tắc thiết kế bất biến">
            <div className="text-xs text-gray-600 space-y-2 leading-relaxed">
              <p>• Sau khi xuất bản (PUBLISHED), phiên bản quy trình sẽ trở thành bất biến.</p>
              <p>• Các hồ sơ đã tạo sẽ giữ nguyên phiên bản đã pin cho đến khi hoàn tất.</p>
              <p>• Để cập nhật các trường biểu mẫu hoặc bước duyệt, vui lòng tạo phiên bản mới (Clone DRAFT).</p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
