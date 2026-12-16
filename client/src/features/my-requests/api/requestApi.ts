import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import {
  RequestDetail,
  RequestRevisionDetail,
  RequestRevisionSummary,
  RequestSummary,
  RequestTimelineEvent,
  RequestWorkingCopy,
} from '@/shared/types/request';
import { PageResponse } from '@/shared/api/types';

export const requestApi = {
  getMyRequests: async (params?: {
    scope?: 'MINE' | 'VISIBLE';
    kind?: import('@/shared/types/workflow').WorkflowKind;
    page?: number;
    size?: number;
    status?: string;
    workflow?: string;
    from?: string;
    to?: string;
  }): Promise<PageResponse<RequestSummary>> => {
    const query = new URLSearchParams();
    if (params?.page !== undefined) query.set('page', params.page.toString());
    if (params?.size !== undefined) query.set('size', params.size.toString());
    if (params?.status) query.set('status', params.status);
    if (params?.workflow) query.set('workflow', params.workflow);
    if (params?.kind) query.set('kind', params.kind);
    if (params?.scope) query.set('scope', params.scope);
    if (params?.from) query.set('from', params.from);
    if (params?.to) query.set('to', params.to);
    const suffix = query.toString();
    return apiClient(`${ENDPOINTS.REQUESTS}${suffix ? `?${suffix}` : ''}`);
  },

  getRequestDetail: async (id: string): Promise<RequestDetail> => {
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}`);
  },

  createDraft: async (payload: { workflowVersionId: string; title: string }, idempotencyKey?: string): Promise<RequestDetail> => {
    return apiClient(ENDPOINTS.REQUESTS, {
      method: 'POST',
      idempotencyKey,
      body: JSON.stringify(payload),
    });
  },

  updateDraft: async (
    id: string,
    payload: { title?: string; formData: Record<string, any>; requestVersion: number; editVersion: number }
  ): Promise<RequestDetail> => {
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}/draft`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  /**
   * Working copy endpoints for RETURNED requests (OpenAPI / Team Design §e).
   */
  getEdit: async (id: string): Promise<RequestWorkingCopy> => {
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}/edit`);
  },

  updateEdit: async (
    id: string,
    payload: { formData: Record<string, any>; requestVersion: number; editVersion: number }
  ): Promise<RequestDetail> => {
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}/edit`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  migrateDraftVersion: async (
    id: string,
    payload: { targetVersionId: string; requestVersion: number; editVersion: number },
    idempotencyKey?: string
  ): Promise<RequestDetail> => {
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}/draft-version`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotencyKey,
    });
  },

  submitRequest: async (
    id: string,
    payload: { requestVersion: number; editVersion: number },
    idempotencyKey: string
  ): Promise<RequestDetail> => {
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotencyKey,
    });
  },

  resubmitRequest: async (
    id: string,
    payload: { requestVersion: number; editVersion: number; baseRevisionId: string; reason?: string },
    idempotencyKey: string
  ): Promise<RequestDetail> => {
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}/resubmit`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotencyKey,
    });
  },

  cancelRequest: async (
    id: string,
    payload: { requestVersion: number; reason: string },
    idempotencyKey: string
  ): Promise<RequestDetail> => {
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify(payload),
      idempotencyKey,
    });
  },

  getRevisions: async (id: string): Promise<RequestRevisionSummary[]> => {
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}/revisions`);
  },

  getRevisionDetail: async (id: string, revisionId: string): Promise<RequestRevisionDetail> => {
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}/revisions/${revisionId}`);
  },

  getTimeline: async (
    id: string,
    params?: { page?: number; size?: number; revisionId?: string }
  ): Promise<PageResponse<RequestTimelineEvent>> => {
    const query = new URLSearchParams();
    if (params?.page !== undefined) query.set('page', params.page.toString());
    if (params?.size !== undefined) query.set('size', params.size.toString());
    if (params?.revisionId) query.set('revisionId', params.revisionId);
    const suffix = query.toString();
    return apiClient(`${ENDPOINTS.REQUESTS}/${id}/timeline${suffix ? `?${suffix}` : ''}`);
  },
};
