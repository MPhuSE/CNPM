import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeRealWorkItem, getAssignedTask, getRealApiHeaders, getRealCredentials, loginWithRealApi } from '../helpers/real-auth.helper';

test('@real-api V2 · đề xuất, duyệt đồng thời và hoàn thành công việc', async ({ page, request }) => {
  const actors = ['admin', 'employee', 'manager', 'finance', 'it'] as const;
  test.skip(actors.some((actor) => !getRealCredentials(actor)), 'Cần năm tài khoản demo.');

  const admin = await getRealApiHeaders(request, 'admin');
  const employee = await getRealApiHeaders(request, 'employee');
  const manager = await getRealApiHeaders(request, 'manager');
  const finance = await getRealApiHeaders(request, 'finance');
  const follower = await getRealApiHeaders(request, 'it');
  const who = async (headers: Record<string, string>) => (await (await request.get('/api/v1/me', { headers })).json()).id;
  const title = `Bàn giao V2 ${Date.now()}`;
  const definition = await request.post('/api/v1/workflows', {
    headers: admin, data: { code: `V2-${randomUUID()}`, name: title },
  });
  expect(definition.status()).toBe(201);
  const { id: workflowId } = await definition.json();
  const draft = await request.post(`/api/v1/workflows/${workflowId}/versions`, { headers: admin, data: {} });
  expect(draft.status()).toBe(201);
  const legacy = await draft.json();
  const formSchema = { fields: [{ key: 'item', label: 'Thiết bị', type: 'text', required: true }] };
  const legacySaved = await request.patch(`/api/v1/workflow-versions/${legacy.id}`, {
    headers: admin, data: {
      lockVersion: legacy.lockVersion, formSchema, startStepKey: 'LEGACY',
      steps: [{ stepKey: 'LEGACY', stepName: 'Duyệt V1', displayOrder: 1,
        assigneeType: 'REQUESTER_MANAGER', allowRequestChanges: true }],
      transitions: [{ fromStepKey: 'LEGACY', targetType: 'END_APPROVED', priority: 1, isDefault: true }],
    },
  });
  expect(legacySaved.status()).toBe(200);
  expect((await request.post(`/api/v1/workflow-versions/${legacy.id}/publish`, {
    headers: admin, data: { lockVersion: (await legacySaved.json()).lockVersion },
  })).status()).toBe(200);
  const legacyRequest = await request.post('/api/v1/requests', {
    headers: { ...employee, 'Idempotency-Key': randomUUID() },
    data: { workflowVersionId: legacy.id, title: `Hồ sơ V1 — ${title}` },
  });
  expect(legacyRequest.status()).toBe(201);
  const old = await legacyRequest.json();
  const legacyEdit = await request.patch(`/api/v1/requests/${old.id}/draft`, {
    headers: employee, data: { requestVersion: old.requestVersion, editVersion: old.editVersion, formData: { item: 'Máy chiếu' } },
  });
  expect(legacyEdit.status()).toBe(200);
  const oldSnapshot = await legacyEdit.json();
  expect((await request.post(`/api/v1/requests/${old.id}/submit`, {
    headers: { ...employee, 'Idempotency-Key': randomUUID() },
    data: { requestVersion: oldSnapshot.requestVersion, editVersion: oldSnapshot.editVersion },
  })).status()).toBe(200);
  const v2Draft = await request.post(`/api/v1/workflows/${workflowId}/versions`, {
    headers: admin, data: { cloneFromVersionId: legacy.id },
  });
  expect(v2Draft.status()).toBe(201);
  const { id: versionId, lockVersion } = await v2Draft.json();
  const nodes = {
    APPROVAL: { kind: 'APPROVAL', approvalMode: 'ALL', approverIds: [await who(manager), await who(finance)],
      edges: [{ to: 'HANDOVER' }] },
    HANDOVER: { kind: 'WORK', checklist: ['Đã kiểm tra'], workItems: ['Đối chiếu danh sách'],
      outputSchema: { fields: [{ key: 'result', label: 'Kết quả bàn giao', type: 'text', required: true }] },
      edges: [{ to: 'END' }] },
    END: { kind: 'END', edges: [] },
  };
  const saved = await request.patch(`/api/v1/workflow-versions/${versionId}`, {
    headers: admin, data: {
      lockVersion, formSchema, startStepKey: 'APPROVAL', transitions: [], graph: { nodes },
      steps: ['Phê duyệt', 'Bàn giao', 'Kết thúc'].map((stepName, index) => ({
        stepKey: Object.keys(nodes)[index], stepName, displayOrder: index + 1,
        assigneeType: 'REQUESTER_MANAGER', allowRequestChanges: true,
      })),
    },
  });
  expect(saved.status()).toBe(200);
  const publish = await request.post(`/api/v1/workflow-versions/${versionId}/publish`, {
    headers: admin, data: { lockVersion: (await saved.json()).lockVersion },
  });
  expect(publish.status()).toBe(200);
  const legacyTask = await getAssignedTask(request, manager, old.id);
  const legacyApproval = await request.post(`/api/v1/tasks/${legacyTask.id}/decisions`, {
    headers: { ...manager, 'Idempotency-Key': randomUUID() },
    data: { action: 'APPROVE', taskVersion: legacyTask.taskVersion,
      requestVersion: legacyTask.requestVersion, revisionId: legacyTask.revisionId },
  });
  expect(legacyApproval.status()).toBe(200);
  const completedLegacy = await request.get(`/api/v1/requests/${old.id}`, { headers: employee });
  expect(await completedLegacy.json()).toMatchObject({ workflowVersionId: legacy.id, modelVersion: 1, status: 'APPROVED' });

  const unique = () => ({ ...employee, 'Idempotency-Key': randomUUID() });
  const created = await request.post('/api/v1/requests', {
    headers: unique(), data: { workflowVersionId: versionId, title },
  });
  expect(created.status()).toBe(201);
  const { id, requestVersion, editVersion } = await created.json();
  const updated = await request.patch(`/api/v1/requests/${id}/draft`, {
    headers: employee, data: { requestVersion, editVersion, formData: { item: 'Máy chiếu' } },
  });
  expect(updated.status()).toBe(200);
  const edit = await updated.json();
  const submitted = await request.post(`/api/v1/requests/${id}/submit`, {
    headers: unique(), data: { requestVersion: edit.requestVersion, editVersion: edit.editVersion },
  });
  expect(submitted.status()).toBe(200);
  const followerPath = `/api/v1/requests/${id}/followers/${await who(follower)}`;
  expect((await request.get(`/api/v1/requests/${id}`, { headers: follower })).status()).toBe(404);
  expect((await request.put(`${followerPath}?enabled=true`, { headers: employee })).status()).toBe(204);
  const following = await request.get('/api/v1/requests/following', { headers: follower });
  expect(await following.json()).toContainEqual(expect.objectContaining({ id }));
  expect((await request.post(`/api/v1/requests/${id}/comments`, {
    headers: { ...follower, 'Idempotency-Key': randomUUID() }, data: { body: 'Quyền đọc' },
  })).status()).toBe(403);
  expect((await request.post(`/api/v1/requests/${id}/comments`, {
    headers: unique(), data: { body: 'Đã bổ sung thông tin bàn giao' },
  })).status()).toBe(200);
  expect((await request.put(`${followerPath}?enabled=false`, { headers: employee })).status()).toBe(204);
  expect((await request.get(`/api/v1/requests/${id}`, { headers: follower })).status()).toBe(404);
  for (const headers of [manager, finance]) {
    const task = await getAssignedTask(request, headers, id);
    const approved = await request.post(`/api/v1/tasks/${task.id}/decisions`, {
      headers: { ...headers, 'Idempotency-Key': randomUUID() },
      data: { action: 'APPROVE', taskVersion: task.taskVersion, requestVersion: task.requestVersion, revisionId: task.revisionId },
    });
    expect(approved.status()).toBe(200);
  }

  await loginWithRealApi(page, 'manager');
  const task = await getAssignedTask(request, manager, id);
  await page.goto(`/inbox/${task.id}`);
  const complete = page.getByRole('button', { name: 'Hoàn thành công việc' });
  await expect(complete).toBeDisabled();
  await completeRealWorkItem(page, 'Đối chiếu danh sách');
  await page.getByLabel('Đã kiểm tra').check();
  await page.getByLabel('Kết quả bàn giao').fill('Đã bàn giao cho phòng họp');
  await complete.click();
  await expect(page).toHaveURL(/\/inbox$/);
  const detail = await request.get(`/api/v1/requests/${id}`, { headers: employee });
  expect(await detail.json()).toMatchObject({ modelVersion: 2, status: 'APPROVED', activeSteps: [] });
  const execution = await request.get(`/api/v1/requests/${id}/execution`, { headers: employee });
  expect(execution.status()).toBe(200);
  expect(await execution.json()).toEqual([
    expect.objectContaining({ key: 'APPROVAL', status: 'DONE', next: ['HANDOVER'] }),
    expect.objectContaining({ key: 'HANDOVER', status: 'DONE', next: ['END'] }),
    expect.objectContaining({ key: 'END', status: 'DONE', next: [] }),
  ]);
  await page.getByRole('button', { name: /Đăng xuất/i }).click();
  await loginWithRealApi(page, 'employee');
  await page.goto(`/my-requests/${id}`);
  await expect(page.getByRole('list', { name: 'Trạng thái các bước' })).toContainText('Bàn giao');
});
