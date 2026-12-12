import { test, expect } from '@playwright/test';
import { getRealCredentials, loginWithRealApi } from '../helpers/real-auth.helper';

/**
 * Kiểm thử E2E API thật cho các chức năng quản trị: Nhật ký kiểm toán (Audit Logs),
 * Điều phối tác vụ (Coordination) và Danh sách quy trình (Workflows).
 */
test.describe('@real-api Quản trị: Audit Logs, Điều phối và Quy trình', () => {
  test.beforeEach(() => {
    const hasAdmin = Boolean(getRealCredentials('admin'));
    test.skip(
      !hasAdmin,
      'Cần FLOWOPS_E2E_ADMIN_USER/PASS cùng backend thật đang chạy để thực thi kiểm thử quản trị.'
    );
  });

  test('Audit Logs: Admin tra cứu danh sách bất biến và không thể xóa bản ghi', async ({ page }) => {
    await loginWithRealApi(page, 'admin');

    const auditRes = await page.request.get('/api/v1/audit-logs?page=0&size=20');
    expect(auditRes.status()).toBe(200);
    const body = await auditRes.json();
    expect(Array.isArray(body.items)).toBe(true);

    const deleteRes = await page.request.delete('/api/v1/audit-logs/1');
    expect([403, 404, 405]).toContain(deleteRes.status());
  });

  test('Coordination: Admin mở màn hình điều phối và truy vấn hàng đợi NEEDS_ASSIGNMENT', async ({
    page,
  }) => {
    await loginWithRealApi(page, 'admin');
    await page.goto('/coordination');
    await expect(page.locator('h1')).toBeVisible();

    const tasksRes = await page.request.get(
      '/api/v1/tasks?scope=mine&assignmentState=NEEDS_ASSIGNMENT&page=0&size=10'
    );
    expect(tasksRes.status()).toBe(200);
  });

  test('Workflows: Admin mở trang cấu hình quy trình và tải danh sách quy trình', async ({ page }) => {
    await loginWithRealApi(page, 'admin');
    await page.goto('/workflows');
    await expect(page.locator('h1')).toBeVisible();

    const wfRes = await page.request.get('/api/v1/workflows');
    expect(wfRes.status()).toBe(200);
  });
});
