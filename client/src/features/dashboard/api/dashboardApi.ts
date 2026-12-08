import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { PageResponse } from '@/shared/api/types';
import {
  DashboardDrillDownItem,
  DashboardMetricKey,
  DashboardMetrics,
} from '@/shared/types/dashboard';
import { WorkflowSummary } from '@/shared/types/workflow';

export interface DashboardFilterParams {
  fromDate?: string;
  toDate?: string;
  workflowId?: string;
  asOf?: string;
}

function buildQuery(params: DashboardFilterParams & { metric?: DashboardMetricKey; page?: number; size?: number }) {
  const q = new URLSearchParams();
  if (params.metric) q.set('metric', params.metric);
  if (params.fromDate) q.set('fromDate', params.fromDate);
  if (params.toDate) q.set('toDate', params.toDate);
  if (params.workflowId) q.set('workflowId', params.workflowId);
  if (params.asOf) q.set('asOf', params.asOf);
  if (params.page !== undefined) q.set('page', String(params.page));
  if (params.size !== undefined) q.set('size', String(params.size));
  return q.toString();
}

export const dashboardApi = {
  getMetrics: (params: DashboardFilterParams): Promise<DashboardMetrics> => {
    const qs = buildQuery(params);
    return apiClient<DashboardMetrics>(qs ? `${ENDPOINTS.DASHBOARD}?${qs}` : ENDPOINTS.DASHBOARD);
  },

  getDrillDown: (
    metric: DashboardMetricKey,
    params: DashboardFilterParams,
    page = 0,
    size = 20
  ): Promise<PageResponse<DashboardDrillDownItem>> => {
    const qs = buildQuery({ ...params, metric, page, size });
    return apiClient<PageResponse<DashboardDrillDownItem>>(`${ENDPOINTS.DASHBOARD}/drill-down?${qs}`);
  },

  getWorkflows: (): Promise<PageResponse<WorkflowSummary>> => {
    return apiClient<PageResponse<WorkflowSummary>>(`${ENDPOINTS.WORKFLOWS}?size=100`);
  },
};
