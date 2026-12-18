import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { requestApi } from '../api/requestApi';
import { ControlledRequestForm } from './ControlledRequestForm';
import { Card } from '@/shared/ui/Card';
import { Badge } from '@/shared/ui/Badge';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { Alert } from '@/shared/ui/Alert';
import { queryKeys } from '@/shared/api/queryKeys';
import { formatDateTime } from '@/shared/utils/formatters';
import { FormSchema } from '@/shared/types/workflow';
import { RequestRevisionDetail, RequestRevisionSummary } from '@/shared/types/request';
import { CheckCircle2, Eye, History, Lock, RotateCcw } from 'lucide-react';

interface RevisionHistoryPanelProps {
  requestId: string;
  principalId?: string | null;
  currentRevisionId?: string | null;
  currentFormData?: Record<string, any> | null;
  formSchema: FormSchema;
  revisions: RequestRevisionSummary[];
}

export const RevisionHistoryPanel: React.FC<RevisionHistoryPanelProps> = ({
  requestId,
  principalId,
  currentRevisionId,
  currentFormData,
  formSchema,
  revisions,
}) => {
  const [selectedRevisionId, setSelectedRevisionId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedRevisionId && revisions.length > 0) {
      setSelectedRevisionId(currentRevisionId || revisions[0].id);
    }
  }, [revisions, currentRevisionId, selectedRevisionId]);

  const selectedSummary = revisions.find((r) => r.id === selectedRevisionId) ?? revisions[0];

  const {
    data: revisionDetail,
    isLoading: isDetailLoading,
    isError: isDetailError,
    error: detailError,
  } = useQuery({
    queryKey: queryKeys.requests.revisionDetail(principalId, requestId, selectedSummary?.id),
    queryFn: () => requestApi.getRevisionDetail(requestId, selectedSummary!.id),
    enabled: !!requestId && !!selectedSummary?.id,
    retry: false,
  });

  if (!revisions || revisions.length === 0) {
    return null;
  }

  // Strictly readonly snapshot fallback only when revision detail endpoint is unavailable (never editable)
  const resolvedFormData: Record<string, any> | null =
    revisionDetail?.formData ??
    selectedSummary?.formData ??
    (selectedSummary?.id === currentRevisionId ? currentFormData ?? null : null);

  const resolvedSchema = (revisionDetail as RequestRevisionDetail | undefined)?.formSchema ?? formSchema;
  const effectiveApprovals = revisionDetail?.effectiveApprovals ?? [];
  const isHistorical = selectedSummary && selectedSummary.id !== currentRevisionId;

  return (
    <Card
      title="Lịch sử Revision (Bất biến · Chỉ đọc)"
      subtitle="Mỗi lần gửi tạo một snapshot bất biến; revision cũ luôn bị khóa ở chế độ readonly"
      action={
        <Badge color="slate" size="sm">
          <Lock className="w-3 h-3 mr-1" />
          Readonly
        </Badge>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Revision list selector */}
        <div className="space-y-2.5">
          {revisions.map((rev) => {
            const isSelected = rev.id === selectedSummary?.id;
            const isCurrent = rev.id === currentRevisionId;
            return (
              <button
                key={rev.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedRevisionId(rev.id)}
                className={`w-full text-left p-3 rounded-xl border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  isSelected
                    ? 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-300 dark:border-blue-600 ring-1 ring-blue-200 dark:ring-blue-500/25'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-100/70 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Revision #{rev.revisionNo}
                  </span>
                  <div className="flex items-center gap-1">
                    {isCurrent ? (
                      <Badge color="blue" size="sm">
                        Hiện hành
                      </Badge>
                    ) : (
                      <Badge color="slate" size="sm">
                        Readonly
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Gửi bởi: <span className="font-medium">{rev.submittedByName}</span>
                </div>
                <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 mt-0.5">{formatDateTime(rev.submittedAt)}</div>

                <div className="mt-2 flex flex-wrap gap-1">
                  {rev.revisionNo === 1 ? (
                    <Badge color="gray" size="sm">
                      Gửi lần đầu
                    </Badge>
                  ) : rev.restartRequired ? (
                    <Badge color="amber" size="sm">
                      <RotateCcw className="w-3 h-3 mr-1" />
                      Server: Restart
                    </Badge>
                  ) : (
                    <Badge color="emerald" size="sm">
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                      Server: Continue
                    </Badge>
                  )}
                </div>

                {rev.changedFields && rev.changedFields.length > 0 && (
                  <div className="mt-1.5 text-[11px] text-gray-500">
                    Đổi: <span className="font-mono">{rev.changedFields.join(', ')}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Strictly Readonly Revision Snapshot */}
        <div className="lg:col-span-2">
          {selectedSummary && (
            <div
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-4"
              data-testid="readonly-revision-viewer"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-700">
                <div>
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Snapshot Revision #{selectedSummary.revisionNo}
                    </h4>
                    <Badge color="slate" size="sm">
                      <Lock className="w-3 h-3 mr-1" />
                      {isHistorical ? 'Lịch sử · Không thể chỉnh sửa' : 'Đã gửi · Chỉ đọc'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {selectedSummary.resumeStepName
                      ? `Bước xử lý: ${selectedSummary.resumeStepName}`
                      : 'Dữ liệu snapshot đã khóa bất biến trong request_revisions'}
                  </p>
                </div>

                <Badge color={selectedSummary.restartRequired ? 'amber' : 'emerald'} size="sm">
                  {selectedSummary.revisionNo === 1
                    ? 'Khởi tạo luồng (Rev #1)'
                    : selectedSummary.restartRequired
                    ? 'Quyết định server: Restart từ bước đầu'
                    : 'Quyết định server: Continue tại bước trả'}
                </Badge>
              </div>

              {selectedSummary.reason && (
                <div className="text-xs bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 rounded-lg p-3 text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">Lý do gửi lại: </span>
                  {selectedSummary.reason}
                </div>
              )}

              {isDetailLoading ? (
                <LoadingSpinner label="Đang tải snapshot revision..." />
              ) : resolvedFormData ? (
                <div className="bg-white dark:bg-slate-900/50 rounded-lg border border-slate-200 dark:border-slate-700 p-4 pointer-events-auto">
                  {/* ALWAYS readOnly={true}: historical & submitted revisions must never be editable */}
                  <ControlledRequestForm
                    schema={resolvedSchema}
                    values={resolvedFormData}
                    attachments={{ requestId, revisionId: selectedSummary.id }}
                    readOnly={true}
                  />
                </div>
              ) : (
                <Alert variant={isDetailError ? 'warning' : 'info'}>
                  {(detailError as any)?.status === 404
                    ? 'Endpoint chi tiết revision (/revisions/{revisionId}) chưa khả dụng hoặc ngoài phạm vi đọc.'
                    : 'Không có dữ liệu snapshot cho revision này.'}
                </Alert>
              )}

              {/* Effective / Inherited Approvals for this revision */}
              {effectiveApprovals.length > 0 && (
                <div className="bg-white dark:bg-slate-900/50 rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Quyết định duyệt hiệu lực trên Revision #{selectedSummary.revisionNo}
                  </div>
                  <div className="space-y-1.5">
                    {effectiveApprovals.map((app) => (
                      <div
                        key={`${app.workflowStepId}-${app.sourceTaskId}`}
                        className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1.5 rounded"
                      >
                        <span>
                          Bước: <strong className="text-slate-900 dark:text-slate-100">{app.stepName || app.stepKey || app.workflowStepId}</strong> (Task #{app.sourceTaskId})
                        </span>
                        <Badge color={app.isInherited ? 'blue' : 'emerald'} size="sm">
                          {app.isInherited ? 'Kế thừa (Inherited)' : 'Duyệt trực tiếp'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
};
