import { expect, Page, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { TaskSummary } from '../../src/shared/types/task';

export type RealActorKey = 'employee' | 'manager' | 'finance' | 'it' | 'admin';

export interface RealCredentials {
  username: string;
  password: string;
}

/**
 * Real-API credential lookup from environment variables.
 * TV2 personal account mapping is intentionally NOT hardcoded here ([TV2-PENDING-MAP]).
 * Never fall back to mock JWT tokens or localStorage stubs in acceptance tests.
 */
export function getRealCredentials(actor: RealActorKey): RealCredentials | null {
  const envMap: Record<RealActorKey, { userKey: string; passKey: string }> = {
    employee: { userKey: 'FLOWOPS_E2E_EMPLOYEE_USER', passKey: 'FLOWOPS_E2E_EMPLOYEE_PASS' },
    manager: { userKey: 'FLOWOPS_E2E_MANAGER_USER', passKey: 'FLOWOPS_E2E_MANAGER_PASS' },
    finance: { userKey: 'FLOWOPS_E2E_FINANCE_USER', passKey: 'FLOWOPS_E2E_FINANCE_PASS' },
    it: { userKey: 'FLOWOPS_E2E_IT_USER', passKey: 'FLOWOPS_E2E_IT_PASS' },
    admin: { userKey: 'FLOWOPS_E2E_ADMIN_USER', passKey: 'FLOWOPS_E2E_ADMIN_PASS' },
  };

  const keys = envMap[actor];
  const username = process.env[keys.userKey];
  const password = process.env[keys.passKey];
  if (!username || !password) return null;
  return { username, password };
}

/**
 * Performs real UI login against POST /api/v1/auth/login (no mock tokens).
 */
export async function loginWithRealApi(page: Page, actor: RealActorKey): Promise<void> {
  const creds = getRealCredentials(actor);
  if (!creds) {
    throw new Error(
      `Thiếu biến môi trường đăng nhập thật cho actor "${actor}". Không dùng mock cho nghiệm thu Sprint 4.`
    );
  }

  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập', { exact: true }).fill(creds.username);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(creds.password);
  const loginResponse = page.waitForResponse((response) =>
    response.request().method() === 'POST' && response.url().endsWith('/api/v1/auth/login'),
  { timeout: 15000 });
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  expect((await loginResponse).status()).toBe(200);
  await expect(page).not.toHaveURL(/\/login$/, { timeout: 10000 });
}

export async function getRealApiHeaders(request: APIRequestContext, actor: RealActorKey) {
  const credentials = getRealCredentials(actor);
  if (!credentials) throw new Error(`Thiếu tài khoản kiểm thử ${actor}.`);
  const response = await request.post('/api/v1/auth/login', {
    headers: {
      Origin: new URL(process.env.FLOWOPS_E2E_BASE_URL ?? 'http://localhost:5173').origin,
      'X-FlowOps-CSRF': '1',
    },
    data: credentials,
  });
  expect(response.status()).toBe(200);
  const { accessToken } = await response.json();
  expect(typeof accessToken).toBe('string');
  return { Authorization: `Bearer ${accessToken}` };
}

export async function submitProcurement(request: APIRequestContext, headers: Record<string, string>) {
  const catalog = await request.get('/api/v1/workflows/available', { headers });
  expect(catalog.status()).toBe(200);
  const workflow = (await catalog.json()).find((item: { code: string }) => item.code === 'PROCUREMENT');
  expect(workflow?.activeVersionId).toBeTruthy();
  const draft = await request.post('/api/v1/requests', {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { workflowVersionId: workflow.activeVersionId, title: `Kiểm thử mua sắm ${randomUUID()}` },
  });
  expect(draft.status()).toBe(201);
  const { id, requestVersion, editVersion } = await draft.json();
  const saved = await request.patch(`/api/v1/requests/${id}/draft`, {
    headers,
    data: { requestVersion, editVersion, formData: { item: 'Màn hình', quantity: 1, amount: '5000000' } },
  });
  expect(saved.status()).toBe(200);
  const snapshot = await saved.json();
  const submitted = await request.post(`/api/v1/requests/${id}/submit`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { requestVersion: snapshot.requestVersion, editVersion: snapshot.editVersion },
  });
  expect(submitted.status()).toBe(200);
  return String(id);
}

export async function getAssignedTask(request: APIRequestContext, headers: Record<string, string>, requestId: string) {
  const inbox = await request.get('/api/v1/tasks?scope=mine&page=0&size=100', { headers });
  expect(inbox.status()).toBe(200);
  const items: TaskSummary[] = (await inbox.json()).items;
  const task = items.find((item) => item.requestId === requestId);
  expect(task?.id).toBeTruthy();
  return task!;
}

export async function completeRealWorkItem(page: Page, label: string): Promise<void> {
  const workItem = page.getByRole('checkbox', { name: label, exact: true });
  const saved = page.waitForResponse((response) =>
    response.request().method() === 'PUT' && /\/work-items\/\d+$/.test(response.url()),
  );
  await workItem.click();
  expect((await saved).status()).toBe(204);
  await expect(workItem).toBeEnabled();
  await expect(workItem).toBeChecked();
}

/**
 * Captures evidence screenshot following docs/FlowOps_E2E_Evidence_Convention.md.
 */
export async function captureSprint4Evidence(
  page: Page,
  caseName: string,
  status: 'PASS' | 'FAIL' = 'PASS'
): Promise<string> {
  const filePath = `${process.env.FLOWOPS_E2E_EVIDENCE_DIR || 'test-results/evidence'}/${caseName}.png`;
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
}
