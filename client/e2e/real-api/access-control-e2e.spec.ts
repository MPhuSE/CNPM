import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { getAssignedTask, getRealApiHeaders, getRealCredentials, loginWithRealApi, submitProcurement } from '../helpers/real-auth.helper';

test('@real-api Người gửi không thể quyết định trên tác vụ thật của hồ sơ mình', async ({ request }) => {
  test.skip(!getRealCredentials('employee') || !getRealCredentials('manager'), 'Cần tài khoản nhân viên và quản lý.');
  const employee = await getRealApiHeaders(request, 'employee');
  const manager = await getRealApiHeaders(request, 'manager');
  const requestId = await submitProcurement(request, employee);
  const task = await getAssignedTask(request, manager, requestId);

  const response = await request.post(`/api/v1/tasks/${task.id}/decisions`, {
    headers: { ...employee, 'Idempotency-Key': randomUUID() },
    data: {
      action: 'APPROVE',
      taskVersion: task.taskVersion,
      requestVersion: task.requestVersion,
      revisionId: task.revisionId,
    },
  });
  expect(response.status()).toBe(403);
});

test('@real-api Danh sách hồ sơ lọc quyền trước phân trang', async ({ page, request }) => {
  const actors = ['admin', 'employee', 'manager', 'finance'] as const;
  test.skip(actors.some((actor) => !getRealCredentials(actor)), 'Cần tài khoản kiểm thử API thật.');
  const admin = await getRealApiHeaders(request, 'admin');
  const employee = await getRealApiHeaders(request, 'employee');
  const manager = await getRealApiHeaders(request, 'manager');
  const finance = await getRealApiHeaders(request, 'finance');
  const catalog = await request.get('/api/v1/workflows/available', { headers: employee });
  const version = (await catalog.json()).find((row: { code: string }) => row.code === 'PROCUREMENT').activeVersionId;
  const draft = await request.post('/api/v1/requests', {
    headers: { ...employee, 'Idempotency-Key': randomUUID() },
    data: { workflowVersionId: version, title: 'Nháp chỉ chủ hồ sơ nhìn thấy' },
  });
  expect(draft.status()).toBe(201);
  const draftId = (await draft.json()).id;
  const pendingId = await submitProcurement(request, employee);

  async function list(headers: Record<string, string>, scope: 'VISIBLE' | 'MINE', size = 100) {
    const result = await request.get(`/api/v1/requests?scope=${scope}&kind=REQUEST&size=${size}`, { headers });
    expect(result.status()).toBe(200);
    const value = await result.json();
    return { ids: value.items.map((item: { id: string }) => item.id), total: Number(value.total) };
  }

  expect((await list(employee, 'MINE')).ids).toEqual(expect.arrayContaining([draftId, pendingId]));
  const adminList = await list(admin, 'VISIBLE');
  expect(adminList.ids).toContain(pendingId);
  expect(adminList.ids).not.toContain(draftId);
  expect((await list(manager, 'VISIBLE')).ids).toContain(pendingId);
  expect((await list(finance, 'VISIBLE')).ids).not.toContain(pendingId);
  expect((await list(admin, 'VISIBLE', 1)).total).toBe(adminList.total);

  const source = await request.get(`/api/v1/requests/${pendingId}`, { headers: employee });
  const title = (await source.json()).title;
  await loginWithRealApi(page, 'admin');
  await page.goto('/request-register');
  await expect(page.getByRole('heading', { name: 'Hồ sơ được xem' })).toBeVisible();
  await expect(page.getByText(title, { exact: true })).toBeVisible();

  const task = await getAssignedTask(request, manager, pendingId);
  expect((await request.post(`/api/v1/tasks/${task.id}/decisions`, {
    headers: { ...manager, 'Idempotency-Key': randomUUID() },
    data: { action: 'APPROVE', taskVersion: task.taskVersion, requestVersion: task.requestVersion, revisionId: task.revisionId },
  })).status()).toBe(200);
  expect((await list(manager, 'VISIBLE')).ids).not.toContain(pendingId);
});
