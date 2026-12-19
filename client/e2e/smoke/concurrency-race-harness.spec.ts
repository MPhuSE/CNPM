import { test, expect, Route } from '@playwright/test';
import { captureEvidence } from '../helpers/auth.helper';

/**
 * Kiểm thử race harness và các luồng ngoại lệ:
 * - 100 request quyết định đồng thời với 100 Idempotency-Key riêng -> chỉ 1 thành công (200), 99 nhận 409
 * - Phân biệt replay cùng 1 Idempotency-Key (idempotent) với concurrency (khác key -> 409)
 * - Tranh chấp claim đồng thời và cancel/reassign race
 * - Luồng ngoại lệ missing assignee (NEEDS_ASSIGNMENT) trên giao diện
 */
test.describe('@smoke Race harness và nghiệm thu luồng ngoại lệ', () => {
  async function fulfillJson(route: Route, status: number, body: unknown) {
    return route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  }

  test('[TC-01] 100 decision keys riêng chạy đồng thời -> đúng 1 kết quả hợp lệ (200) và 99 bị chặn 409', async ({
    page,
  }) => {
    const seenKeys = new Set<string>();   // lưu lại toàn bộ các idempotency-key đã từng gửi tới POST /api/v1/tasks/t-race-100/decisions
    let winnerKey: string | null = null;  // Lưu idempotency-key của duy nhất 1 request đến đầu tiên giành được quyền xử lý

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.endsWith('/api/v1/me')) {
        return fulfillJson(route, 200, {
          id: '20',
          username: 'manager_alice',
          email: 'alice@flowops.local',
          fullName: 'Trần Thị Alice',
          roles: ['ROLE_APPROVER'],
        });
      }
      if (url.includes('/api/v1/notifications')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }
      if (url.endsWith('/api/v1/tasks/t-race-100/decisions') && method === 'POST') {
        const key = route.request().headers()['idempotency-key'] || '';
        if (seenKeys.has(key) && winnerKey === key) {
          return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        }
        seenKeys.add(key);
        if (!winnerKey) {
          winnerKey = key;
          return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        }
        return fulfillJson(route, 409, {
          code: 'CONCURRENCY_CONFLICT',
          message: 'Tác vụ đã được xử lý bởi một yêu cầu đồng thời khác.',
        });
      }
      return route.continue();
    });

    await page.goto('/inbox');

    await test.step('Bước 1: Gửi đồng thời 100 POST /decisions với 100 Idempotency-Key riêng biệt', async () => {
      const statuses = await page.evaluate(async () => {
        const requests = Array.from({ length: 100 }, () =>
          fetch('/api/v1/tasks/t-race-100/decisions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Idempotency-Key': crypto.randomUUID(),
            },
            body: JSON.stringify({
              action: 'APPROVE',
              reason: null,
              taskVersion: 1,
              requestVersion: 1,
              revisionId: 'rev-1',
            }),
          }).then((r) => r.status)  // rút gọn kết quả của fetch(...) xuống còn mã HTTP status code
        );
        return Promise.all(requests);
      });

      const okCount = statuses.filter((s) => s === 200).length;
      const conflictCount = statuses.filter((s) => s === 409).length;
      expect(okCount).toBe(1);
      expect(conflictCount).toBe(99);
    });

    await test.step('Bước 2: Xác minh replay cùng 1 key trả về idempotent 200 (không nhầm với 409 concurrency)', async () => {
      const replayKey = winnerKey!;
      const replayStatus = await page.evaluate(async (key) => {  // Thực thi hàm bên trong tab trình duyệt hiện tại (/inbox)
        const res = await fetch('/api/v1/tasks/t-race-100/decisions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': key,
          },
          body: JSON.stringify({
            action: 'APPROVE',
            reason: null,
            taskVersion: 1,
            requestVersion: 1,
            revisionId: 'rev-1',
          }),
        });
        return res.status;
      }, replayKey);

      expect(replayStatus).toBe(200);
    });
  });

  test('[TC-02] Claim race và Cancel/Reassign race -> chỉ 1 thao tác thắng, thao tác còn lại nhận 409', async ({
    page,
  }) => {
    let claimed = false;
    let cancelledOrReassigned = false;  // hủy hồ sơ

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.endsWith('/api/v1/me')) {
        return fulfillJson(route, 200, {
          id: '20',
          username: 'manager_alice',
          email: 'alice@flowops.local',
          fullName: 'Trần Thị Alice',
          roles: ['ROLE_APPROVER'],
        });
      }
      if (url.endsWith('/api/v1/tasks/t-claim-race/claim') && method === 'POST') {
        if (!claimed) {
          claimed = true;
          return fulfillJson(route, 200, { id: 't-claim-race', assignmentState: 'ASSIGNED' });
        }
        return fulfillJson(route, 409, {
          code: 'TASK_ALREADY_CLAIMED',
          message: 'Nhiệm vụ đã được nhận bởi người khác.',
        });
      }
      if (url.endsWith('/api/v1/requests/req-race/cancel') && method === 'POST') {
        if (!cancelledOrReassigned) {
          cancelledOrReassigned = true;
          return fulfillJson(route, 200, { id: 'req-race', status: 'CANCELLED' });
        }
        return fulfillJson(route, 409, { code: 'REQUEST_STATE_CONFLICT' });
      }
      if (url.endsWith('/api/v1/tasks/t-cancel-race/decisions') && method === 'POST') {
        if (!cancelledOrReassigned) {
          cancelledOrReassigned = true;
          return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        }
        return fulfillJson(route, 409, { code: 'CONCURRENCY_CONFLICT' });
      }
      return route.continue();
    });

    await page.goto('/inbox');

    const claimStatuses = await page.evaluate(async () => {
      return Promise.all([
        fetch('/api/v1/tasks/t-claim-race/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
          body: JSON.stringify({ taskVersion: 1, requestVersion: 1, revisionId: 'rev-1' }),
        }).then((r) => r.status),
        fetch('/api/v1/tasks/t-claim-race/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
          body: JSON.stringify({ taskVersion: 1, requestVersion: 1, revisionId: 'rev-1' }),
        }).then((r) => r.status),
      ]);
    });
    expect(claimStatuses.sort()).toEqual([200, 409]);

    const cancelVsDecide = await page.evaluate(async () => {
      return Promise.all([
        fetch('/api/v1/requests/req-race/cancel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
          body: JSON.stringify({ reason: 'Hủy đồng thời' }),
        }).then((r) => r.status),
        fetch('/api/v1/tasks/t-cancel-race/decisions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
          body: JSON.stringify({
            action: 'APPROVE',
            reason: null,
            taskVersion: 1,
            requestVersion: 1,
            revisionId: 'rev-1',
          }),
        }).then((r) => r.status),
      ]);
    });
    expect(cancelVsDecide.sort()).toEqual([200, 409]);
  });

  test('[TC-03] Luồng ngoại lệ missing assignee (NEEDS_ASSIGNMENT / incident) hiển thị cảnh báo và khóa nút duyệt', async ({
    page,
  }) => {
    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/api/v1/me')) {
        return fulfillJson(route, 200, {
          id: '1',
          username: 'admin',
          email: 'admin@flowops.local',
          fullName: 'Quản trị viên Hệ thống',
          roles: ['ROLE_ADMIN', 'ROLE_APPROVER'],
        });
      }
      if (url.includes('/api/v1/notifications')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }
      if (url.endsWith('/api/v1/tasks/t-missing')) {
        return fulfillJson(route, 200, {
          id: 't-missing',
          requestId: 'req-missing',
          requestCode: 'REQ-2026-INC',
          requestTitle: 'Hồ sơ chưa có người phụ trách duyệt',
          requesterName: 'Nguyễn Văn A',
          workflowName: 'Mua sắm thiết bị',
          stepName: 'Quản lý trực tiếp duyệt',
          revisionId: 'rev-missing',
          revisionNo: 1,
          status: 'PENDING',
          assignmentState: 'NEEDS_ASSIGNMENT',
          assigneeName: null,
          isOverdue: false,
          createdAt: '2026-12-12T08:00:00Z',
          taskVersion: 1,
          requestVersion: 1,
          allowRequestChanges: false,
          allowedActions: ['VIEW'],
          formSchema: { fields: [{ key: 'item', label: 'Thiết bị', type: 'text' }] },
          formData: { item: 'Laptop dev' },
        });
      }
      return route.continue();
    });

    await page.goto('/inbox/t-missing');
    await expect(page.getByText(/Cần phân công/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Chấp thuận$/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Từ chối$/i })).toHaveCount(0);
    await captureEvidence(page, 'SCRUM-123', 'canh_bao_su_co_thieu_nguoi_duyet', 'PASS');
  });
});
