import { test, expect } from '@playwright/test';
import { getRealApiHeaders, getRealCredentials, loginWithRealApi } from '../helpers/real-auth.helper';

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

  test('Audit Logs: Admin tra cứu danh sách bất biến và không thể xóa bản ghi', async ({ request }) => {
    const headers = await getRealApiHeaders(request, 'admin');
    const auditRes = await request.get('/api/v1/audit-logs?page=0&size=20', { headers });
    expect(auditRes.status()).toBe(200);
    const body = await auditRes.json();
    expect(Array.isArray(body.items)).toBe(true);

    const deleteRes = await request.delete('/api/v1/audit-logs/1', { headers });
    expect(deleteRes.status()).toBe(404);
    const unsupported = await request.delete('/api/v1/audit-logs', { headers });
    expect(unsupported.status()).toBe(405);
  });

  test('Coordination: Admin mở màn hình điều phối và truy vấn hàng đợi NEEDS_ASSIGNMENT', async ({
    page, request,
  }) => {
    await loginWithRealApi(page, 'admin');
    await page.goto('/coordination');
    await expect(page.locator('h1')).toBeVisible();

    const headers = await getRealApiHeaders(request, 'admin');
    const tasksRes = await request.get('/api/v1/coordination?assignmentState=NEEDS_ASSIGNMENT&page=0&size=10', { headers });
    expect(tasksRes.status()).toBe(200);
  });

  test('Workflows: Admin mở trang cấu hình quy trình và tải danh sách quy trình', async ({ page, request }) => {
    await loginWithRealApi(page, 'admin');
    await page.goto('/workflows');
    await expect(page.locator('h1')).toBeVisible();

    const headers = await getRealApiHeaders(request, 'admin');
    const wfRes = await request.get('/api/v1/workflows', { headers });
    expect(wfRes.status()).toBe(200);
  });
});
