import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { getAssignedTask, getRealApiHeaders, getRealCredentials, submitProcurement } from '../helpers/real-auth.helper';

test('@real-api 100 quyết định cùng snapshot chỉ ghi nhận một quyết định', async ({ request }) => {
  test.skip(!getRealCredentials('employee') || !getRealCredentials('manager'), 'Cần tài khoản nhân viên và quản lý.');
  const employee = await getRealApiHeaders(request, 'employee');
  const manager = await getRealApiHeaders(request, 'manager');
  const requestId = await submitProcurement(request, employee);
  const task = await getAssignedTask(request, manager, requestId);

  const decide = (key: string) => request.post(`/api/v1/tasks/${task.id}/decisions`, {
    headers: { ...manager, 'Idempotency-Key': key },
    data: {
      action: 'APPROVE',
      taskVersion: task.taskVersion,
      requestVersion: task.requestVersion,
      revisionId: task.revisionId,
    },
  });
  const keys = Array.from({ length: 100 }, () => randomUUID());
  const statuses = await Promise.all(keys.map(async (key) => (await decide(key)).status()));
  expect(statuses.filter((status) => status === 200)).toHaveLength(1);
  expect(statuses.filter((status) => status === 409)).toHaveLength(99);
  expect((await decide(keys[statuses.indexOf(200)])).status()).toBe(200);
});
