import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from '@/shared/ui/Card';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Alert } from '@/shared/ui/Alert';
import { Modal } from '@/shared/ui/Modal';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatCard3D } from '@/shared/ui/StatCard3D';
import type { SquircleTone } from '@/shared/ui/SquircleIcon3D';
import { Table, TableHead, TableBody, TableRow, TableHeaderCell, TableCell } from '@/shared/ui/Table';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { ApiError } from '@/shared/api/client';
import { formatDateTime } from '@/shared/utils/formatters';
import { DashboardMetricKey } from '@/shared/types/dashboard';
import { dashboardApi } from '../api/dashboardApi';
import {
  FileText,
  Clock,
  CheckCircle,
  XCircle,
  AlertTriangle,
  ShieldAlert,
  Timer,
  RotateCcw,
  Ban,
  RefreshCw,
  ArrowUpRight,
  LayoutDashboard,
  BarChart3,
} from 'lucide-react';

interface MetricCardDef {
  key: DashboardMetricKey;
  title: string;
  value: number;
  sub: string;
  icon: React.ReactNode;
  tone: SquircleTone;
  chartColor: string;
}

export const DashboardPage: React.FC = () => {
  const [draftFromDate, setDraftFromDate] = useState('');
  const [draftToDate, setDraftToDate] = useState('');
  const [draftWorkflowId, setDraftWorkflowId] = useState('');

  const [appliedFilters, setAppliedFilters] = useState({
    fromDate: '',
    toDate: '',
    workflowId: '',
  });

  const [activeMetric, setActiveMetric] = useState<{
    key: DashboardMetricKey;
    title: string;
    expectedCount: number;
  } | null>(null);
  const [drillPage, setDrillPage] = useState(0);

  const { data: workflowsData } = useQuery({
    queryKey: ['dashboard-workflows'],
    queryFn: () => dashboardApi.getWorkflows(),
  });

  const {
    data: metrics,
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['dashboard-metrics', appliedFilters],
    queryFn: () =>
      dashboardApi.getMetrics({
        fromDate: appliedFilters.fromDate || undefined,
        toDate: appliedFilters.toDate || undefined,
        workflowId: appliedFilters.workflowId || undefined,
      }),
  });

  const {
    data: drillDown,
    isLoading: loadingDrillDown,
    error: drillDownError,
    refetch: refetchDrillDown,
  } = useQuery({
    queryKey: [
      'dashboard-drilldown',
      activeMetric?.key,
      appliedFilters,
      metrics?.referenceTime,
      drillPage,
    ],
    queryFn: () =>
      dashboardApi.getDrillDown(
        activeMetric!.key,
        {
          fromDate: appliedFilters.fromDate || undefined,
          toDate: appliedFilters.toDate || undefined,
          workflowId: appliedFilters.workflowId || undefined,
          asOf: metrics?.referenceTime,
        },
        drillPage,
        20
      ),
    enabled: Boolean(activeMetric),
  });

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedFilters({
      fromDate: draftFromDate,
      toDate: draftToDate,
      workflowId: draftWorkflowId,
    });
    setActiveMetric(null);
  };

  const handleResetFilters = () => {
    setDraftFromDate('');
    setDraftToDate('');
    setDraftWorkflowId('');
    setAppliedFilters({ fromDate: '', toDate: '', workflowId: '' });
    setActiveMetric(null);
  };

  const openDrillDown = (card: Pick<MetricCardDef, 'key' | 'title' | 'value'>) => {
    setDrillPage(0);
    setActiveMetric({
      key: card.key,
      title: card.title,
      expectedCount: card.value,
    });
  };

  const requestCards: MetricCardDef[] = metrics
    ? [
        {
          key: 'TOTAL_SUBMITTED',
          title: 'Hồ sơ đã gửi',
          value: metrics.totalSubmittedRequests,
          sub: 'Đếm 1 lần theo first_submitted_at (loại DRAFT)',
          icon: <FileText className="w-5 h-5" aria-hidden="true" />,
          tone: 'indigo',
          chartColor: '#6366f1',
        },
        {
          key: 'PENDING_REQUESTS',
          title: 'Đang chờ duyệt',
          value: metrics.pendingRequests,
          sub: 'Hồ sơ ở trạng thái PENDING',
          icon: <Clock className="w-5 h-5" aria-hidden="true" />,
          tone: 'blue',
          chartColor: '#3b82f6',
        },
        {
          key: 'APPROVED_REQUESTS',
          title: 'Đã phê duyệt',
          value: metrics.approvedRequests,
          sub: 'Hoàn tất luồng APPROVED',
          icon: <CheckCircle className="w-5 h-5" aria-hidden="true" />,
          tone: 'emerald',
          chartColor: '#10b981',
        },
        {
          key: 'REJECTED_REQUESTS',
          title: 'Bị từ chối',
          value: metrics.rejectedRequests,
          sub: 'Trạng thái REJECTED',
          icon: <XCircle className="w-5 h-5" aria-hidden="true" />,
          tone: 'rose',
          chartColor: '#f43f5e',
        },
        {
          key: 'RETURNED_REQUESTS',
          title: 'Yêu cầu bổ sung',
          value: metrics.returnedRequests,
          sub: 'Trạng thái RETURNED',
          icon: <RotateCcw className="w-5 h-5" aria-hidden="true" />,
          tone: 'amber',
          chartColor: '#f59e0b',
        },
        {
          key: 'CANCELLED_REQUESTS',
          title: 'Đã hủy',
          value: metrics.cancelledRequests,
          sub: 'Trạng thái CANCELLED',
          icon: <Ban className="w-5 h-5" aria-hidden="true" />,
          tone: 'slate',
          chartColor: '#64748b',
        },
      ]
    : [];

  const flagCards: MetricCardDef[] = metrics
    ? [
        {
          key: 'DUE_SOON_TASKS',
          title: 'Sắp đến hạn (0–4h)',
          value: metrics.dueSoonTasks,
          sub: 'Task PENDING còn 0–4 giờ trước hạn SLA',
          icon: <Timer className="w-5 h-5" aria-hidden="true" />,
          tone: 'amber',
          chartColor: '#f59e0b',
        },
        {
          key: 'OVERDUE_TASKS',
          title: 'Quá hạn SLA (Overdue)',
          value: metrics.overdueTasks,
          sub: 'Task PENDING có dueAt < hiện tại',
          icon: <AlertTriangle className="w-5 h-5" aria-hidden="true" />,
          tone: 'rose',
          chartColor: '#e11d48',
        },
        {
          key: 'NEEDS_ASSIGNMENT_TASKS',
          title: 'Cần phân công (NEEDS_ASSIGNMENT)',
          value: metrics.needsAssignmentTasks,
          sub: 'Task thiếu người duyệt hợp lệ',
          icon: <ShieldAlert className="w-5 h-5" aria-hidden="true" />,
          tone: 'amber',
          chartColor: '#ea580c',
        },
        {
          key: 'ROUTING_ERROR_INCIDENTS',
          title: 'Lỗi định tuyến (ROUTING_ERROR)',
          value: metrics.routingErrorIncidents,
          sub: 'Sự cố định tuyến đang OPEN',
          icon: <ShieldAlert className="w-5 h-5" aria-hidden="true" />,
          tone: 'rose',
          chartColor: '#be123c',
        },
      ]
    : [];

  const statusChartData = requestCards
    .filter((card) => card.key !== 'TOTAL_SUBMITTED')
    .map((card) => ({
      name: card.title,
      value: card.value,
      color: card.chartColor,
      key: card.key,
    }));

  const flagChartData = flagCards.map((card) => ({
    name: card.title.replace(/\s*\(.*?\)/g, ''),
    value: card.value,
    color: card.chartColor,
    key: card.key,
  }));

  const drillTotalPages = Math.ceil((drillDown?.total ?? 0) / (drillDown?.size || 20));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Quản trị"
        subtitle={
          <>
            Thống kê vận hành theo chuẩn múi giờ <strong>UTC+7 (Asia/Ho_Chi_Minh)</strong> và drill-down chi tiết.
          </>
        }
        icon={<LayoutDashboard className="w-6 h-6" aria-hidden="true" />}
        tone="violet"
        actions={
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`w-4 h-4 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
            Làm mới
          </Button>
        }
      />

      {/* Filters (UTC+7 Date Range & Workflow) */}
      <Card title="Bộ lọc thống kê (UTC+7)">
        <form onSubmit={handleApplyFilters} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <Input
            label="Từ ngày (UTC+7)"
            type="date"
            value={draftFromDate}
            onChange={(e) => setDraftFromDate(e.target.value)}
          />
          <Input
            label="Đến ngày (UTC+7)"
            type="date"
            value={draftToDate}
            onChange={(e) => setDraftToDate(e.target.value)}
          />
          <Select
            label="Quy trình (Workflow)"
            value={draftWorkflowId}
            onChange={(e) => setDraftWorkflowId(e.target.value)}
            options={[
              { label: 'Tất cả quy trình', value: '' },
              ...(workflowsData?.items || []).map((w) => ({
                label: `${w.name} (${w.code})`,
                value: w.id,
              })),
            ]}
          />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" size="md">
              Áp dụng
            </Button>
            <Button type="button" variant="outline" size="md" onClick={handleResetFilters}>
              Đặt lại
            </Button>
          </div>
        </form>
        {metrics?.appliedFilters?.fromUtc && (
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-3">
            Khoảng UTC quy đổi: [{formatDateTime(metrics.appliedFilters.fromUtc)} →{' '}
            {metrics.appliedFilters.toExclusiveUtc
              ? formatDateTime(metrics.appliedFilters.toExclusiveUtc)
              : '∞'}
            )
          </p>
        )}
      </Card>

      {/* Error State with Retry */}
      {error && (
        <Alert variant="error">
          <div className="flex items-center justify-between gap-3">
            <span>
              {error instanceof ApiError
                ? `Không thể tải Dashboard (${error.status}): ${error.message}`
                : 'Đã xảy ra lỗi khi tải dữ liệu Dashboard.'}
            </span>
            <Button size="sm" variant="outline" onClick={() => refetch()}>
              Thử lại
            </Button>
          </div>
        </Alert>
      )}

      {/* Loading State */}
      {isLoading ? (
        <LoadingSpinner label="Đang tải số liệu báo cáo..." />
      ) : metrics ? (
        <>
          {/* Empty check */}
          {metrics.totalSubmittedRequests === 0 && metrics.openIncidents === 0 && (
            <Alert variant="info">
              Không có hồ sơ đã gửi nào trong khoảng thời gian hoặc quy trình đã chọn.
            </Alert>
          )}

          {/* Request Status Metrics (3D StatCards) */}
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
              Chỉ số Hồ sơ (Bấm vào thẻ để Drill-down)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {requestCards.map((card) => (
                <StatCard3D
                  key={card.key}
                  title={card.title}
                  value={card.value}
                  subtitle={card.sub}
                  icon={card.icon}
                  tone={card.tone}
                  active={activeMetric?.key === card.key}
                  onClick={() => openDrillDown(card)}
                  actionHint={
                    <>
                      <span>Xem danh sách chi tiết</span>
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </>
                  }
                />
              ))}
            </div>
          </div>

          {/* Independent SLA & Incident Flags */}
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
              Cảnh báo SLA &amp; Cờ Vận hành Độc lập (Bấm để Drill-down)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {flagCards.map((card) => (
                <StatCard3D
                  key={card.key}
                  title={card.title}
                  value={card.value}
                  subtitle={card.sub}
                  icon={card.icon}
                  tone={card.tone}
                  active={activeMetric?.key === card.key}
                  onClick={() => openDrillDown(card)}
                  actionHint={
                    <>
                      <span>Drill-down chi tiết</span>
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </>
                  }
                />
              ))}
            </div>
          </div>

          {/* Interactive Recharts Analytics */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card
              title="Biểu đồ phân bố trạng thái hồ sơ"
              subtitle="Tổng hợp trực tiếp từ dữ liệu API hiện hành"
              icon={<BarChart3 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />}
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={statusChartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(99,102,241,0.08)' }}
                      contentStyle={{
                        borderRadius: 12,
                        border: '1px solid rgba(148,163,184,0.35)',
                        backgroundColor: 'rgba(15,23,42,0.92)',
                        color: '#f8fafc',
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="value" name="Số lượng" radius={[10, 10, 0, 0]} maxBarSize={44}>
                      {statusChartData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card
              title="Biểu đồ cảnh báo SLA & Sự cố điều phối"
              subtitle="Theo dõi điểm nghẽn xử lý theo thời gian thực"
              icon={<ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400" aria-hidden="true" />}
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={flagChartData}
                    layout="vertical"
                    margin={{ top: 8, right: 18, left: 10, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={120}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(244,63,94,0.08)' }}
                      contentStyle={{
                        borderRadius: 12,
                        border: '1px solid rgba(148,163,184,0.35)',
                        backgroundColor: 'rgba(15,23,42,0.92)',
                        color: '#f8fafc',
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="value" name="Số lượng" radius={[0, 10, 10, 0]} maxBarSize={28}>
                      {flagChartData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card title="Ghi chú đối soát chỉ tiêu SRS 2.0">
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
              <p>• Dữ liệu metric loại trừ toàn bộ các bản nháp chưa từng gửi (DRAFT).</p>
              <p>• Hồ sơ bị yêu cầu bổ sung và nộp lại (resubmit) chỉ được đếm 01 lần theo mốc <code>first_submitted_at</code>.</p>
              <p>• Sắp hạn là task PENDING còn 0–4 giờ trước <code>due_at</code>; Quá hạn khi <code>due_at &lt; hiện tại</code>.</p>
              <p>• Danh sách Drill-down sử dụng đúng bộ lọc và mốc tham chiếu <code>{formatDateTime(metrics.referenceTime)}</code>.</p>
            </div>
          </Card>
        </>
      ) : null}

      {/* Drill-down Modal */}
      <Modal
        isOpen={Boolean(activeMetric)}
        onClose={() => setActiveMetric(null)}
        title={`Drill-down: ${activeMetric?.title || ''}`}
        description={`Đối soát số lượng thẻ (${activeMetric?.expectedCount ?? 0}) với danh sách chi tiết từ API thật.`}
        maxWidth="2xl"
      >
        {loadingDrillDown ? (
          <LoadingSpinner label="Đang tải danh sách chi tiết..." />
        ) : drillDownError ? (
          <Alert variant="error">
            <div className="flex items-center justify-between gap-2">
              <span>
                {drillDownError instanceof ApiError
                  ? drillDownError.message
                  : 'Không thể tải danh sách drill-down.'}
              </span>
              <Button size="sm" variant="outline" onClick={() => refetchDrillDown()}>
                Thử lại
              </Button>
            </div>
          </Alert>
        ) : !drillDown || drillDown.items.length === 0 ? (
          <div className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
            Không có bản ghi nào khớp tiêu chí (Tổng = 0).
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5">
              <span>
                Tổng bản ghi API trả về: <strong>{drillDown.total}</strong>
              </span>
              <Badge color={drillDown.total === activeMetric?.expectedCount ? 'emerald' : 'amber'}>
                {drillDown.total === activeMetric?.expectedCount
                  ? 'Khớp số liệu thẻ metric'
                  : `Lệch nhẹ do thay đổi realtime (${activeMetric?.expectedCount})`}
              </Badge>
            </div>

            <Table>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>Hồ sơ</TableHeaderCell>
                  <TableHeaderCell>Quy trình</TableHeaderCell>
                  <TableHeaderCell>Trạng thái</TableHeaderCell>
                  <TableHeaderCell>Cờ SLA / Sự cố</TableHeaderCell>
                  <TableHeaderCell>Gửi đầu / Hạn SLA</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {drillDown.items.map((row, idx) => (
                  <TableRow key={`${row.requestId}-${row.taskId || ''}-${row.incidentId || idx}`}>
                    <TableCell>
                      <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {row.requestCode || `#${row.requestId}`}
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{row.requestTitle}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{row.requesterName || '—'}</div>
                    </TableCell>
                    <TableCell>
                      <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                        {row.workflowName || '—'} {row.workflowVersionNo ? `v${row.workflowVersionNo}` : ''}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{row.stepName || '—'}</div>
                    </TableCell>
                    <TableCell>
                      <Badge color="indigo">{row.requestStatus}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {row.dueSoon && <Badge color="amber">Sắp hạn (0–4h)</Badge>}
                        {row.overdue && <Badge color="rose">Quá hạn SLA</Badge>}
                        {row.needsAssignment && <Badge color="amber">NEEDS_ASSIGNMENT</Badge>}
                        {row.hasRoutingError && <Badge color="rose">ROUTING_ERROR</Badge>}
                        {!row.dueSoon && !row.overdue && !row.needsAssignment && !row.hasRoutingError && (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600 dark:text-slate-300">
                      <div>Gửi: {row.firstSubmittedAt ? formatDateTime(row.firstSubmittedAt) : '—'}</div>
                      {row.dueAt && <div>Hạn: {formatDateTime(row.dueAt)}</div>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {drillTotalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs text-slate-600 dark:text-slate-400">
                <span>
                  Trang {drillPage + 1} / {drillTotalPages}
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={drillPage === 0}
                    onClick={() => setDrillPage((p) => Math.max(0, p - 1))}
                  >
                    Trước
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={drillPage + 1 >= drillTotalPages}
                    onClick={() => setDrillPage((p) => p + 1)}
                  >
                    Sau
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
