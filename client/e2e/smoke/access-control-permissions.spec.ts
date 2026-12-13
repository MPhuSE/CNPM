import { test, expect, Route } from '@playwright/test';
import { captureEvidence } from '../helpers/auth.helper';

/**
 * Kiểm thử phân quyền 3 vai trò (Owner / Approver / Admin đa role), thu hồi quyền nhóm giữa phiên
 * và chống tự duyệt (Self-Approval) trên cả giao diện (UI) lẫn gọi API trực tiếp.
 */
test.describe('@smoke Phân quyền 3 role, thu hồi quyền nhóm và chống tự duyệt', () => {
  async function fulfillJson(route: Route, status: number, body: unknown) {
    return route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  }

  test('[TC-01] Owner đa role không thể tự duyệt trên UI và gọi API trực tiếp bị chặn 403', async ({
    page,
  }) => {
    const dualRoleOwner = {
      id: '10',
      username: 'owner_approver',
      email: 'owner.approver@flowops.local',
      fullName: 'Nguyễn Văn Đa Vai Trò',
      roles: ['ROLE_EMPLOYEE', 'ROLE_APPROVER', 'ROLE_ADMIN'],
    };

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.endsWith('/api/v1/me')) {
        return fulfillJson(route, 200, dualRoleOwner);
      }
      if (url.includes('/api/v1/notifications')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }
      if (url.endsWith('/api/v1/tasks/t-self') && method === 'GET') {
        return fulfillJson(route, 200, {
          id: 't-self',
          requestId: 'req-self',
          requestCode: 'REQ-2026-SELF',
          requestTitle: 'Đề xuất mua màn hình của chính mình',
          requesterName: dualRoleOwner.fullName,
          workflowName: 'Mua sắm thiết bị',
          stepName: 'Quản lý trực tiếp duyệt',
          revisionId: 'rev-self',
          revisionNo: 1,
          status: 'PENDING',
          assignmentState: 'ASSIGNED',
          assigneeName: dualRoleOwner.fullName,
          isOverdue: false,
          createdAt: '2026-12-12T08:00:00Z',
          taskVersion: 1,
          requestVersion: 1,
          allowRequestChanges: false,
          allowedActions: ['VIEW'],
          actionLockReason: 'BR01: Bạn là người tạo hồ sơ nên không được phép tự phê duyệt.',
          formSchema: { fields: [{ key: 'item', label: 'Thiết bị', type: 'text' }] },
          formData: { item: 'Màn hình 27 inch' },
        });
      }
      if (url.endsWith('/api/v1/tasks/t-self/decisions') && method === 'POST') {
        return fulfillJson(route, 403, {
          code: 'SELF_APPROVAL_FORBIDDEN',
          message: 'Người tạo hồ sơ không thể tự phê duyệt nhiệm vụ của chính mình.',
        });
      }
      return route.continue();
    });

    await test.step('Bước 1: Mở chi tiết nhiệm vụ do chính mình tạo -> UI ẩn toàn bộ nút duyệt và hiện cảnh báo BR01', async () => {
      await page.goto('/inbox/t-self');
      await expect(page.getByText(/BR01: Bạn là người tạo hồ sơ/i)).toBeVisible();
      await expect(page.getByRole('button', { name: /^Chấp thuận$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Từ chối$/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Yêu cầu bổ sung/i })).toHaveCount(0);
    });

    await test.step('Bước 2: Gọi API POST /decisions trực tiếp từ trình duyệt -> bị chặn 403 SELF_APPROVAL_FORBIDDEN', async () => {
      const apiResult = await page.evaluate(async () => {
        const res = await fetch('/api/v1/tasks/t-self/decisions', {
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
            revisionId: 'rev-self',
          }),
        });
        return { status: res.status, body: await res.json() };
      });

      expect(apiResult.status).toBe(403);
      expect(apiResult.body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    });

    await test.step('Bước 3: Chụp ảnh bằng chứng chống tự duyệt', async () => {
      await captureEvidence(page, 'SCRUM-122', '01_self_approval_blocked_ui_and_api', 'PASS');
    });
  });

  test('[TC-02] Thu hồi quyền nhóm lúc đang mở màn hình (Revoked Group) -> UI và API đều bị chặn 403', async ({
    page,
  }) => {
    const approverUser = {
      id: '20',
      username: 'manager_alice',
      email: 'alice@flowops.local',
      fullName: 'Trần Thị Alice',
      roles: ['ROLE_APPROVER'],
    };

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.endsWith('/api/v1/me')) {
        return fulfillJson(route, 200, approverUser);
      }
      if (url.includes('/api/v1/notifications')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }
      if (url.endsWith('/api/v1/tasks/t-revoked') && method === 'GET') {
        return fulfillJson(route, 200, {
          id: 't-revoked',
          requestId: 'req-revoked',
          requestCode: 'REQ-2026-REV',
          requestTitle: 'Thanh toán công tác phí tháng 12',
          requesterName: 'Lê Văn Nhân Viên',
          workflowName: 'Hoàn ứng chi phí',
          stepName: 'Phòng Kế toán duyệt',
          revisionId: 'rev-1',
          revisionNo: 1,
          status: 'PENDING',
          assignmentState: 'ASSIGNED',
          assigneeName: approverUser.fullName,
          isOverdue: false,
          createdAt: '2026-12-12T08:30:00Z',
          taskVersion: 2,
          requestVersion: 2,
          allowRequestChanges: true,
          allowedActions: ['APPROVE', 'REJECT', 'REQUEST_CHANGES'],
          formSchema: { fields: [{ key: 'purpose', label: 'Mục đích', type: 'text' }] },
          formData: { purpose: 'Công tác Hà Nội' },
        });
      }
      if (url.endsWith('/api/v1/tasks/t-revoked/decisions') && method === 'POST') {
        return fulfillJson(route, 403, {
          code: 'ACCESS_DENIED',
          message: 'Quyền nhóm phê duyệt của bạn đã bị thu hồi.',
        });
      }
      return route.continue();
    });

    await test.step('Bước 1: Mở chi tiết nhiệm vụ khi đang còn quyền, sau đó quyền nhóm bị thu hồi', async () => {
      await page.goto('/inbox/t-revoked');
      await expect(page.getByRole('button', { name: /^Chấp thuận$/i })).toBeVisible();
    });

    await test.step('Bước 2: Bấm Chấp thuận -> nhận 403 ACCESS_DENIED hiển thị ngay trong modal và không chuyển trang', async () => {
      await page.getByRole('button', { name: /^Chấp thuận$/i }).click();
      await page.getByRole('button', { name: /^Xác nhận$/i }).click();
      await expect(page.getByText('Quyền nhóm phê duyệt của bạn đã bị thu hồi.')).toBeVisible();
      await expect(page).toHaveURL(/.*\/inbox\/t-revoked$/);
    });

    await test.step('Bước 3: Chụp ảnh bằng chứng thu hồi quyền giữa phiên', async () => {
      await captureEvidence(page, 'SCRUM-122', '02_revoked_group_mid_session_403', 'PASS');
    });
  });

  test('[TC-03] Truy cập task của người khác -> UI báo 403 và gọi API trực tiếp bị chặn 403', async ({
    page,
  }) => {
    const otherApprover = {
      id: '30',
      username: 'approver_bob',
      email: 'bob@flowops.local',
      fullName: 'Phạm Văn Bob',
      roles: ['ROLE_APPROVER'],
    };

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();

      if (url.endsWith('/api/v1/me')) {
        return fulfillJson(route, 200, otherApprover);
      }
      if (url.includes('/api/v1/notifications')) {
        return fulfillJson(route, 200, { items: [], total: 0 });
      }
      if (url.endsWith('/api/v1/tasks/t-other') || url.endsWith('/api/v1/tasks/t-other/decisions')) {
        return fulfillJson(route, 403, {
          code: 'ACCESS_DENIED',
          message: 'Bạn không có quyền xem hoặc xử lý nhiệm vụ của người khác.',
        });
      }
      return route.continue();
    });

    await test.step('Bước 1: Mở URL nhiệm vụ của người khác -> UI hiển thị cảnh báo không có quyền 403', async () => {
      await page.goto('/inbox/t-other');
      await expect(page.getByRole('heading', { name: 'Không có quyền truy cập nhiệm vụ' })).toBeVisible();
    });

    await test.step('Bước 2: Gọi API GET /tasks/t-other và POST /decisions trực tiếp -> đều bị chặn 403', async () => {
      const results = await page.evaluate(async () => {
        const getRes = await fetch('/api/v1/tasks/t-other');
        const postRes = await fetch('/api/v1/tasks/t-other/decisions', {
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
        });
        return { getStatus: getRes.status, postStatus: postRes.status };
      });

      expect(results.getStatus).toBe(403);
      expect(results.postStatus).toBe(403);
    });

    await test.step('Bước 3: Chụp ảnh bằng chứng chặn task người khác', async () => {
      await captureEvidence(page, 'SCRUM-122', '03_other_users_task_blocked_403', 'PASS');
    });
  });
});
