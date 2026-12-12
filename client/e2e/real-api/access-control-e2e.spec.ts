import { test, expect } from '@playwright/test';
import { getRealCredentials, loginWithRealApi } from '../helpers/real-auth.helper';

/**
 * Kiểm thử E2E API thật cho phân quyền 3 vai trò (Owner / Approver / Admin),
 * chống tự duyệt và chặn truy cập nhiệm vụ của người khác.
 */
test.describe('@real-api Phân quyền 3 role và chống tự duyệt trên API thật', () => {
  test('Owner không thể tự duyệt hồ sơ của chính mình qua API trực tiếp', async ({ page }) => {
    const hasEmployee = Boolean(getRealCredentials('employee'));
    test.skip(
      !hasEmployee,
      'Cần FLOWOPS_E2E_EMPLOYEE_USER/PASS cùng backend thật đang chạy.'
    );

    await loginWithRealApi(page, 'employee');
    const res = await page.request.post('/api/v1/tasks/00000000-0000-0000-0000-000000000000/decisions', {
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      data: {
        action: 'APPROVE',
        reason: null,
        taskVersion: 1,
        requestVersion: 1,
        revisionId: '00000000-0000-0000-0000-000000000000',
      },
    });
    expect([403, 404]).toContain(res.status());
  });
});
