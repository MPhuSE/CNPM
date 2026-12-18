import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowDown,
  CheckCircle2,
  Clock,
  FileText,
  Flag,
  GitBranch,
  Layers,
  Play,
  ShieldAlert,
} from 'lucide-react';
import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { WorkflowSummary } from '@/shared/types/workflow';
import { cn } from '@/shared/utils/cn';
import { requestApi } from '../api/requestApi';
import { DynamicFormHandle, DynamicFormRenderer } from '../components/DynamicFormRenderer';
import { extractFieldErrorsFromApiError } from '../utils/dynamicFormSchema';
import { buildRoutingPreview } from '../utils/routingPreview';
import {
  analyzeDraftVersionMigration,
  canonicalJsonSignature,
  classifyRequestApiError,
  CommandKeyManager,
  DraftVersionMigrationAnalysis,
} from '../utils/commandSafety';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
import { Modal } from '@/shared/ui/Modal';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';

const createDraftSchema = z.object({
  workflowVersionId: z.string().min(1, 'Vui lòng chọn loại quy trình ở mục 01'),
  title: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập tiêu đề hồ sơ')
    .max(250, 'Tiêu đề hồ sơ không được vượt quá 250 ký tự'),
});

type CreateDraftFormValues = z.infer<typeof createDraftSchema>;

interface CreatedDraftRefState {
  id: string;
  workflowVersionId: string;
  requestVersion: number;
  editVersion: number;
  syncedTitle: string;
  syncedFormDataSig: string;
}

interface PendingCreateMigration {
  currentWorkflow: WorkflowSummary;
  targetWorkflow: WorkflowSummary;
  analysis: DraftVersionMigrationAnalysis;
}

