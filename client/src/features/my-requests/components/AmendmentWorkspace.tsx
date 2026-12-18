import React, { useMemo, useState } from 'react';
import { Card } from '@/shared/ui/Card';
import { Badge } from '@/shared/ui/Badge';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { ControlledRequestForm } from './ControlledRequestForm';
import {
  analyzeAmendmentImpact,
  computeFormDiff,
  formatFieldValueForDiff,
} from '../utils/revisionDiff';
import { RequestDetail, RequestRevisionDetail, RequestWorkingCopy } from '@/shared/types/request';
import { OPEN_POLICY_DECISIONS } from '@/shared/constants/sprint3Context';
import { AlertTriangle, ArrowRight, FileDiff, Info, Save, Send } from 'lucide-react';

interface AmendmentWorkspaceProps {
  request: RequestDetail;
  workingCopy?: RequestWorkingCopy | null;
  baseRevision?: RequestRevisionDetail | null;
  formData: Record<string, any>;
  onFormChange: (key: string, value: any) => void;
  amendmentReason: string;
  onReasonChange: (reason: string) => void;
  formErrors?: Record<string, string>;
  canEdit: boolean;
  canResubmit: boolean;
  hasConflict: boolean;
  isSavingEdit: boolean;
  isResubmitting: boolean;
  onSaveEdit: () => void;
  onResubmit: () => void;
}

