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
  Sparkles,
} from 'lucide-react';
import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { WorkflowSummary } from '@/shared/types/workflow';
import { cn } from '@/shared/utils/cn';
import { requestApi } from '../api/requestApi';
import { DynamicFormHandle, DynamicFormRenderer } from '../components/DynamicFormRenderer';
import { extractFieldErrorsFromApiError } from '../utils/dynamicFormSchema';
import { buildRoutingPreview } from '../utils/routingPreview';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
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
}

export const CreateRequestPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const dynamicFormRef = useRef<DynamicFormHandle>(null);
  const createdDraftRef = useRef<CreatedDraftRefState | null>(null);

  const [serverError, setServerError] = useState<string | null>(null);
  const [liveFormValues, setLiveFormValues] = useState<Record<string, unknown>>({});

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
      let currentDraft = createdDraftRef.current;
      if (!currentDraft || currentDraft.workflowVersionId !== values.workflowVersionId) {
        const created = await requestApi.createDraft({
          workflowVersionId: values.workflowVersionId,
          title: values.title,
        });
        currentDraft = {
          id: created.id,
          workflowVersionId: values.workflowVersionId,
          requestVersion: created.requestVersion,
          editVersion: created.editVersion ?? 0,
        };
        createdDraftRef.current = currentDraft;
      }

      let latestId = currentDraft.id;
      let reqVersion = currentDraft.requestVersion;
      let edVersion = currentDraft.editVersion;

      if (formData && Object.keys(formData).length > 0) {
        const updated = await requestApi.updateDraft(latestId, {
          title: values.title,
          formData,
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
        };
      }

      if (submitImmediately) {
        const submitted = await requestApi.submitRequest(
          latestId,
          {
            requestVersion: reqVersion,
            editVersion: edVersion,
          },
          crypto.randomUUID()
        );
        return submitted;
      }

      return requestApi.getRequestDetail(latestId);
    },
    onSuccess: (res) => {
      createdDraftRef.current = null;
      queryClient.invalidateQueries({ queryKey: ['my-requests'] });
      navigate(`/my-requests/${res.id}`);
    },
    onError: (err: any) => {
      if (selectedWorkflow?.formSchema) {
        const { fieldErrors, generalErrors } = extractFieldErrorsFromApiError(
          err,
          selectedWorkflow.formSchema
        );
        if (Object.keys(fieldErrors).length > 0) {
          dynamicFormRef.current?.setFieldErrors(fieldErrors);
        }
        const msg = err?.message || 'Không thể khởi tạo hồ sơ';
        setServerError(generalErrors.length > 0 ? `${msg} (${generalErrors.join('; ')})` : msg);
      } else {
        setServerError(err?.message || 'Không thể tạo hồ sơ nháp');
      }
    },
  });

  const handleAction = (submitImmediately: boolean) =>
    handleSubmit(async (values) => {
      setServerError(null);
      if (hasInlineSchema) {
        const mode = submitImmediately ? 'submit' : 'draft';
        const validFormData = await dynamicFormRef.current?.validateAndGetData(mode);
        if (!validFormData) return;
        createDraftMutation.mutate({ values, formData: validFormData, submitImmediately });
        return;
      }
      createDraftMutation.mutate({ values, submitImmediately: false });
    });

  const handleSelectWorkflow = (versionId: string) => {
    if (versionId === selectedWorkflowVersionId) return;
    setValue('workflowVersionId', versionId, { shouldValidate: true });
    setLiveFormValues({});
    setServerError(null);
    createdDraftRef.current = null;
  };

  if (isLoading) {
    return <LoadingSpinner label="Đang tải danh sách quy trình khả dụng..." />;
  }

  return (
    <div className="max-w-6xl mx-auto space-y-3.5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">
          Tạo Hồ Sơ Yêu Cầu Mới
        </h1>
      </div>

      {serverError && <Alert variant="error">{serverError}</Alert>}

      {/* 01 / Chọn quy trình nghiệp vụ */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            01 / CHỌN QUY TRÌNH NGHIỆP VỤ
          </span>
          <span className="text-[11px] font-medium text-slate-500">
            {availableWorkflows.length} quy trình khả dụng
          </span>
        </div>

        {availableWorkflows.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 text-sm text-slate-500">
            Hiện chưa có quy trình nào ở trạng thái đã xuất bản (PUBLISHED).
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {availableWorkflows.map((w) => {
              const isSelected = w.activeVersionId === selectedWorkflowVersionId;
              const totalSla = (w.steps ?? []).reduce((sum, s) => sum + (s.slaHours ?? 0), 0);

              return (
                <button
                  key={w.activeVersionId}
                  type="button"
                  onClick={() => handleSelectWorkflow(w.activeVersionId!)}
                  className={cn(
                    'text-left p-3 rounded-xl border transition-all bg-white flex flex-col justify-between gap-2',
                    isSelected
                      ? 'border-blue-600 ring-2 ring-blue-100 shadow-sm'
                      : 'border-slate-200 hover:border-blue-300 hover:shadow-sm'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={cn(
                          'w-7 h-7 rounded-lg flex items-center justify-center shrink-0',
                          isSelected
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-600'
                        )}
                      >
                        <Layers className="w-3.5 h-3.5" />
                      </div>
                      <span className="font-semibold text-sm text-slate-900 truncate">
                        {w.name}
                      </span>
                    </div>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-600 text-white shrink-0">
                        <CheckCircle2 className="w-3 h-3" />
                        Đang chọn
                      </span>
                    )}
                  </div>

                  {w.description && (
                    <p className="text-[11px] text-slate-500 line-clamp-2 leading-snug">
                      {w.description}
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-[11px]">
                    <span className="font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                      v{w.activeVersionNo || 1}
                    </span>
                    {totalSla > 0 && (
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Clock className="w-3 h-3" />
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
          <p className="text-xs font-medium text-rose-600">{errors.workflowVersionId.message}</p>
        )}
      </section>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* 02 / Thông tin biểu mẫu động */}
        <section className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                02 / BIỂU MẪU ĐỘNG
              </span>
              <h2 className="text-base font-bold text-slate-900">
                {selectedWorkflow
                  ? `Chi tiết đề xuất: ${selectedWorkflow.name}`
                  : 'Thông tin khởi tạo hồ sơ'}
              </h2>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700">
              <Sparkles className="w-3.5 h-3.5" />
              FR05 · Biểu mẫu động
            </span>
          </div>

          <div className="p-4 space-y-3">
            <div>
              <label
                htmlFor="create-request-title"
                className="block text-[13px] font-semibold text-slate-800 mb-1"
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
                      'w-full px-3 py-1.5 border rounded-xl text-sm text-slate-900 bg-slate-50/70 transition-all',
                      'placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2',
                      errors.title
                        ? 'border-rose-300 focus:ring-rose-500/20 focus:border-rose-500'
                        : 'border-slate-200 focus:ring-blue-500/20 focus:border-blue-600'
                    )}
                  />
                )}
              />
              {errors.title?.message && (
                <p className="mt-1 text-xs font-medium text-rose-600">{errors.title.message}</p>
              )}
            </div>

            {hasInlineSchema && selectedWorkflow?.formSchema ? (
              <div className="pt-2.5 border-t border-slate-100">
                <DynamicFormRenderer
                  ref={dynamicFormRef}
                  schema={selectedWorkflow.formSchema}
                  values={liveFormValues}
                  compact
                  resetKey={selectedWorkflow.activeVersionId || 'none'}
                  onValuesChange={setLiveFormValues}
                />
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 flex items-start gap-3">
                <FileText className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-600 leading-relaxed space-y-1">
                  <p className="font-semibold text-slate-800">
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

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2.5">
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
                className={
                  hasInlineSchema
                    ? 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                    : 'bg-blue-700 hover:bg-blue-800 text-white'
                }
                isLoading={createDraftMutation.isPending}
                onClick={handleAction(false)}
              >
                {hasInlineSchema ? 'Lưu nháp' : 'Tạo bản nháp'}
              </Button>
              {hasInlineSchema && (
                <Button
                  type="button"
                  className="bg-blue-700 hover:bg-blue-800 text-white flex items-center gap-1.5"
                  isLoading={createDraftMutation.isPending}
                  onClick={handleAction(true)}
                >
                  <Play className="w-3.5 h-3.5" />
                  Gửi yêu cầu
                </Button>
              )}
            </div>
          </div>
        </section>

        {/* 03 / Định tuyến tự động */}
        <aside className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                03 / ĐỊNH TUYẾN TỰ ĐỘNG
              </span>
              <h3 className="text-sm font-bold text-slate-900">
                Sơ đồ lộ trình phê duyệt
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
              <ShieldAlert className="w-3 h-3" />
              BR01: Cấm tự duyệt
            </span>
          </div>

          <div className="p-3.5 space-y-2.5">
            {selectedWorkflow ? (
              routingPreview.steps.length > 0 ? (
                <div className="space-y-2" data-testid="routing-preview-steps">
                  {routingPreview.steps.map((item, idx) => (
                    <React.Fragment key={item.step.stepKey}>
                      {item.conditions.length > 0 && (
                        <div className="flex flex-col items-center gap-1">
                          <ArrowDown className="w-3.5 h-3.5 text-slate-300" />
                          {item.conditions.map((cond, cIdx) => (
                            <span
                              key={cIdx}
                              className={cn(
                                'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border text-center',
                                cond.matched
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : 'bg-slate-50 text-slate-500 border-slate-200'
                              )}
                            >
                              <GitBranch className="w-3 h-3 shrink-0" />
                              Điều kiện: {cond.label}
                            </span>
                          ))}
                        </div>
                      )}

                      {idx > 0 && item.conditions.length === 0 && (
                        <div className="flex justify-center">
                          <ArrowDown className="w-3.5 h-3.5 text-slate-300" />
                        </div>
                      )}

                      <div
                        className={cn(
                          'p-3 rounded-xl border transition-all space-y-1.5',
                          item.active
                            ? 'border-blue-600 bg-blue-50/40 ring-2 ring-blue-100'
                            : 'border-slate-200 bg-slate-50/60 opacity-65'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={cn(
                                'w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0',
                                item.active
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-slate-200 text-slate-600'
                              )}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 truncate">
                                {item.step.stepName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {item.assigneeLabel}
                              </div>
                            </div>
                          </div>
                          {item.step.slaHours && (
                            <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100 shrink-0">
                              SLA {item.step.slaHours}h
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between">
                          <span
                            className={cn(
                              'text-[10px] font-semibold px-2 py-0.5 rounded-full',
                              item.active
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-slate-200/70 text-slate-600'
                            )}
                          >
                            {item.statusLabel}
                          </span>
                        </div>
                      </div>
                    </React.Fragment>
                  ))}

                  <div className="flex justify-center">
                    <ArrowDown className="w-3.5 h-3.5 text-slate-300" />
                  </div>

                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                        <Flag className="w-3.5 h-3.5" />
                      </span>
                      <span className="text-xs font-semibold text-slate-700">
                        Đã duyệt & Kết thúc
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
                      Hoàn tất
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 text-xs text-slate-600">
                  <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-100 space-y-1">
                    <div className="font-semibold text-blue-900">{selectedWorkflow.name}</div>
                    {selectedWorkflow.description && (
                      <p className="text-slate-600 leading-relaxed">
                        {selectedWorkflow.description}
                      </p>
                    )}
                  </div>
                </div>
              )
            ) : (
              <p className="text-xs text-slate-500 leading-relaxed">
                Chọn một quy trình nghiệp vụ ở mục <strong>01</strong> để xem biểu mẫu động và lộ
                trình phê duyệt tự động.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
