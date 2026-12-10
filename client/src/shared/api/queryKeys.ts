/**
 * Principal-scoped TanStack Query key factory.
 * Scoping keys by principalId ensures cached requests, tasks, and notifications
 * belonging to user A can never leak to user B across session transitions.
 */
export const normalizePrincipalKey = (principalId?: string | null): string =>
  principalId ? String(principalId) : 'anonymous';

export const queryKeys = {
  requests: {
    all: (principalId?: string | null) => ['requests', normalizePrincipalKey(principalId)] as const,
    list: (
      principalId: string | null | undefined,
      filters: { page?: number; size?: number; status?: string }
    ) => ['requests', normalizePrincipalKey(principalId), 'list', filters] as const,
    detail: (principalId: string | null | undefined, requestId: string | undefined) =>
      ['request', normalizePrincipalKey(principalId), requestId ?? ''] as const,
    edit: (principalId: string | null | undefined, requestId: string | undefined) =>
      ['request-edit', normalizePrincipalKey(principalId), requestId ?? ''] as const,
    revisions: (principalId: string | null | undefined, requestId: string | undefined) =>
      ['request-revisions', normalizePrincipalKey(principalId), requestId ?? ''] as const,
    revisionDetail: (
      principalId: string | null | undefined,
      requestId: string | undefined,
      revisionId: string | undefined
    ) => ['request-revision', normalizePrincipalKey(principalId), requestId ?? '', revisionId ?? ''] as const,
    timeline: (
      principalId: string | null | undefined,
      requestId: string | undefined,
      filters?: { page?: number; size?: number; revisionId?: string }
    ) => ['request-timeline', normalizePrincipalKey(principalId), requestId ?? '', filters ?? {}] as const,
  },
  notifications: {
    all: (principalId?: string | null) => ['notifications', normalizePrincipalKey(principalId)] as const,
    list: (
      principalId: string | null | undefined,
      params: { unread?: boolean; page?: number; size?: number }
    ) => ['notifications', normalizePrincipalKey(principalId), 'list', params] as const,
    unreadCount: (principalId?: string | null) =>
      ['notifications', normalizePrincipalKey(principalId), 'unread-count'] as const,
  },
  tasks: {
    all: (principalId?: string | null) => ['tasks', normalizePrincipalKey(principalId)] as const,
    detail: (principalId: string | null | undefined, taskId: string | undefined) =>
      ['task', normalizePrincipalKey(principalId), taskId ?? ''] as const,
  },
} as const;