export const AmendmentWorkspace: React.FC<AmendmentWorkspaceProps> = ({
  request,
  workingCopy,
  baseRevision,
  formData,
  onFormChange,
  amendmentReason,
  onReasonChange,
  formErrors = {},
  canEdit,
  canResubmit,
  hasConflict,
  isSavingEdit,
  isResubmitting,
  onSaveEdit,
  onResubmit,
}) => {
  const [showOnlyChanged, setShowOnlyChanged] = useState(false);

  const baseFormData = useMemo(
    () => baseRevision?.formData ?? request.formData ?? {},
    [baseRevision, request.formData]
  );

  const diffs = useMemo(
    () => computeFormDiff(request.formSchema, baseFormData, formData),
    [request.formSchema, baseFormData, formData]
  );

  const impact = useMemo(
    () => analyzeAmendmentImpact(diffs, workingCopy?.returnedStepName ?? request.currentStepName),
    [diffs, workingCopy?.returnedStepName, request.currentStepName]
  );

  const baseRevisionLabel = workingCopy?.baseRevisionNo
    ? `Revision #${workingCopy.baseRevisionNo}`
    : request.currentRevisionNo
    ? `Revision #${request.currentRevisionNo}`
    : 'Revision gốc';

  const returnReason = workingCopy?.returnReason ?? request.returnReason;
  const visibleDiffs = showOnlyChanged ? impact.changedItems : impact.diffs;

  return (
    <div className="space-y-6">
      {/* Return Reason Banner */}
      <Alert variant="warning" title="Hồ sơ đang ở trạng thái Cần bổ sung (RETURNED)">
        <div className="space-y-1.5 text-xs">
          <div>
            Bạn đang chỉnh sửa trên <strong>Working copy</strong> tách biệt với <strong>{baseRevisionLabel}</strong> (revision cũ luôn giữ nguyên trạng thái chỉ đọc).
          </div>
          {returnReason ? (
            <div className="bg-white/70 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-700/60 rounded-lg px-3 py-2 text-amber-950 dark:text-amber-100">
              <span className="font-semibold">Lý do người duyệt yêu cầu bổ sung: </span>
              <span>{returnReason}</span>
            </div>
          ) : (
            <div className="text-amber-800 dark:text-amber-300 italic">
              Xem chi tiết lý do yêu cầu bổ sung trong Timeline bên dưới.
            </div>
          )}
        </div>
      </Alert>

      {/* Material Change Warning (AC 1.1) */}
      {impact.hasMaterialChanges ? (
        <Alert
          variant="warning"
          title="Cảnh báo duyệt lại (Material change detected)"
          data-testid="material-restart-warning"
        >
          <div className="space-y-1.5 text-xs">
            <p className="font-semibold text-amber-950 dark:text-amber-100">{impact.headline}</p>
            <p>{impact.reasonSummary}</p>
            <p>{impact.workflowImpact}</p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {impact.materialChanges.map((item) => (
                <Badge key={item.key} color="amber" size="sm">
                  Trọng yếu: {item.label}
                </Badge>
              ))}
            </div>
          </div>
        </Alert>
      ) : (
        <Alert
          variant="info"
          title={impact.headline}
          data-testid="amendment-policy-explanation"
        >
          <div className="space-y-1.5 text-xs">
            <p>{impact.reasonSummary}</p>
            <p>{impact.workflowImpact}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-blue-900 dark:text-blue-200 font-medium">
              <Badge color="blue" size="sm">
                {OPEN_POLICY_DECISIONS.DEC01.tag} DEC01
              </Badge>
              <span>{impact.policyNote}</span>
            </div>
          </div>
        </Alert>
      )}

      {/* Working Copy Form Editor */}
      <Card
        title="Biểu mẫu bổ sung (Working copy)"
        subtitle={`Chỉnh sửa dựa trên ${baseRevisionLabel} · editVersion=${workingCopy?.editVersion ?? request.editVersion ?? 0}`}
        action={
          <Badge color="amber" size="sm">
            Working copy · Chưa gửi
          </Badge>
        }
      >
        {/* Field classification legend */}
        {request.formSchema?.fields?.length > 0 && (
          <div className="mb-4 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-blue-500 dark:text-blue-400 shrink-0" />
              <span>
                Trường gắn nhãn <strong className="text-amber-700 dark:text-amber-300">Material</strong> khi thay đổi sẽ kích hoạt cảnh báo duyệt lại từ đầu (<code>restart</code>).
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {request.formSchema.fields.map((f) => {
                const isMaterial = f.affectsApproval !== false;
                return (
                  <Badge key={f.key} color={isMaterial ? 'amber' : 'blue'} size="sm">
                    {f.label}: {isMaterial ? 'Material' : 'Non-material [TBD-OPEN]'}
                  </Badge>
                );
              })}
            </div>
          </div>
        )}

        <ControlledRequestForm
          schema={request.formSchema}
          values={formData}
          onChange={onFormChange}
          readOnly={!canEdit}
          errors={formErrors}
        />

        {/* Amendment Reason Input */}
        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-700/70">
          <label
            htmlFor="amendment-reason"
            className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1"
          >
            Lý do bổ sung / giải trình thay đổi <span className="text-xs font-normal text-slate-400 dark:text-slate-500">(Khuyến nghị nhập rõ khi gửi lại)</span>
          </label>
          <textarea
            id="amendment-reason"
            rows={3}
            disabled={!canEdit && !canResubmit}
            value={amendmentReason}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder="VD: Cập nhật lại tổng tiền theo báo giá mới hoặc bổ sung link chứng từ hợp lệ..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/80 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
          />
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Lý do này được ghi nhận vào sự kiện timeline (<code>request_events.reason</code>) và được giữ nguyên nếu xảy ra xung đột 409.
          </p>
        </div>

        {/* Actions */}
        {(canEdit || canResubmit) && (
          <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-700/70 flex flex-wrap items-center justify-end gap-3">
            {canEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onSaveEdit}
                isLoading={isSavingEdit}
                disabled={hasConflict}
              >
                <Save className="w-4 h-4 mr-1.5" />
                Lưu bản sửa tạm
              </Button>
            )}
            {canResubmit && (
              <Button
                type="button"
                size="sm"
                onClick={onResubmit}
                isLoading={isResubmitting}
                disabled={hasConflict}
              >
                <Send className="w-4 h-4 mr-1.5" />
                Gửi lại hồ sơ (Tạo Revision mới)
              </Button>
            )}
          </div>
        )}
      </Card>

      {/* Diff vs Base Revision */}
      <Card
        title={`Đối chiếu thay đổi so với ${baseRevisionLabel}`}
        subtitle={`${impact.changedItems.length} / ${impact.diffs.length} trường đã thay đổi`}
        action={
          <button
            type="button"
            onClick={() => setShowOnlyChanged((prev) => !prev)}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 inline-flex items-center gap-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded px-1 py-0.5"
          >
            <FileDiff className="w-3.5 h-3.5" />
            {showOnlyChanged ? 'Hiện tất cả trường' : 'Chỉ hiện trường thay đổi'}
          </button>
        }
      >
        {visibleDiffs.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 italic">
            Chưa có trường nào thay đổi so với {baseRevisionLabel}.
          </p>
        ) : (
          <>
            {/* Mobile Diff Cards (< md / 360px) */}
            <div className="md:hidden space-y-2.5" data-testid="amendment-diff-mobile">
              {visibleDiffs.map((item) => (
                <div
                  key={item.key}
                  className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                    item.changed
                      ? item.affectsApproval
                        ? 'bg-amber-50/70 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/60'
                        : 'bg-blue-50/60 dark:bg-blue-950/35 border-blue-200 dark:border-blue-800/60'
                      : 'bg-slate-50/50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{item.label}</div>
                      <div className="text-[11px] font-mono text-slate-400">{item.key}</div>
                    </div>
                    {item.affectsApproval ? (
                      <Badge color="amber" size="sm">
                        Material
                      </Badge>
                    ) : (
                      <Badge color="blue" size="sm">
                        Non-material
                      </Badge>
                    )}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300 break-words">
                    <span className="font-medium">Gốc ({baseRevisionLabel}): </span>
                    {formatFieldValueForDiff(item.fieldSchema, item.baseValue)}
                  </div>
                  <div className="text-slate-900 dark:text-slate-100 font-medium break-words">
                    <span className="text-slate-600 dark:text-slate-400 font-normal">Working copy: </span>
                    {formatFieldValueForDiff(item.fieldSchema, item.workingValue)}
                  </div>
                  <div className="pt-0.5 font-semibold">
                    {item.changed ? (
                      item.affectsApproval ? (
                        <span className="text-amber-700 dark:text-amber-300 inline-flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          Đổi (Dự kiến duyệt lại)
                        </span>
                      ) : (
                        <span className="text-blue-700 dark:text-blue-300">Đổi (Nhẹ · [TBD-OPEN])</span>
                      )
                    ) : (
                      <span className="text-slate-400 font-normal">Không đổi</span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Diff Table (>= md / 1366px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-700 text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold text-slate-600 dark:text-slate-300">Trường dữ liệu</th>
                    <th className="px-3 py-2 text-left font-semibold text-slate-600 dark:text-slate-300">Phân loại policy</th>
                    <th className="px-3 py-2 text-left font-semibold text-slate-600 dark:text-slate-300">Giá trị gốc ({baseRevisionLabel})</th>
                    <th className="px-3 py-2 text-left font-semibold text-slate-600 dark:text-slate-300">Working copy mới</th>
                    <th className="px-3 py-2 text-left font-semibold text-slate-600 dark:text-slate-300">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70 bg-white dark:bg-slate-900/40">
                  {visibleDiffs.map((item) => (
                    <tr
                      key={item.key}
                      className={
                        item.changed
                          ? item.affectsApproval
                            ? 'bg-amber-50/60 dark:bg-amber-950/30'
                            : 'bg-blue-50/50 dark:bg-blue-950/30'
                          : ''
                      }
                    >
                      <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                        <div>{item.label}</div>
                        <div className="text-[11px] font-mono text-slate-400">{item.key}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        {item.affectsApproval ? (
                          <Badge color="amber" size="sm">
                            Material (Restart)
                          </Badge>
                        ) : (
                          <Badge color="blue" size="sm">
                            Non-material [TBD-OPEN]
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 break-all">
                        {formatFieldValueForDiff(item.fieldSchema, item.baseValue)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-900 dark:text-slate-100 font-medium break-all">
                        <span className="inline-flex items-center gap-1">
                          {item.changed && <ArrowRight className="w-3 h-3 text-blue-500 dark:text-blue-400 shrink-0" />}
                          {formatFieldValueForDiff(item.fieldSchema, item.workingValue)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {item.changed ? (
                          item.affectsApproval ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Đổi (Duyệt lại)
                            </span>
                          ) : (
                            <span className="font-semibold text-blue-700 dark:text-blue-300">Đổi (Nhẹ)</span>
                          )
                        ) : (
                          <span className="text-slate-400">Không đổi</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Restart / Continue Policy Decision Card */}
        <div className="mt-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Giải thích quyết định Restart / Continue (Server là nguồn quyết định chính thức)
            </span>
            <Badge color={impact.expectedDecision === 'RESTART' ? 'amber' : 'blue'} size="sm">
              {impact.expectedDecision === 'RESTART' ? 'Dự kiến: RESTART' : 'Dự kiến: CONTINUE [TBD-OPEN]'}
            </Badge>
          </div>
          <p className="text-slate-700 dark:text-slate-300">{impact.workflowImpact}</p>
          <p className="text-slate-500 dark:text-slate-400">{impact.policyNote}</p>
        </div>
      </Card>
    </div>
  );
};
