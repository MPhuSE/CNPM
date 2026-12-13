import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { getAssignedTask, getRealApiHeaders, getRealCredentials, submitProcurement } from '../helpers/real-auth.helper';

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
