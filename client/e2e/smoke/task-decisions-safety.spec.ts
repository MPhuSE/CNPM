import { test, expect, Route } from '@playwright/test';
import { captureEvidence } from '../helpers/auth.helper';

/**
 * Kiểm thử giao diện ra quyết định trên tác vụ phê duyệt (Chấp thuận, Từ chối, Yêu cầu bổ sung):
 * kiểm tra version/revision, ràng buộc lý do, chống double-click, retry giữ Idempotency-Key, xử lý 409 Conflict và lỗi 403/404.
 */
test.describe('@smoke Hộp thư duyệt — Phê duyệt, từ chối và yêu cầu bổ sung', () => {
  const managerUser = {
    id: '20',
    username: 'manager_alice',
    email: 'alice@flowops.local',
    fullName: 'Trần Thị Alice (Trưởng phòng)',
    roles: ['ROLE_APPROVER'],
  };

  async function fulfillJson(route: Route, status: number, body: unknown) {
    return route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body),
    });
  }

  test('[TC-01] Đúng revision/version, định dạng VND lớn và chặn REQUEST_CHANGES khi allowRequestChanges=false', async ({ page  }) => {
    let submittedDecisionBody: Record<string, unknown> | null = null;  // lưu lại JSON payload mà frontend gửi lên POST /api/v1/tasks/t-101/decisions
    let submittedIdempotencyKey = '';                                  // lưu giá trị header idempotency-key gửi kèm request quyết định
    let unreadCalls = 0;                                               // đếm số lần gọi /api/v1/notifications/unread-count

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.endsWith('/api/v1/me')) {
        return fulfillJson(route, 200, managerUser);
      }

      if (url.includes('/api/v1/notifications/unread-count')) {
        unreadCalls += 1;
        return fulfillJson(route, 200, { unreadCount: unreadCalls === 1 ? 2 : 1 });
      }

      if (url.includes('/api/v1/notifications')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }

      if (url.endsWith('/api/v1/tasks/t-101') && method === 'GET') {
        return fulfillJson(route, 200, {
          id: 't-101',
          requestId: 'req-101',
          requestCode: 'REQ-2026-101',
          requestTitle: 'Mua sắm cụm server AI phục vụ huấn luyện',
          requesterName: 'Nguyễn Văn Nhân Viên',
          workflowName: 'Mua sắm thiết bị',
          stepName: 'Ban Tài chính duyệt',
          revisionId: 'rev-101',
          revisionNo: 2,
          status: 'PENDING',
          assignmentState: 'ASSIGNED',
          assigneeName: managerUser.fullName,
          dueAt: '2026-12-20T10:00:00Z',
          isOverdue: false,
          createdAt: '2026-12-10T08:00:00Z',
          taskVersion: 5,
          requestVersion: 9,
          allowRequestChanges: false,
          allowedActions: ['APPROVE', 'REJECT', 'REQUEST_CHANGES'],
          formSchema: {
            fields: [
              { key: 'item', label: 'Thiết bị yêu cầu', type: 'text', required: true },
              { key: 'amount', label: 'Tổng chi phí dự kiến', type: 'vnd', required: true },
            ],
          },
          formData: {
            item: 'Cụm máy chủ GPU H100',
            amount: '1234567890123',
          },
        });
      }

      if (url.endsWith('/api/v1/tasks/t-101/decisions') && method === 'POST') {
        submittedDecisionBody = JSON.parse(route.request().postData() || '{}');
        submittedIdempotencyKey = route.request().headers()['idempotency-key'] || '';
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      }

      if (url.includes('/api/v1/tasks?') && method === 'GET') {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }

      if (url.includes('/api/v1/requests')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }

      return route.continue();
    });

    await test.step('Bước 1: Mở chi tiết tác vụ với allowRequestChanges=false và kiểm tra VND lớn', async () => {
      await page.goto('/inbox/t-101');
      await expect(page.getByRole('heading', { name: /Mua sắm cụm server AI/i })).toBeVisible();
      await expect(page.getByText(/Revision #2.*taskVersion 5.*requestVersion 9/)).toBeVisible();
      await expect(page.getByText(/1\.234\.567\.890\.123/)).toBeVisible();
    });

    await test.step('Bước 2: Xác minh nút Yêu cầu bổ sung bị ẩn dù allowedActions có chứa token cũ', async () => {
      await expect(page.getByRole('button', { name: /^Chấp thuận$/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Từ chối$/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /Yêu cầu bổ sung/i })).toHaveCount(0);
    });

    await test.step('Bước 3: Bấm Chấp thuận -> gửi đúng taskVersion, requestVersion, revisionId và Idempotency-Key', async () => {
      await page.getByRole('button', { name: /^Chấp thuận$/i }).click();
      await expect(page.getByText('Xác nhận chấp thuận')).toBeVisible();
      await page.getByRole('button', { name: /^Xác nhận$/i }).click();
      await expect(page).toHaveURL(/.*\/inbox$/);

      expect(submittedDecisionBody).toEqual({
        action: 'APPROVE',
        reason: null,
        taskVersion: 5,
        requestVersion: 9,
        revisionId: 'rev-101',
      });
      expect(submittedIdempotencyKey.length).toBeGreaterThan(10);
    });

    await test.step('Bước 4: Chụp ảnh bằng chứng nghiệm thu', async () => {
      await captureEvidence(page, 'SCRUM-121', 'chan_yeu_cau_bo_sung_khi_khong_cho_phep', 'PASS');
    });
  });

  test('[TC-02] Reason bắt buộc cho Return/Reject, double-click không trùng và retry sau timeout giữ nguyên Idempotency-Key + invalidate cache', async ({
    page,
  }) => {
    const decisionKeys: string[] = [];   // Mảng lưu lại header idempotency-key của mỗi lần frontend gọi POST /api/v1/tasks/t-102/decisions
    let decisionCalls = 0;               // Đếm tổng số lần gọi POST .../decisions
    let inboxFetchesAfterDecision = 0;   // Đếm số lần frontend gọi lại GET /api/v1/tasks?... sau khi decisionDone === true
    let unreadFetchesAfterDecision = 0;  // Đếm số lần frontend gọi lại các API /api/v1/notifications... sau khi decisionDone === true
    let decisionDone = false;            // đánh dấu mốc quyết định đã gửi thành công chưa

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.endsWith('/api/v1/me')) {
        return fulfillJson(route, 200, managerUser);
      }

      if (url.includes('/api/v1/notifications') && decisionDone) {
        unreadFetchesAfterDecision += 1;
      }

      if (url.includes('/api/v1/notifications/unread-count')) {
        return fulfillJson(route, 200, { unreadCount: decisionDone ? 0 : 1 });
      }

      if (url.includes('/api/v1/notifications')) {
        return fulfillJson(route, 200, { items: [], total: decisionDone ? 0 : 1 });
      }

      if (url.endsWith('/api/v1/tasks/t-102') && method === 'GET') {
        return fulfillJson(route, 200, {
          id: 't-102',
          requestId: 'req-102',
          requestCode: 'REQ-2026-102',
          requestTitle: 'Hoàn ứng chi phí công tác Đà Nẵng',
          requesterName: 'Lê Văn B',
          workflowName: 'Hoàn ứng chi phí',
          stepName: 'Quản lý trực tiếp duyệt',
          revisionId: 'rev-102',
          revisionNo: 1,
          status: 'PENDING',
          assignmentState: 'ASSIGNED',
          assigneeName: managerUser.fullName,
          isOverdue: false,
          createdAt: '2026-12-10T09:00:00Z',
          taskVersion: 2,
          requestVersion: 3,
          allowRequestChanges: true,
          allowedActions: ['APPROVE', 'REJECT', 'REQUEST_CHANGES'],
          formSchema: {
            fields: [{ key: 'purpose', label: 'Mục đích chi', type: 'text', required: true }],
          },
          formData: { purpose: 'Vé máy bay và khách sạn hội thảo' },
        });
      }

      if (url.endsWith('/api/v1/tasks/t-102/decisions') && method === 'POST') {
        decisionCalls += 1;
        decisionKeys.push(route.request().headers()['idempotency-key'] || '');
        if (decisionCalls === 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          return fulfillJson(route, 503, {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Máy chủ tạm quá tải',
          });
        }
        decisionDone = true;
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      }

      if (url.includes('/api/v1/tasks?') && method === 'GET') {
        if (decisionDone) inboxFetchesAfterDecision += 1;
        return fulfillJson(route, 200, { items: [], total: 0 });
      }

      if (url.includes('/api/v1/requests')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }

      return route.continue();
    });

    await test.step('Bước 1: Mở chi tiết nhiệm vụ và chọn Yêu cầu bổ sung', async () => {
      await page.goto('/inbox/t-102');
      await page.getByRole('button', { name: /Yêu cầu bổ sung/i }).click();
      await expect(page.getByText('Yêu cầu bổ sung thông tin')).toBeVisible();
    });

    await test.step('Bước 2: Nhập khoảng trắng -> giữ nút Xác nhận bị khóa và báo lỗi inline', async () => {
      const reasonInput = page.getByPlaceholder('Nhập lý do...');
      await reasonInput.fill('   ');
      await reasonInput.blur();
      await expect(page.getByText(/không được chỉ chứa khoảng trắng/i)).toBeVisible();
      await expect(page.getByRole('button', { name: /^Xác nhận$/i })).toBeDisabled();
      expect(decisionCalls).toBe(0);
    });

    await test.step('Bước 3: Nhập lý do hợp lệ, double-click Xác nhận -> chỉ gửi 1 request dù đang pending', async () => {
      await page.getByPlaceholder('Nhập lý do...').fill('Thiếu hóa đơn GTGT bản PDF');
      const confirmBtn = page.getByRole('button', { name: /^Xác nhận$/i });
      await expect(confirmBtn).toBeEnabled();
      await confirmBtn.dblclick();
      await expect(page.getByRole('button', { name: /Thử lại an toàn/i })).toBeVisible();
      expect(decisionCalls).toBe(1);
    });

    await test.step('Bước 4: Chụp ảnh trạng thái lỗi transient trước khi bấm Thử lại an toàn', async () => {
      await captureEvidence(page, 'SCRUM-121', 'thu_lai_sau_timeout_giu_nguyen_idempotency_key', 'PASS');
    });

    await test.step('Bước 5: Bấm Thử lại an toàn -> giữ nguyên Idempotency-Key và invalidate inbox/notifications', async () => {
      await page.getByRole('button', { name: /Thử lại an toàn/i }).click();
      await expect(page).toHaveURL(/.*\/inbox$/);
      expect(decisionCalls).toBe(2);
      expect(decisionKeys[0]).toBe(decisionKeys[1]);
      await expect.poll(() => inboxFetchesAfterDecision).toBeGreaterThan(0);
      await expect.poll(() => unreadFetchesAfterDecision).toBeGreaterThan(0);
    });
  });

  test('[TC-03] 409 Conflict không tự retry payload cũ, tải lại nhiệm vụ và giữ lý do để xác nhận lại', async ({
    page,
  }) => {
    let taskDetailVersion: 3 | 4 = 3;                         // Lưu phiên bản hiện tại của nhiệm vụ t-103 trên server giả lập
    const sentPayloads: Array<Record<string, unknown>> = [];  // Mảng lưu lại toàn bộ JSON body của các lần frontend gọi POST /api/v1/tasks/t-103/decisions
    const sentKeys: string[] = [];                            // Mảng lưu lại header idempotency-key của từng lần gọi POST .../decisions

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.endsWith('/api/v1/me')) {
        return fulfillJson(route, 200, managerUser);
      }
      if (url.includes('/api/v1/notifications/unread-count')) {
        return fulfillJson(route, 200, { unreadCount: 1 });
      }
      if (url.includes('/api/v1/notifications')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }

      if (url.endsWith('/api/v1/tasks/t-103') && method === 'GET') {
        return fulfillJson(route, 200, {
          id: 't-103',
          requestId: 'req-103',
          requestCode: 'REQ-2026-103',
          requestTitle: 'Cấp quyền truy cập kho dữ liệu sản xuất',
          requesterName: 'Phạm Minh C',
          workflowName: 'Cấp quyền hệ thống',
          stepName: 'Trưởng bộ phận duyệt',
          revisionId: taskDetailVersion === 3 ? 'rev-old' : 'rev-new',
          revisionNo: taskDetailVersion === 3 ? 1 : 2,
          status: 'PENDING',
          assignmentState: 'ASSIGNED',
          assigneeName: managerUser.fullName,
          isOverdue: false,
          createdAt: '2026-12-10T10:00:00Z',
          taskVersion: taskDetailVersion,
          requestVersion: taskDetailVersion === 3 ? 4 : 5,
          allowRequestChanges: true,
          allowedActions: ['APPROVE', 'REJECT', 'REQUEST_CHANGES'],
          formSchema: { fields: [{ key: 'system', label: 'Hệ thống', type: 'text' }] },
          formData: { system: 'Data Warehouse Prod' },
        });
      }

      if (url.endsWith('/api/v1/tasks/t-103/decisions') && method === 'POST') {
        const body = JSON.parse(route.request().postData() || '{}') as Record<string, unknown>;
        sentPayloads.push(body);
        sentKeys.push(route.request().headers()['idempotency-key'] || '');

        if (body.taskVersion === 3) {
          return fulfillJson(route, 409, {
            code: 'CONCURRENCY_CONFLICT',
            message: 'Nhiệm vụ vừa có cập nhật phiên bản mới trên máy chủ.',
          });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      }

      if (url.includes('/api/v1/tasks?') && method === 'GET') {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }
      if (url.includes('/api/v1/requests')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }

      return route.continue();
    });

    await test.step('Bước 1: Mở tác vụ và gửi quyết định Từ chối với version cũ', async () => {
      await page.goto('/inbox/t-103');
      await page.getByRole('button', { name: /^Từ chối$/i }).click();
      await page.getByPlaceholder('Nhập lý do...').fill('Chưa có phê duyệt an toàn thông tin');
      await page.getByRole('button', { name: /^Xác nhận$/i }).click();
    });

    await test.step('Bước 2: Nhận 409 -> đóng modal, hiển thị cảnh báo và KHÔNG tự retry payload cũ', async () => {
      await expect(page.getByText('Xung đột dữ liệu (409)')).toBeVisible();
      await expect(page.getByRole('button', { name: /Tải lại nhiệm vụ/i })).toBeVisible();
      await page.waitForTimeout(300);
      expect(sentPayloads).toHaveLength(1);
      await captureEvidence(page, 'SCRUM-121', 'xu_ly_xung_dot_409_khong_tu_gui_lai', 'PASS');
    });

    await test.step('Bước 3: Bấm Tải lại nhiệm vụ -> cập nhật taskVersion 4 và giữ nguyên lý do để xác nhận lại', async () => {
      taskDetailVersion = 4;
      await page.getByRole('button', { name: /Tải lại nhiệm vụ/i }).click();
      await expect(page.getByText(/Đã cập nhật taskVersion 4, requestVersion 5/)).toBeVisible();
      await page.getByRole('button', { name: /Mở lại với lý do đã nhập/i }).click();

      const reasonInput = page.getByPlaceholder('Nhập lý do...');
      await expect(reasonInput).toHaveValue('Chưa có phê duyệt an toàn thông tin');
      await page.getByRole('button', { name: /^Xác nhận$/i }).click();
      await expect(page).toHaveURL(/.*\/inbox$/);

      expect(sentPayloads).toHaveLength(2);
      expect(sentPayloads[1]).toEqual({
        action: 'REJECT',
        reason: 'Chưa có phê duyệt an toàn thông tin',
        taskVersion: 4,
        requestVersion: 5,
        revisionId: 'rev-new',
      });
      expect(sentKeys[0]).not.toBe(sentKeys[1]);
    });
  });

  test('[TC-04] Phân biệt lỗi tải 403 Không có quyền và 404 Không tìm thấy nhiệm vụ', async ({
    page,
  }) => {
    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/api/v1/me')) {
        return fulfillJson(route, 200, managerUser);
      }
      if (url.includes('/api/v1/notifications')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }
      if (url.endsWith('/api/v1/tasks/t-403')) {
        return fulfillJson(route, 403, {
          code: 'ACCESS_DENIED',
          message: 'Bạn không thuộc phạm vi xử lý của nhiệm vụ này.',
        });
      }
      if (url.endsWith('/api/v1/tasks/t-404')) {
        return fulfillJson(route, 404, {
          code: 'NOT_FOUND',
          message: 'Không tìm thấy nhiệm vụ yêu cầu.',
        });
      }
      return route.continue();
    });

    await test.step('Bước 1: Kiểm tra trạng thái 403 No Access', async () => {
      await page.goto('/inbox/t-403');
      await expect(page.getByRole('heading', { name: 'Không có quyền truy cập nhiệm vụ' })).toBeVisible();
      await captureEvidence(page, 'SCRUM-121', 'phan_biet_loi_403_khong_co_quyen', 'PASS');
    });

    await test.step('Bước 2: Kiểm tra trạng thái 404 Not Found', async () => {
      await page.goto('/inbox/t-404');
      await expect(page.getByRole('heading', { name: 'Không tìm thấy nhiệm vụ' })).toBeVisible();
    });
  });
});
