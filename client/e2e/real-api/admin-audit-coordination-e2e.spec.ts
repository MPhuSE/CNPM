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

  test('Audit Logs: Admin tra cứu danh sách bất biến trên UI & API và không thể xóa bản ghi', async ({
    page, request,
  }) => {
    const headers = await getRealApiHeaders(request, 'admin');
    const auditRes = await request.get('/api/v1/audit-logs?page=0&size=20', { headers });
    expect(auditRes.status()).toBe(200);
    const body = await auditRes.json();
    expect(Array.isArray(body.items)).toBe(true);

    const deleteRes = await request.delete('/api/v1/audit-logs/1', { headers });
    expect(deleteRes.status()).toBe(404);
    const unsupported = await request.delete('/api/v1/audit-logs', { headers });
    expect(unsupported.status()).toBe(405);

    await loginWithRealApi(page, 'admin');
    await page.goto('/audit');
    await expect(page.locator('h1')).toBeVisible();
    if (body.items.length > 0) {
      await expect(page.locator('tbody tr').first()).toBeVisible();
    }
  });

  test('Coordination: Admin mở màn hình điều phối, lọc độc lập và đối soát khớp API', async ({
    page, request,
  }) => {
    await loginWithRealApi(page, 'admin');
    await page.goto('/coordination');
    await expect(page.getByRole('heading', { name: /Điều phối Admin/i })).toBeVisible();

    const headers = await getRealApiHeaders(request, 'admin');
    const tasksRes = await request.get('/api/v1/coordination?flag=NEEDS_ASSIGNMENT&page=0&size=20', { headers });
    expect(tasksRes.status()).toBe(200);
    const apiBody = await tasksRes.json();
    expect(Array.isArray(apiBody.items)).toBe(true);

    // Tương tác bộ lọc độc lập trên UI
    await page.getByLabel('Cờ điều phối / Sự cố').selectOption('NEEDS_ASSIGNMENT');
    await page.getByLabel('Trạng thái SLA').selectOption('false');

    if (apiBody.items.length === 0) {
      await expect(
        page.getByText(/Không có hồ sơ nào cần điều phối hoặc đang gặp sự cố/i)
      ).toBeVisible();
    }

    await page.getByRole('button', { name: 'Xóa bộ lọc' }).click();
    await expect(page.getByLabel('Cờ điều phối / Sự cố')).toHaveValue('');
    await expect(page.getByLabel('Trạng thái SLA')).toHaveValue('');
  });

  test('Workflows: Admin tải danh sách 3 quy trình mẫu, tìm kiếm và mở Workflow Editor', async ({
    page, request,
  }) => {
    await loginWithRealApi(page, 'admin');
    await page.goto('/workflows');
    await expect(page.getByRole('heading', { name: 'Workflow Builder' })).toBeVisible();

    const headers = await getRealApiHeaders(request, 'admin');
    const wfRes = await request.get('/api/v1/workflows', { headers });
    expect(wfRes.status()).toBe(200);
    const wfList = await wfRes.json();
    const items = Array.isArray(wfList) ? wfList : wfList.items ?? [];
    expect(items.length).toBeGreaterThanOrEqual(3);

    // Xác minh 3 quy trình seed hiển thị trên UI
    await expect(page.getByText(/Mã: PROCUREMENT/)).toBeVisible();
    await expect(page.getByText(/Mã: EXPENSE_REIMBURSEMENT/)).toBeVisible();
    await expect(page.getByText(/Mã: ACCESS_REQUEST/)).toBeVisible();

    // Tương tác tìm kiếm và mở Editor
    const searchInput = page.getByPlaceholder('Tìm theo tên, mã hoặc danh mục...');
    await searchInput.fill('PROCUREMENT');
    await expect(page.getByText(/Mã: PROCUREMENT/)).toBeVisible();
    await expect(page.getByText(/Mã: ACCESS_REQUEST/)).toHaveCount(0);

    await page.getByRole('button', { name: /Mở Editor/i }).first().click();
    await expect(page).toHaveURL(/\/workflows\/\d+$/);
  });
});