export const CreateRequestPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const dynamicFormRef = useRef<DynamicFormHandle>(null);
  const createdDraftRef = useRef<CreatedDraftRefState | null>(null);
  const commandKeysRef = useRef(new CommandKeyManager());
  const inFlightLockRef = useRef(false);

  const [serverError, setServerError] = useState<string | null>(null);
  const [canRetrySafely, setCanRetrySafely] = useState(false);
  const [lastSubmitMode, setLastSubmitMode] = useState<boolean>(false);
  const [isConflict, setIsConflict] = useState(false);
  const [liveFormValues, setLiveFormValues] = useState<Record<string, unknown>>({});
  const [pendingMigration, setPendingMigration] = useState<PendingCreateMigration | null>(null);

  const { data: workflows, isLoading } = useQuery({
    queryKey: ['workflows-available'],
    queryFn: () => apiClient<WorkflowSummary[]>(ENDPOINTS.WORKFLOWS_AVAILABLE),
  });

  const availableWorkflows = useMemo(
    () => (workflows ?? []).filter((w) => Boolean(w.activeVersionId)),
    [workflows]
  );

  const {
    control,
    handleSubmit,
    setValue,
    setError,
    watch,
    formState: { errors },
  } = useForm<CreateDraftFormValues>({
    resolver: zodResolver(createDraftSchema),
    defaultValues: {
      workflowVersionId: '',
      title: '',
    },
  });

  const selectedWorkflowVersionId = watch('workflowVersionId');

  // Auto-select the first published workflow so sections 02 and 03 populate immediately like Figma
  useEffect(() => {
    if (!selectedWorkflowVersionId && availableWorkflows.length > 0 && availableWorkflows[0].activeVersionId) {
      setValue('workflowVersionId', availableWorkflows[0].activeVersionId, { shouldValidate: false });
    }
  }, [availableWorkflows, selectedWorkflowVersionId, setValue]);

  const selectedWorkflow = useMemo(
    () => availableWorkflows.find((w) => w.activeVersionId === selectedWorkflowVersionId) ?? null,
    [availableWorkflows, selectedWorkflowVersionId]
  );

  const hasInlineSchema = Boolean(selectedWorkflow?.formSchema?.fields);
  const hasAttachments = selectedWorkflow?.formSchema?.fields.some((field) => field.type === 'attachment') ?? false;

  const routingPreview = useMemo(
    () => buildRoutingPreview(selectedWorkflow, liveFormValues),
    [selectedWorkflow, liveFormValues]
  );

  const createDraftMutation = useMutation({
    mutationFn: async ({
      values,
      formData,
      submitImmediately,
    }: {
      values: CreateDraftFormValues;
      formData?: Record<string, unknown>;
      submitImmediately: boolean;
    }) => {
      const normalizedTitle = values.title.trim();
      const formDataSig = canonicalJsonSignature(formData ?? {});
      let currentDraft = createdDraftRef.current;

      if (!currentDraft || currentDraft.workflowVersionId !== values.workflowVersionId) {
        const createSig = canonicalJsonSignature({
          workflowVersionId: values.workflowVersionId,
          title: normalizedTitle,
        });
        const createKey = commandKeysRef.current.getOrCreateKey('create-draft', createSig);
        const created = await requestApi.createDraft(
          {
            workflowVersionId: values.workflowVersionId,
            title: normalizedTitle,
          },
          createKey
        );
        currentDraft = {
          id: created.id,
          workflowVersionId: values.workflowVersionId,
          requestVersion: created.requestVersion,
          editVersion: created.editVersion ?? 0,
          syncedTitle: normalizedTitle,
          syncedFormDataSig: canonicalJsonSignature({}),
        };
        createdDraftRef.current = currentDraft;
      }

      let latestId = currentDraft.id;
      let reqVersion = currentDraft.requestVersion;
      let edVersion = currentDraft.editVersion;

      const needsDraftSync =
        (formData !== undefined && formDataSig !== currentDraft.syncedFormDataSig) ||
        normalizedTitle !== currentDraft.syncedTitle;

      if (needsDraftSync) {
        const updated = await requestApi.updateDraft(latestId, {
          title: normalizedTitle,
          formData: formData ?? {},
          requestVersion: reqVersion,
          editVersion: edVersion,
        });
        reqVersion = updated.requestVersion;
        edVersion = updated.editVersion ?? 0;
        createdDraftRef.current = {
          id: latestId,
          workflowVersionId: values.workflowVersionId,
          requestVersion: reqVersion,
          editVersion: edVersion,
          syncedTitle: normalizedTitle,
          syncedFormDataSig: formDataSig,
        };
      }

      if (submitImmediately) {
        const submitPayload = {
          requestVersion: reqVersion,
          editVersion: edVersion,
        };
        const submitSig = canonicalJsonSignature({
          id: latestId,
          ...submitPayload,
          title: normalizedTitle,
          formDataSig,
        });
        const submitKey = commandKeysRef.current.getOrCreateKey(`submit:${latestId}`, submitSig);
        const submitted = await requestApi.submitRequest(latestId, submitPayload, submitKey);
        return submitted;
      }

      return requestApi.getRequestDetail(latestId);
    },
    onSuccess: (res) => {
      createdDraftRef.current = null;
      commandKeysRef.current.clear();
      setCanRetrySafely(false);
      setIsConflict(false);
      queryClient.invalidateQueries({ queryKey: ['my-requests'] });
      navigate(`/my-requests/${res.id}`);
    },
    onError: async (err: any) => {
      const classified = classifyRequestApiError(err, 'Không thể khởi tạo hoặc gửi hồ sơ');

      if (classified.kind === 'VERSION_CLOSED' && selectedWorkflow) {
        setCanRetrySafely(false);
        setIsConflict(false);
        const refreshedList = await queryClient.fetchQuery({
          queryKey: ['workflows-available'],
          queryFn: () => apiClient<WorkflowSummary[]>(ENDPOINTS.WORKFLOWS_AVAILABLE),
        });
        const target =
          refreshedList.find((w) => w.activeVersionId === classified.targetVersionId) ??
          refreshedList.find((w) => w.code === selectedWorkflow.code && w.activeVersionId);

        if (target) {
          const analysis = analyzeDraftVersionMigration(
            selectedWorkflow.formSchema,
            target.formSchema,
            liveFormValues
          );
          setPendingMigration({
            currentWorkflow: selectedWorkflow,
            targetWorkflow: target,
            analysis,
          });
        }
        setServerError(classified.message);
        return;
      }

      setCanRetrySafely(classified.canRetryWithSameKey);
      setIsConflict(classified.kind === 'CONFLICT_409');

      if (classified.code === 'IDEMPOTENCY_KEY_REUSED' && createdDraftRef.current) {
        commandKeysRef.current.clear(`submit:${createdDraftRef.current.id}`);
      }

      if (classified.kind === 'CONFLICT_409' && createdDraftRef.current) {
        // Reload latest server version for the already-created draft without losing typed inputs
        try {
          const fresh = await requestApi.getRequestDetail(createdDraftRef.current.id);
          createdDraftRef.current = {
            ...createdDraftRef.current,
            requestVersion: fresh.requestVersion,
            editVersion: fresh.editVersion ?? 0,
          };
        } catch {
          // Keep prompt visible for manual reload
        }
      }

      if (selectedWorkflow?.formSchema) {
        const { fieldErrors, generalErrors } = extractFieldErrorsFromApiError(
          err,
          selectedWorkflow.formSchema
        );
        const titleErrIdx = generalErrors.findIndex((g) => g.startsWith('title:'));
        if (titleErrIdx >= 0) {
          setError('title', {
            type: 'server',
            message: generalErrors[titleErrIdx].replace(/^title:\s*/, ''),
          });
          generalErrors.splice(titleErrIdx, 1);
        }
        if (Object.keys(fieldErrors).length > 0) {
          dynamicFormRef.current?.setFieldErrors(fieldErrors);
        }
        setServerError(
          generalErrors.length > 0 ? `${classified.message} (${generalErrors.join('; ')})` : classified.message
        );
      } else {
        setServerError(classified.message);
      }
    },
    onSettled: () => {
      inFlightLockRef.current = false;
    },
  });

  const handleAction = (submitImmediately: boolean) =>
    handleSubmit(async (values) => {
      if (inFlightLockRef.current || createDraftMutation.isPending) return;
      setServerError(null);
      setCanRetrySafely(false);
      setIsConflict(false);
      setLastSubmitMode(submitImmediately);

      if (hasInlineSchema) {
        const mode = submitImmediately ? 'submit' : 'draft';
        const validFormData = await dynamicFormRef.current?.validateAndGetData(mode);
        if (!validFormData) return;
        inFlightLockRef.current = true;
        createDraftMutation.mutate({ values, formData: validFormData, submitImmediately });
        return;
      }

      inFlightLockRef.current = true;
      createDraftMutation.mutate({ values, submitImmediately: false });
    });

  const handleConfirmVersionMigration = async () => {
    if (!pendingMigration || inFlightLockRef.current) return;
    inFlightLockRef.current = true;
    try {
      const { targetWorkflow, analysis } = pendingMigration;
      const targetVersionId = targetWorkflow.activeVersionId!;

      if (createdDraftRef.current) {
        const migrateSig = canonicalJsonSignature({
          id: createdDraftRef.current.id,
          targetVersionId,
          requestVersion: createdDraftRef.current.requestVersion,
          editVersion: createdDraftRef.current.editVersion,
        });
        const migrateKey = commandKeysRef.current.getOrCreateKey(
          `draft-version:${createdDraftRef.current.id}`,
          migrateSig
        );
        const migrated = await requestApi.migrateDraftVersion(
          createdDraftRef.current.id,
          {
            targetVersionId,
            requestVersion: createdDraftRef.current.requestVersion,
            editVersion: createdDraftRef.current.editVersion,
          },
          migrateKey
        );
        createdDraftRef.current = {
          id: migrated.id,
          workflowVersionId: migrated.workflowVersionId,
          requestVersion: migrated.requestVersion,
          editVersion: migrated.editVersion ?? 0,
          syncedTitle: createdDraftRef.current.syncedTitle,
          syncedFormDataSig: canonicalJsonSignature(migrated.workingCopyData ?? {}),
        };
      }

      setValue('workflowVersionId', targetVersionId, { shouldValidate: true });
      setLiveFormValues(analysis.compatibleValues);
      dynamicFormRef.current?.applyValuesAsDirty(analysis.compatibleValues);
      setPendingMigration(null);
      setServerError(null);
    } catch (err: any) {
      const classified = classifyRequestApiError(err, 'Không thể cập nhật phiên bản quy trình cho bản nháp');
      setServerError(classified.message);
    } finally {
      inFlightLockRef.current = false;
    }
  };

  const handleSelectWorkflow = (versionId: string) => {
    if (versionId === selectedWorkflowVersionId) return;
    setValue('workflowVersionId', versionId, { shouldValidate: true });
    setLiveFormValues({});
    setServerError(null);
    setCanRetrySafely(false);
    setIsConflict(false);
    createdDraftRef.current = null;
    commandKeysRef.current.clear();
  };

  if (isLoading) {
    return <LoadingSpinner label="Đang tải danh sách quy trình khả dụng..." />;
  }

  return (
    <div className="max-w-6xl w-full mx-auto space-y-3.5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
          Tạo Hồ Sơ Yêu Cầu Mới
        </h1>
      </div>

      {serverError && (
        <Alert variant="error">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{serverError}</span>
            {canRetrySafely && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={createDraftMutation.isPending}
                onClick={() => handleAction(lastSubmitMode)()}
              >
                Thử lại an toàn
              </Button>
            )}
            {isConflict && createdDraftRef.current && (
              <span className="text-xs font-medium text-rose-700 dark:text-rose-300">
                Đã đồng bộ version mới nhất — vui lòng kiểm tra và bấm lại để xác nhận.
              </span>
            )}
          </div>
        </Alert>
      )}

      {/* 01 / Chọn quy trình nghiệp vụ */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            01 / CHỌN QUY TRÌNH NGHIỆP VỤ
          </span>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {availableWorkflows.length} quy trình khả dụng
          </span>
        </div>

        {availableWorkflows.length === 0 ? (
          <div className="bg-white dark:bg-[#273041] rounded-2xl border border-slate-200 dark:border-slate-700 p-4 text-sm text-slate-500 dark:text-slate-400">
            Hiện chưa có quy trình nào ở trạng thái đã xuất bản (PUBLISHED).
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {availableWorkflows.map((w) => {
              const isSelected = w.activeVersionId === selectedWorkflowVersionId;
              const totalSla = (w.steps ?? []).reduce((sum, s) => sum + (s.slaHours ?? 0), 0);

              return (
                <button
                  key={w.activeVersionId}
                  type="button"
                  onClick={() => handleSelectWorkflow(w.activeVersionId!)}
                  className={cn(
                    'text-left p-3 rounded-xl border transition-all bg-white dark:bg-[#273041] flex flex-col justify-between gap-2',
                    isSelected
                      ? 'border-blue-600 dark:border-blue-500 ring-2 ring-blue-100 dark:ring-blue-500/25 shadow-sm'
                      : 'border-slate-200 dark:border-slate-700/80 hover:border-blue-300 dark:hover:border-blue-500/60 hover:shadow-sm'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={cn(
                          'w-7 h-7 rounded-lg flex items-center justify-center shrink-0',
                          isSelected
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-700/80 text-slate-600 dark:text-slate-300'
                        )}
                      >
                        <Layers className="w-3.5 h-3.5" />
                      </div>
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                        {w.name}
                      </span>
                    </div>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-600 text-white shrink-0 shadow-sm">
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        Đang chọn
                      </span>
                    )}
                  </div>

                  {w.description && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">
                      {w.description}
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-700/70 text-[11px]">
                    <span className="font-mono text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-700/80 px-1.5 py-0.5 rounded">
                      v{w.activeVersionNo || 1}
                    </span>
                    {totalSla > 0 && (
                      <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        SLA: {totalSla}h
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
        {errors.workflowVersionId?.message && (
          <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{errors.workflowVersionId.message}</p>
        )}
      </section>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {/* 02 / Thông tin biểu mẫu động */}
        <section className="lg:col-span-2 bg-white dark:bg-[#273041] rounded-2xl border border-slate-200/90 dark:border-slate-700/80 shadow-sm overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                02 / BIỂU MẪU ĐỘNG
              </span>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {selectedWorkflow
                  ? `Chi tiết đề xuất: ${selectedWorkflow.name}`
                  : 'Thông tin khởi tạo hồ sơ'}
              </h2>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div>
              <label
                htmlFor="create-request-title"
                className="block text-[13px] font-semibold text-slate-800 dark:text-slate-200 mb-1"
              >
                Tiêu đề hồ sơ <span className="text-rose-500">*</span>
              </label>
              <Controller
                name="title"
                control={control}
                render={({ field }) => (
                  <input
                    id="create-request-title"
                    type="text"
                    maxLength={250}
                    placeholder="VD: Mua sắm màn hình Dell 27 inch cho bộ phận Dev"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    className={cn(
                      'w-full px-3 py-1.5 border rounded-xl text-sm text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-900/70 transition-all',
                      'placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2',
                      errors.title
                        ? 'border-rose-300 dark:border-rose-500/70 focus:ring-rose-500/20 focus:border-rose-500'
                        : 'border-slate-200 dark:border-slate-700 focus:ring-blue-500/20 focus:border-blue-600'
                    )}
                  />
                )}
              />
              {errors.title?.message && (
                <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">{errors.title.message}</p>
              )}
            </div>

            {hasInlineSchema && selectedWorkflow?.formSchema ? (
              <div className="pt-2.5 border-t border-slate-100 dark:border-slate-700/70">
                <DynamicFormRenderer
                  ref={dynamicFormRef}
                  schema={{ ...selectedWorkflow.formSchema,
                    fields: selectedWorkflow.formSchema.fields.filter((field) => field.type !== 'attachment') }}
                  values={liveFormValues}
                  compact
                  resetKey={selectedWorkflow.activeVersionId || 'none'}
                  onValuesChange={setLiveFormValues}
                />
                {hasAttachments && <p className="mt-2 text-sm text-slate-600">Lưu nháp để tải chứng từ lên.</p>}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 p-4 flex items-start gap-3">
                <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed space-y-1">
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    {selectedWorkflow
                      ? `Biểu mẫu sẽ được tải tự động theo phiên bản v${selectedWorkflow.activeVersionNo || 1} đã pin`
                      : 'Chọn một quy trình ở mục 01 để khởi tạo'}
                  </p>
                  <p>
                    Sau khi bấm <strong>Tạo bản nháp</strong>, hệ thống gắn cố định schema của phiên
                    bản quy trình này vào hồ sơ để bạn nhập đủ các trường động, lưu nháp hoặc gửi
                    phê duyệt.
                  </p>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 dark:border-slate-700/70 flex flex-wrap items-center justify-end gap-2.5">
              <Button
                type="button"
                variant="ghost"
                onClick={() => navigate('/my-requests')}
              >
                Hủy
              </Button>
              <Button
                type="button"
                variant={hasInlineSchema ? 'secondary' : 'primary'}
                isLoading={createDraftMutation.isPending}
                onClick={handleAction(false)}
              >
                {hasInlineSchema ? 'Lưu nháp' : 'Tạo bản nháp'}
              </Button>
              {hasInlineSchema && !hasAttachments && (
                <Button
                  type="button"
                  variant="primary"
                  className="flex items-center gap-1.5"
                  isLoading={createDraftMutation.isPending}
                  onClick={handleAction(true)}
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  Gửi yêu cầu
                </Button>
              )}
            </div>
          </div>
        </section>

        {/* 03 / Định tuyến tự động */}
        <aside className="bg-white dark:bg-[#273041] rounded-2xl border border-slate-200/90 dark:border-slate-700/80 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-700/70 flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                03 / ĐỊNH TUYẾN TỰ ĐỘNG
              </span>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Sơ đồ lộ trình phê duyệt
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70">
              <ShieldAlert className="w-3 h-3" />
              Cấm tự duyệt
            </span>
          </div>

          <div className="p-4 space-y-2.5">
            {selectedWorkflow ? (
              routingPreview.steps.length > 0 ? (
                <div className="space-y-2" data-testid="routing-preview-steps">
                  {routingPreview.steps.map((item, idx) => (
                    <React.Fragment key={`${selectedWorkflow.id}-${item.step.stepKey}`}>
                      {item.conditions.length > 0 && (
                        <div className="flex flex-col items-center gap-1">
                          <svg
                            width="16"
                            height="20"
                            viewBox="0 0 16 20"
                            className="overflow-visible"
                            aria-hidden="true"
                          >
                            <line
                              x1="8"
                              y1="0"
                              x2="8"
                              y2="14"
                              stroke={item.active ? '#4f46e5' : '#cbd5e1'}
                              strokeWidth="2"
                              strokeLinecap="round"
                              className={item.active ? 'animate-flow-dash' : undefined}
                            />
                            <path
                              d="M4 12 L8 17 L12 12"
                              fill="none"
                              stroke={item.active ? '#4f46e5' : '#cbd5e1'}
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                          {item.conditions.map((cond, cIdx) => (
                            <span
                              key={cIdx}
                              className={cn(
                                'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border text-center transition-colors duration-200',
                                cond.matched
                                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/70'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                              )}
                            >
                              <GitBranch className="w-3 h-3 shrink-0" aria-hidden="true" />
                              Điều kiện: {cond.label}
                            </span>
                          ))}
                        </div>
                      )}

                      {idx > 0 && item.conditions.length === 0 && (
                        <div className="flex justify-center">
                          <svg
                            width="16"
                            height="20"
                            viewBox="0 0 16 20"
                            className="overflow-visible"
                            aria-hidden="true"
                          >
                            <line
                              x1="8"
                              y1="0"
                              x2="8"
                              y2="14"
                              stroke={item.active ? '#4f46e5' : '#cbd5e1'}
                              strokeWidth="2"
                              strokeLinecap="round"
                              className={item.active ? 'animate-flow-dash' : undefined}
                            />
                            <path
                              d="M4 12 L8 17 L12 12"
                              fill="none"
                              stroke={item.active ? '#4f46e5' : '#cbd5e1'}
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </div>
                      )}

                      <div
                        style={{ animationDelay: `${idx * 65}ms` }}
                        className={cn(
                          'p-3 rounded-xl border transition-all duration-200 space-y-1.5 animate-flow-step-in',
                          item.active
                            ? 'border-blue-600 dark:border-blue-500 bg-blue-50/40 dark:bg-blue-950/35 ring-2 ring-blue-100 dark:ring-blue-500/20 shadow-sm'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 opacity-70'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={cn(
                                'w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 transition-transform duration-200',
                                item.active
                                  ? 'bg-blue-600 text-white animate-flow-pulse'
                                  : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                              )}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                {item.step.stepName}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {item.assigneeLabel}
                              </div>
                            </div>
                          </div>
                          {item.step.slaHours && (
                            <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-md border border-blue-100 dark:border-blue-800/70 shrink-0">
                              SLA {item.step.slaHours}h
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between">
                          <span
                            className={cn(
                              'text-[10px] font-semibold px-2 py-0.5 rounded-full',
                              item.active
                                ? 'bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200'
                                : 'bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                            )}
                          >
                            {item.statusLabel}
                          </span>
                        </div>
                      </div>
                    </React.Fragment>
                  ))}

                  <div className="flex justify-center">
                    <ArrowDown className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600" aria-hidden="true" />
                  </div>

                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <Flag className="w-3.5 h-3.5" />
                      </span>
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Đã duyệt & Kết thúc
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-300 bg-white dark:bg-slate-700 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-600">
                      Hoàn tất
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
                  <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-slate-800/70 border border-blue-100 dark:border-slate-700 space-y-1">
                    <div className="font-semibold text-blue-900 dark:text-blue-300">{selectedWorkflow.name}</div>
                    {selectedWorkflow.description && (
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        {selectedWorkflow.description}
                      </p>
                    )}
                  </div>
                </div>
              )
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Chọn một quy trình nghiệp vụ ở mục <strong>01</strong> để xem biểu mẫu động và lộ
                trình phê duyệt tự động.
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* Modal xác nhận chuyển phiên bản quy trình cho bản nháp (WF03 draft-version) */}
      <Modal
        isOpen={Boolean(pendingMigration)}
        onClose={() => setPendingMigration(null)}
        title="Phiên bản quy trình đã ngừng nhận hồ sơ mới"
        description="Xác nhận chuyển bản nháp sang phiên bản đang phát hành mới nhất mà không làm mất dữ liệu hợp lệ đã nhập."
      >
        {pendingMigration && (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1">
              <div>
                Phiên bản cũ: <strong>v{pendingMigration.currentWorkflow.activeVersionNo ?? 1}</strong>{' '}
                → Phiên bản mới: <strong>v{pendingMigration.targetWorkflow.activeVersionNo ?? 1}</strong>
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                {Object.keys(pendingMigration.analysis.compatibleValues).length} trường tương thích sẽ được giữ nguyên.
              </div>
            </div>

            {pendingMigration.analysis.incompatibleFields.length > 0 && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 p-3 space-y-1.5">
                <div className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                  Các trường không còn khớp với phiên bản mới (cần kiểm tra):
                </div>
                <ul className="text-xs text-amber-800 dark:text-amber-300 list-disc pl-4 space-y-1">
                  {pendingMigration.analysis.incompatibleFields.map((item) => (
                    <li key={item.key}>
                      <strong>{item.label}</strong> (giá trị cũ: <code>{String(item.oldValue)}</code>):{' '}
                      {item.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {pendingMigration.analysis.addedRequiredFields.length > 0 && (
              <div className="rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 p-3 space-y-1">
                <div className="text-xs font-semibold text-blue-900 dark:text-blue-200">
                  Trường bắt buộc mới cần bổ sung sau khi chuyển:
                </div>
                <div className="text-xs text-blue-800 dark:text-blue-300">
                  {pendingMigration.analysis.addedRequiredFields.map((f) => f.label).join(', ')}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-700/70">
              <Button variant="outline" onClick={() => setPendingMigration(null)}>
                Đóng
              </Button>
              <Button onClick={handleConfirmVersionMigration}>
                Xác nhận cập nhật phiên bản
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
