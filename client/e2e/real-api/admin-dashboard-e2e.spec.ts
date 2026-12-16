import { test, expect } from '@playwright/test';
import {
  captureSprint4Evidence,
  getRealApiHeaders,
  getRealCredentials,
  loginWithRealApi,
} from '../helpers/real-auth.helper';

/**
 * Kiểm thử E2E API thật cho FR21 / AT13 — Admin Dashboard (UTC+7, thẻ metric, bộ lọc & drill-down).
 */
test.describe('@real-api FR21: Admin Dashboard và đối soát Drill-down', () => {
  test.beforeEach(() => {
    const hasAdmin = Boolean(getRealCredentials('admin'));
    test.skip(
      !hasAdmin,
      'Cần FLOWOPS_E2E_ADMIN_USER/PASS cùng backend thật đang chạy để thực thi kiểm thử Dashboard.'
    );
  });

  test('Admin xem Dashboard, đối soát số liệu thẻ metric với API và mở Modal Drill-down', async ({
    page, request,
  }) => {
    const headers = await getRealApiHeaders(request, 'admin');
    const metricsRes = await request.get('/api/v1/dashboard', { headers });
    expect(metricsRes.status()).toBe(200);
    const metrics = await metricsRes.json();

    await loginWithRealApi(page, 'admin');
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Dashboard Quản trị' })).toBeVisible();

    // Xác minh thẻ metric "Hồ sơ đã gửi" khớp giá trị API trả về
    const submittedCard = page.getByRole('button', { name: /Hồ sơ đã gửi/i });
    await expect(submittedCard).toBeVisible();
    await expect(submittedCard.getByText(String(metrics.totalSubmittedRequests), { exact: true })).toBeVisible();

    // Kiểm tra các thẻ SLA & cờ vận hành độc lập đều hiển thị
    await expect(page.getByRole('button', { name: /Sắp đến hạn \(0–4h\)/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Quá hạn SLA/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Cần phân công/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Lỗi định tuyến/i })).toBeVisible();

    // Bấm vào thẻ "Hồ sơ đã gửi" mở Modal Drill-down và kiểm tra đối soát tổng số bản ghi
    await submittedCard.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Drill-down: Hồ sơ đã gửi')).toBeVisible();

    if (metrics.totalSubmittedRequests > 0) {
      await expect(dialog.getByText('Khớp số liệu thẻ metric')).toBeVisible();
    } else {
      await expect(dialog.getByText(/Không có bản ghi nào khớp tiêu chí/i)).toBeVisible();
    }

    await captureSprint4Evidence(page, 'dashboard_admin_va_drilldown_api_that', 'PASS');

    // Đóng modal và kiểm tra bộ lọc ngày / quy trình
    await page.keyboard.press('Escape');
    const wfSelect = page.getByLabel('Quy trình (Workflow)');
    await expect(wfSelect).toBeVisible();
    await page.getByRole('button', { name: 'Áp dụng' }).click();
    await expect(page.getByRole('button', { name: /Hồ sơ đã gửi/i })).toBeVisible();
    await page.getByRole('button', { name: 'Đặt lại' }).click();
  });

  test('Employee không có quyền ROLE_ADMIN bị chặn 403 khi gọi API Dashboard & Drill-down', async ({
    request,
  }) => {
    test.skip(!getRealCredentials('employee'), 'Cần FLOWOPS_E2E_EMPLOYEE_USER/PASS để kiểm thử phân quyền Dashboard.');
    const employeeHeaders = await getRealApiHeaders(request, 'employee');

    const metricsRes = await request.get('/api/v1/dashboard', { headers: employeeHeaders });
    expect(metricsRes.status()).toBe(403);

    const drillDownRes = await request.get('/api/v1/dashboard/drill-down?metric=TOTAL_SUBMITTED', {
      headers: employeeHeaders,
    });
    expect(drillDownRes.status()).toBe(403);
  });
});
