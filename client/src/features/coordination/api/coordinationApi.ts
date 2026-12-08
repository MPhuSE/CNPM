import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { PageResponse } from '@/shared/api/types';
import {
  CoordinationFlagFilter,
  CoordinationItem,
  EligibleAssigneesResponse,
  IncidentDetail,
  OverdueFilter,
  ReassignTaskPayload,
  RecoverIncidentPayload,
  RequestStatus,
} from '../types/coordination';

export interface CoordinationFilterParams {
  requestStatus?: RequestStatus | '';
  flag?: CoordinationFlagFilter;
  overdue?: OverdueFilter;
  page?: number;
  size?: number;
}

export const coordinationApi = {
  getCoordinationQueue: (params: CoordinationFilterParams): Promise<PageResponse<CoordinationItem>> => {
    const query = new URLSearchParams();
    if (params.requestStatus) query.set('requestStatus', params.requestStatus);
    if (params.flag) query.set('flag', params.flag);
    if (params.overdue) query.set('overdue', params.overdue);
    query.set('page', String(params.page ?? 0));
    query.set('size', String(params.size ?? 20));
    return apiClient<PageResponse<CoordinationItem>>(`${ENDPOINTS.COORDINATION}?${query.toString()}`);
  },

  getEligibleAssignees: (taskId: string): Promise<EligibleAssigneesResponse> => {
    return apiClient<EligibleAssigneesResponse>(`${ENDPOINTS.TASKS}/${taskId}/eligible-assignees`);
  },

  reassignTask: (taskId: string, payload: ReassignTaskPayload): Promise<void> => {
    return apiClient<void>(`${ENDPOINTS.TASKS}/${taskId}/reassign`, {
      method: 'POST',
      idempotencyKey: crypto.randomUUID(),
      body: JSON.stringify(payload),
    });
  },

  getIncidentDetail: (incidentId: string): Promise<IncidentDetail> => {
    return apiClient<IncidentDetail>(`${ENDPOINTS.INCIDENTS}/${incidentId}`);
  },

  recoverIncident: (incidentId: string, payload: RecoverIncidentPayload): Promise<IncidentDetail> => {
    return apiClient<IncidentDetail>(`${ENDPOINTS.INCIDENTS}/${incidentId}/recover`, {
      method: 'POST',
      idempotencyKey: crypto.randomUUID(),
      body: JSON.stringify(payload),
    });
  },
};
