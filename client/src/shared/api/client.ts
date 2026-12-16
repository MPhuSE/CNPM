import { ApiErrorResponse } from './types';
import { ENDPOINTS } from './endpoints';

let inMemoryToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;
let authEpoch = 0;
let logoutEpoch = 0;
let loggedOut = false;

type SessionClearedListener = () => void;
const sessionClearedListeners = new Set<SessionClearedListener>();

export const tokenStorage = {
  getToken: () => inMemoryToken,
  setToken: (token: string | null) => {
    authEpoch++;
    const hadToken = inMemoryToken !== null;
    if (token === null) {
      logoutEpoch++;
      loggedOut = true;
    } else {
      loggedOut = false;
    }
    inMemoryToken = token;
    if (token === null && hadToken) {
      sessionClearedListeners.forEach((listener) => {
        try {
          listener();
        } catch {
          // Isolate listener errors
        }
      });
    }
  },
  beginLogout: () => {
    authEpoch++;
    logoutEpoch++;
    loggedOut = true;
  },
  getLogoutEpoch: () => logoutEpoch,
  subscribeSessionCleared: (listener: SessionClearedListener) => {
    sessionClearedListeners.add(listener);
    return () => {
      sessionClearedListeners.delete(listener);
    };
  },
};

export class ApiError extends Error {
  code: string;
  details?: { field?: string; reason?: string }[];
  traceId?: string;
  status: number;
  isNetworkError: boolean;

  constructor(status: number, errorData: ApiErrorResponse, isNetworkError = false) {
    super(errorData.message || 'Lỗi xử lý yêu cầu');
    this.name = 'ApiError';
    this.status = status;
    this.code = errorData.code || 'UNKNOWN_ERROR';
    this.details = errorData.details;
    this.traceId = errorData.traceId;
    this.isNetworkError = isNetworkError;
  }
}

export function isNetworkApiError(error: unknown): boolean {
  return error instanceof ApiError && (error.isNetworkError || error.code === 'NETWORK_ERROR');
}

interface RequestOptions extends RequestInit {
  idempotencyKey?: string;
  timeoutMs?: number;
  responseType?: 'blob';
}

const DEFAULT_COMMAND_TIMEOUT_MS = 15000;

async function fetchWithOptionalTimeout(
  url: string,
  init: RequestInit,
  timeoutMs?: number
): Promise<Response> {
  const effectiveTimeout = timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;
  const controller = !init.signal && effectiveTimeout > 0 ? new AbortController() : null;
  const timerId = controller
    ? globalThis.setTimeout(() => controller.abort(), effectiveTimeout)
    : undefined;

  try {
    return await fetch(url, {
      ...init,
      signal: init.signal ?? controller?.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new ApiError(408, {
        code: 'REQUEST_TIMEOUT',
        message: 'Yêu cầu hết thời gian phản hồi. Vui lòng thử lại — khóa idempotency đã được giữ nguyên để không tạo trùng.',
      });
    }
    throw new ApiError(0, {
      code: 'NETWORK_ERROR',
      message: 'Mất kết nối tới máy chủ. Vui lòng thử lại — dữ liệu và khóa idempotency vẫn được giữ nguyên.',
    });
  } finally {
    if (timerId !== undefined) {
      globalThis.clearTimeout(timerId);
    }
  }
}

export async function apiClient<T>(url: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const authCommand = [ENDPOINTS.LOGIN, ENDPOINTS.REFRESH, ENDPOINTS.LOGOUT, ENDPOINTS.PASSWORD].includes(url);
  if (authCommand) headers.set('X-FlowOps-CSRF', '1');

  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey);
  }

  let response = await fetchWithOptionalTimeout(
    url,
    {
      ...options,
      headers,
      credentials: 'include', // sends refresh cookie
    },
    options.timeoutMs
  );

  // Handle 401: attempt token refresh once for safe read methods
  const method = (options.method || 'GET').toUpperCase();
  if (response.status === 401 && (method === 'GET' || method === 'HEAD') && !authCommand && !loggedOut) {
    if (!refreshPromise) {
      const startingEpoch = authEpoch;
      refreshPromise = fetch(ENDPOINTS.REFRESH, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-FlowOps-CSRF': '1' },
      })
        .then(async (res) => {
          if (!res.ok) throw new Error('Refresh failed');
          const data = await res.json();
          if (startingEpoch !== authEpoch || loggedOut) return null;
          tokenStorage.setToken(data.accessToken);
          return data.accessToken as string;
        })
        .catch(() => {
          if (startingEpoch === authEpoch) tokenStorage.setToken(null);
          return null;
        })
        .finally(() => {
          refreshPromise = null;
        });
    }

    const newToken = await refreshPromise;
    if (newToken && !loggedOut) {
      headers.set('Authorization', `Bearer ${newToken}`);
      response = await fetchWithOptionalTimeout(
        url,
        {
          ...options,
          headers,
          credentials: 'include',
        },
        options.timeoutMs
      );
    }
  }

  if (!response.ok) {
    let errorData: ApiErrorResponse;
    try {
      errorData = await response.json();
    } catch {
      errorData = {
        code: `HTTP_${response.status}`,
        message: response.statusText || 'Yêu cầu không thành công',
      };
    }
    throw new ApiError(response.status, errorData);
  }

  if (response.status === 204) {
    return {} as T;
  }
  if (options.responseType === 'blob') return (await response.blob()) as T;

  const body = await response.text();
  return (body ? JSON.parse(body) : undefined) as T;
}
