import { expect, test, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeRealWorkItem, getAssignedTask, getRealApiHeaders, getRealCredentials, loginWithRealApi } from '../helpers/real-auth.helper';

type Headers = Record<string, string>;

async function publishTemplate(api: APIRequestContext, headers: Headers, template: {
  kind: 'REQUEST' | 'WORKFLOW';
  name: string;
  assigneeId: string;
  fieldKey: string;
  approvalMode?: 'SEQUENTIAL' | 'ALL' | 'ANY';
  approverIds?: string[];
  withAttachment?: boolean;
  handoff?: { targetVersionId: string; fieldMapping: Record<string, string> };
}) {
  const definition = await api.post('/api/v1/workflows', {
    headers, data: { kind: template.kind, code: `BPM-${randomUUID()}`, name: template.name },
  });
  expect(definition.status()).toBe(201);
  const { id: definitionId } = await definition.json();
  const draft = await api.post(`/api/v1/workflows/${definitionId}/versions`, { headers, data: {} });
  expect(draft.status()).toBe(201);
  const { id: versionId, lockVersion } = await draft.json();
  const start = template.kind === 'REQUEST'
    ? { kind: 'APPROVAL', approvalMode: template.approvalMode, approverIds: template.approverIds }
    : { kind: 'WORK', workItems: ['Giao thiết bị'], checklist: ['Đã kiểm tra'],
        outputSchema: { fields: [{ key: 'result', label: 'Kết quả bàn giao', type: 'text', required: true }] } };
  const saved = await api.patch(`/api/v1/workflow-versions/${versionId}`, {
    headers, data: {
      lockVersion, handoff: template.handoff,
      formSchema: { fields: [
        { key: template.fieldKey, label: 'Thiết bị', type: 'text', required: true },
        ...(template.withAttachment ? [{ key: 'receipts', label: 'Chứng từ', type: 'attachment', affectsApproval: false }] : []),
      ] },
      startStepKey: 'START',
      steps: [
        { stepKey: 'START', stepName: 'Xử lý', displayOrder: 1, assigneeType: 'USER',
          assigneeUserId: template.assigneeId, slaHours: 24, allowRequestChanges: template.withAttachment },
        { stepKey: 'END', stepName: 'Kết thúc', displayOrder: 2, assigneeType: 'REQUESTER_MANAGER' },
      ],
      transitions: [], graph: { nodes: { START: { ...start, edges: [{ to: 'END' }] }, END: { kind: 'END', edges: [] } } },
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  const publish = await api.post(`/api/v1/workflow-versions/${versionId}/publish`, {
    headers, data: { lockVersion: (await saved.json()).lockVersion },
  });
  expect(publish.status(), await publish.text()).toBe(200);
  return { versionId, definitionId };
}

test('@real-api BPM bàn giao đề xuất sang Workflow và hiển thị kết quả', async ({ page, request }) => {
  const withAttachment = process.env.FLOWOPS_E2E_ATTACHMENTS === 'true';
  const actors = ['admin', 'employee', 'manager', 'it'] as const;
  test.skip(actors.some((actor) => !getRealCredentials(actor)), 'Cần tài khoản kiểm thử API thật.');
  const admin = await getRealApiHeaders(request, 'admin');
  const employee = await getRealApiHeaders(request, 'employee');
  const manager = await getRealApiHeaders(request, 'manager');
  const it = await getRealApiHeaders(request, 'it');
  const idOf = async (headers: Headers) => (await (await request.get('/api/v1/me', { headers })).json()).id;
  const target = await publishTemplate(request, admin, {
    kind: 'WORKFLOW', name: `Bàn giao ${randomUUID()}`, assigneeId: await idOf(it), fieldKey: 'equipment',
  });
  const source = await publishTemplate(request, admin, {
    kind: 'REQUEST', name: `Mua thiết bị ${randomUUID()}`, assigneeId: await idOf(manager), fieldKey: 'item',
    handoff: { targetVersionId: target.versionId, fieldMapping: { equipment: 'item' } }, withAttachment,
  });
  const command = (headers: Headers) => ({ ...headers, 'Idempotency-Key': randomUUID() });
  const title = `Mua màn hình ${randomUUID()}`;
  const draft = await request.post('/api/v1/requests', {
    headers: command(employee), data: { workflowVersionId: source.versionId, title },
  });
  expect(draft.status()).toBe(201);
  const { id, requestVersion, editVersion } = await draft.json();
  const upload = async (name: string) => {
    const buffer = Buffer.from(`%PDF-1.7\n% ${name}\n%%EOF\n`, 'utf-8');
    const uploaded = await request.post(`/api/v1/requests/${id}/attachments`, { headers: employee,
      multipart: { field: 'receipts', file: { name, mimeType: 'application/pdf', buffer } },
    });
    expect(uploaded.status(), await uploaded.text()).toBe(201);
    return { reference: await uploaded.json(), buffer };
  };
  const original = withAttachment ? await upload('chung-tu.pdf') : null;
  const edit = await request.patch(`/api/v1/requests/${id}/draft`, {
    headers: employee, data: { requestVersion, editVersion, formData: {
      item: 'Màn hình', ...(original ? { receipts: [original.reference] } : {}),
    } },
  });
  const saved = await edit.json();
  expect((await request.post(`/api/v1/requests/${id}/submit`, {
    headers: command(employee), data: { requestVersion: saved.requestVersion, editVersion: saved.editVersion },
  })).status()).toBe(200);
  let task = await getAssignedTask(request, manager, id);
  if (original) {
    const submittedRevision = task.revisionId;
    const download = `/api/v1/requests/${id}/attachments/${original.reference.id}?revisionId=${submittedRevision}`;
    expect((await request.get(download, { headers: it })).status()).toBe(404);
    expect((await request.get(download, { headers: manager })).status()).toBe(200);
    expect((await request.post(`/api/v1/tasks/${task.id}/decisions`, {
      headers: command(manager), data: { action: 'REQUEST_CHANGES', reason: 'Bổ sung biên bản',
        taskVersion: task.taskVersion, requestVersion: task.requestVersion, revisionId: task.revisionId },
    })).status()).toBe(200);
    const second = await upload('bien-ban.pdf');
    const detail = await (await request.get(`/api/v1/requests/${id}`, { headers: employee })).json();
    const amended = await request.patch(`/api/v1/requests/${id}/edit`, {
      headers: employee, data: { requestVersion: detail.requestVersion, editVersion: detail.editVersion,
        formData: { item: 'Màn hình', receipts: [original.reference, second.reference] } },
    });
    expect(amended.status(), await amended.text()).toBe(200);
    const amendedDetail = await amended.json();
    const resubmitted = await request.post(`/api/v1/requests/${id}/resubmit`, {
      headers: command(employee), data: { requestVersion: amendedDetail.requestVersion, editVersion: amendedDetail.editVersion,
        baseRevisionId: submittedRevision },
    });
    expect(resubmitted.status(), await resubmitted.text()).toBe(200);
    const revision = await resubmitted.json();
    expect(revision.amendmentOutcome).toMatchObject({ restartRequired: false, resumeStepName: 'Xử lý' });
    expect(await (await request.get(download, { headers: employee })).body()).toEqual(original.buffer);
    const latest = await request.get(`/api/v1/requests/${id}/attachments/${original.reference.id}?revisionId=${revision.currentRevisionId}`,
      { headers: employee });
    expect(await latest.body()).toEqual(original.buffer);
    task = await getAssignedTask(request, manager, id);
  }
  expect((await request.post(`/api/v1/tasks/${task.id}/decisions`, {
    headers: command(manager), data: { action: 'APPROVE', taskVersion: task.taskVersion,
      requestVersion: task.requestVersion, revisionId: task.revisionId },
  })).status()).toBe(200);

  await expect.poll(async () => {
    const response = await request.get(`/api/v1/requests/${id}/handoff`, { headers: employee });
    return response.ok() && response.status() !== 204 ? (await response.json()).status : null;
  }).toBe('DONE');
  const link = await (await request.get(`/api/v1/requests/${id}/handoff`, { headers: employee })).json();
  expect(link.targetStatus).toBe('PENDING');

  await loginWithRealApi(page, 'it');
  await page.goto(`/workflow-board/${target.definitionId}`);
  const row = page.getByRole('listitem').filter({ hasText: title });
  await row.getByRole('link', { name: 'Mở nhiệm vụ' }).click();
  await expect(page.getByRole('button', { name: 'Hoàn thành giai đoạn' })).toBeDisabled();
  await completeRealWorkItem(page, 'Giao thiết bị');
  await page.getByLabel('Đã kiểm tra').check();
  await page.getByLabel('Kết quả bàn giao').fill('Đã giao cho người yêu cầu');
  await page.getByRole('button', { name: 'Hoàn thành giai đoạn' }).click();
  await expect(page).toHaveURL(new RegExp(`/workflow-board/${target.definitionId}$`));
  await page.getByRole('button', { name: /Đăng xuất/i }).click();
  await loginWithRealApi(page, 'employee');
  await page.goto(`/my-requests/${id}`);
  await page.getByRole('link', { name: 'Xem nhiệm vụ Workflow' }).click();
  await expect(page).toHaveURL(new RegExp(`/my-requests/${link.targetRequestId}$`));
  await expect(page.getByText('Đã giao cho người yêu cầu', { exact: true })).toBeVisible();
});

test('@real-api Quản trị viên xuất bản mẫu Request và ánh xạ bàn giao trong BPM', async ({ page, request }) => {
  test.skip(!getRealCredentials('admin') || !getRealCredentials('it'), 'Cần tài khoản kiểm thử API thật.');
  const admin = await getRealApiHeaders(request, 'admin');
  const it = await getRealApiHeaders(request, 'it');
  const itId = (await (await request.get('/api/v1/me', { headers: it })).json()).id;
  const targetName = `Workflow nhận dữ liệu ${randomUUID()}`;
  const target = await publishTemplate(request, admin, {
    kind: 'WORKFLOW', name: targetName, assigneeId: itId, fieldKey: 'equipment',
  });

  await loginWithRealApi(page, 'admin');
  await page.goto('/bpm');
  await page.getByLabel('Mã mẫu').fill(`BPM-UI-${randomUUID()}`);
  await page.getByLabel('Tên mẫu').fill('Đề xuất thiết bị qua BPM');
  await page.getByRole('button', { name: 'Tạo mẫu', exact: true }).click();
  await page.getByRole('button', { name: 'Tạo bản nháp V2' }).click();
  await page.getByRole('button', { name: 'Thêm trường' }).click();
  await page.getByLabel('Nhãn', { exact: true }).fill('Tên thiết bị');
  await page.getByLabel('Mã trường').fill('item');
  await page.getByRole('checkbox', { name: 'Bắt buộc' }).check();
  await page.getByLabel('Mẫu Workflow nhận nhiệm vụ').selectOption(target.versionId);
  await page.getByLabel('Thiết bị (bắt buộc)', { exact: true }).selectOption('item');
  await page.getByRole('button', { name: 'Lưu bản nháp' }).click();
  const publication = page.waitForResponse((response) => response.url().endsWith('/publish'));
  await page.getByRole('button', { name: 'Xuất bản', exact: true }).click();
  expect((await publication).status()).toBe(200);
  const definition = await request.get(`/api/v1/workflows/${page.url().split('/').at(-1)}`, { headers: admin });
  expect((await definition.json()).versions[0]).toMatchObject({
    status: 'PUBLISHED', handoff: { targetVersionId: target.versionId, fieldMapping: { equipment: 'item' } },
  });
});

test('@real-api Request V2 áp dụng đúng ba chế độ duyệt', async ({ request }) => {
  const actors = ['admin', 'employee', 'manager', 'finance'] as const;
  test.skip(actors.some((actor) => !getRealCredentials(actor)), 'Cần tài khoản kiểm thử API thật.');
  const admin = await getRealApiHeaders(request, 'admin');
  const employee = await getRealApiHeaders(request, 'employee');
  const manager = await getRealApiHeaders(request, 'manager');
  const finance = await getRealApiHeaders(request, 'finance');
  const idOf = async (headers: Headers) => (await (await request.get('/api/v1/me', { headers })).json()).id;
  const approverIds = [await idOf(manager), await idOf(finance)];
  const command = (headers: Headers) => ({ ...headers, 'Idempotency-Key': randomUUID() });

  for (const mode of ['SEQUENTIAL', 'ALL', 'ANY'] as const) {
    const template = await publishTemplate(request, admin, {
      kind: 'REQUEST', name: `Khối duyệt ${mode}`, fieldKey: 'item', assigneeId: approverIds[0],
      approvalMode: mode, approverIds,
    });
    const created = await request.post('/api/v1/requests', {
      headers: command(employee), data: { workflowVersionId: template.versionId, title: `Kiểm tra ${mode}` },
    });
    expect(created.status()).toBe(201);
    const { id, requestVersion, editVersion } = await created.json();
    const edit = await request.patch(`/api/v1/requests/${id}/draft`, {
      headers: employee, data: { requestVersion, editVersion, formData: { item: 'Màn hình' } },
    });
    expect(edit.status()).toBe(200);
    const saved = await edit.json();
    expect((await request.post(`/api/v1/requests/${id}/submit`, {
      headers: command(employee), data: { requestVersion: saved.requestVersion, editVersion: saved.editVersion },
    })).status()).toBe(200);

    const financeCanAct = async () => {
      const inbox = await request.get('/api/v1/tasks?scope=mine&page=0&size=100', { headers: finance });
      expect(inbox.status()).toBe(200);
      const { items } = await inbox.json();
      return items.some((item: { requestId: string }) => item.requestId === id);
    };
    const statusOf = async () => (await (await request.get(`/api/v1/requests/${id}`, { headers: employee })).json()).status;
    const approve = async (headers: Headers) => {
      const task = await getAssignedTask(request, headers, id);
      expect((await request.post(`/api/v1/tasks/${task.id}/decisions`, {
        headers: command(headers), data: { action: 'APPROVE', taskVersion: task.taskVersion,
          requestVersion: task.requestVersion, revisionId: task.revisionId },
      })).status()).toBe(200);
    };

    expect(await financeCanAct()).toBe(mode !== 'SEQUENTIAL');
    // The second approver can act first in parallel modes.
    await approve(mode === 'SEQUENTIAL' ? manager : finance);
    expect(await statusOf()).toBe(mode === 'ANY' ? 'APPROVED' : 'PENDING');
    if (mode === 'SEQUENTIAL') await approve(finance);
    if (mode === 'ALL') await approve(manager);
    expect(await statusOf()).toBe('APPROVED');
    expect(await financeCanAct()).toBe(false);
  }
});
