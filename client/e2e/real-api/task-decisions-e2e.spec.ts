import { test, expect } from '@playwright/test';
import { getRealCredentials, loginWithRealApi } from '../helpers/real-auth.helper';
import { captureEvidence } from '../helpers/auth.helper';

/**
 * Kiểm thử luồng E2E với API thật cho việc gửi hồ sơ và ra quyết định phê duyệt hoặc yêu cầu bổ sung trong Hộp thư duyệt.
 */
test.describe('@sprint3 E2E API thật: Phê duyệt và yêu cầu bổ sung tác vụ', () => {
  test('Employee gửi hồ sơ -> Manager yêu cầu bổ sung có reason -> đồng bộ inbox & notifications', async ({
    page,
  }) => {
    const hasEmployee = Boolean(getRealCredentials('employee'));
    const hasManager = Boolean(getRealCredentials('manager'));

    test.skip(
      !hasEmployee || !hasManager,
      'Cần FLOWOPS_E2E_EMPLOYEE_USER/PASS và FLOWOPS_E2E_MANAGER_USER/PASS cùng backend thật đang chạy.'
    );

    const uniqueSuffix = Date.now();
    const requestTitle = `Kiểm thử phê duyệt tác vụ ${uniqueSuffix}`;
    const changeReason = `Vui lòng bổ sung báo giá nhà cung cấp (${uniqueSuffix}).`;

    await test.step('Bước 1: Employee đăng nhập API thật và gửi hồ sơ mới', async () => {
      await loginWithRealApi(page, 'employee');
      await page.getByRole('main').getByRole('link', { name: 'Tạo hồ sơ mới' }).click();
      await page.getByRole('button', { name: /^Mua sắm thiết bị/ }).click();
      await page.getByLabel(/Tiêu đề hồ sơ/i).fill(requestTitle);

      await page.getByLabel(/Thiết bị yêu cầu/i).fill('Màn hình kiểm thử Sprint 3');
      await page.getByLabel(/Số lượng/i).fill('1');
      await page.getByLabel(/Tổng tiền/i).fill('5000000');
      await page.getByRole('button', { name: 'Gửi yêu cầu' }).click();
      await expect(page.getByRole('status', { name: 'Trạng thái hồ sơ' })).toHaveText('Đang chờ duyệt');
    });

    await test.step('Bước 2: Manager đăng nhập API thật, mở nhiệm vụ trong Hộp thư duyệt', async () => {
      await page.getByRole('button', { name: /Đăng xuất/i }).click();
      await loginWithRealApi(page, 'manager');
      await page.goto('/inbox');
      await expect(page.getByRole('heading', { name: 'Hộp thư duyệt' })).toBeVisible();

      const taskRow = page.locator('tr', { hasText: requestTitle }).first();
      const nextBtn = page.getByRole('button', { name: 'Trang sau' });
      for (let p = 0; p < 10; p++) {
        await page.waitForSelector('tbody tr');
        if (await taskRow.isVisible()) break;
        if (await nextBtn.isVisible() && (await nextBtn.isEnabled())) {
          await nextBtn.click();
          await page.waitForTimeout(300);
        } else {
          break;
        }
      }
      await expect(taskRow).toBeVisible();
      await taskRow.getByRole('button', { name: /Xem chi tiết/i }).click();
      await expect(page.getByRole('heading', { name: requestTitle })).toBeVisible();
    });

    await test.step('Bước 3: Manager thực hiện Yêu cầu bổ sung có reason -> điều hướng về Hộp thư duyệt sạch cache', async () => {
      await page.getByRole('button', { name: /Yêu cầu bổ sung/i }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel(/Lý do bắt buộc/i).fill(changeReason);
      await dialog.getByRole('button', { name: /^Xác nhận$/i }).click();

      await expect(page).toHaveURL(/.*\/inbox$/);
      await expect(page.locator('tr', { hasText: requestTitle })).toHaveCount(0);
    });

    await test.step('Bước 4: Employee nhận được thông báo CHANGES_REQUESTED trong Trung tâm thông báo và đồng bộ trạng thái RETURNED', async () => {
      await page.getByRole('button', { name: /Đăng xuất/i }).click();
      await loginWithRealApi(page, 'employee');
      await page.goto('/notifications');

      await expect(page.getByRole('heading', { name: 'Trung tâm thông báo' })).toBeVisible();
      await page.getByRole('button', { name: /Chưa đọc/i }).click();
      await expect(page.getByText(changeReason)).toBeVisible();
      await expect(page.getByText('Hồ sơ cần bổ sung thông tin').first()).toBeVisible();

      await captureEvidence(page, 'SCRUM-121', 'dong_bo_quyet_dinh_va_thong_bao_api_that', 'PASS');
    });
  });
});
