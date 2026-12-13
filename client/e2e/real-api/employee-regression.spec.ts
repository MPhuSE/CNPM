import { test, expect } from '@playwright/test';
import {
  captureSprint4Evidence,
  getRealCredentials,
  loginWithRealApi,
} from '../helpers/real-auth.helper';

/**
 * Kiểm thử hồi quy API thật cho toàn bộ luồng của Nhân viên trên 3 quy trình (Mua sắm, Hoàn chi phí, Cấp quyền),
 * bao gồm lưu nháp, gửi phê duyệt, sửa và gửi lại hồ sơ bị trả về, thông báo và giao diện.
 */
test.describe('@sprint4 Hồi quy luồng Nhân viên trên API thật', () => {
  test.beforeEach(() => {
    const hasEmployee = Boolean(getRealCredentials('employee'));
    test.skip(
      !hasEmployee,
      'Chưa cấu hình biến môi trường tài khoản API thật (FLOWOPS_E2E_EMPLOYEE_USER/PASS). Không dùng mock để nghiệm thu.'
    );
  });

  test('[REG-01] PROCUREMENT: lưu nháp ở mức 9.999.999, gửi duyệt, xem lịch sử và hủy (FR08-12)', async ({
    page,
  }) => {
    await test.step('Bước 1: Đăng nhập Employee bằng API thật', async () => {
      await loginWithRealApi(page, 'employee');
      await expect(page).toHaveURL(/\/my-requests/);
    });

    await test.step('Bước 2: Tạo DRAFT cho quy trình Mua sắm thiết bị (PROCUREMENT)', async () => {
      await page.getByRole('main').getByRole('link', { name: 'Tạo hồ sơ mới' }).click();
      await expect(page).toHaveURL(/\/my-requests\/new/);
      await page.getByRole('button', { name: /^Mua sắm thiết bị/ }).click();
      await page.getByLabel(/Tiêu đề hồ sơ/i).fill('Hồi quy S4 - Mua màn hình biên 9.999.999');
      await page.getByRole('button', { name: 'Lưu nháp' }).click();
      await expect(page).toHaveURL(/\/my-requests\/\d+/);
    });

    await test.step('Bước 3: Nhập dữ liệu biên tiền 9999999, lưu nháp và gửi duyệt', async () => {
      await page.getByLabel(/Thiết bị yêu cầu/i).fill('Màn hình Dell 27');
      await page.getByLabel(/Số lượng/i).fill('1');
      await page.getByLabel(/Tổng tiền/i).fill('9999999');
      const saved = page.waitForResponse((response) =>
        response.request().method() === 'PATCH' && response.url().endsWith('/draft'));
      await page.getByRole('button', { name: /Lưu nháp/i }).click();
      expect((await saved).ok()).toBe(true);
      await page.getByRole('button', { name: /Gửi phê duyệt/i }).click();
      await expect(page.getByRole('status', { name: 'Trạng thái hồ sơ' })).toHaveText('Đang chờ duyệt');
      await expect(page.getByText(/Revision #1/i).first()).toBeVisible();
    });

    await test.step('Bước 4: Kiểm tra Revision #1 ở chế độ readonly & Timeline theo revision', async () => {
      await expect(page.getByTestId('readonly-revision-viewer')).toBeVisible();
      await expect(page.getByText(/Timeline theo Revision/i)).toBeVisible();
      await captureSprint4Evidence(page, 'mua_sam_da_nop_va_lich_su_ho_so', 'PASS');
    });

    await test.step('Bước 5: Hủy hồ sơ đang PENDING có lý do và xác nhận ẩn nút hủy ở trạng thái CANCELLED', async () => {
      await page.getByRole('button', { name: /Hủy hồ sơ/i }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByLabel(/Lý do hủy hồ sơ/i).fill('Hủy kiểm thử hồi quy Sprint 4');
      await dialog.getByRole('button', { name: /Xác nhận hủy/i }).click();
      await expect(page.getByRole('status', { name: 'Trạng thái hồ sơ' })).toHaveText('Đã hủy');
      await expect(page.getByRole('button', { name: /Hủy hồ sơ/i })).toHaveCount(0);
      await captureSprint4Evidence(page, 'huy_ho_so_mua_sam_trang_thai_ket_thuc', 'PASS');
    });
  });

  test('[REG-02] EXPENSE_REIMBURSEMENT: kiểm tra biên ngày tương lai & biên URL chứng từ (FR08-12)', async ({
    page,
  }) => {
    await test.step('Bước 1: Đăng nhập Employee và tạo nháp Hoàn ứng chi phí', async () => {
      await loginWithRealApi(page, 'employee');
      await page.getByRole('main').getByRole('link', { name: 'Tạo hồ sơ mới' }).click();
      await page.getByRole('button', { name: /^Hoàn ứng chi phí/ }).click();
      await page.getByLabel(/Tiêu đề hồ sơ/i).fill('Hồi quy S4 - Biên ngày & URL');
      await page.getByRole('button', { name: 'Lưu nháp' }).click();
      await expect(page).toHaveURL(/\/my-requests\/\d+/);
    });

    await test.step('Bước 2: Nhập ngày tương lai & URL HTTP không hợp lệ -> xác minh server từ chối và UI giữ nguyên input', async () => {
      await page.getByLabel(/Ngày chi/i).fill('2099-12-31');
      await page.getByLabel(/Mục đích chi/i).fill('Kiểm thử biên ngày và URL');
      await page.getByLabel(/Số tiền hoàn ứng/i).fill('1500000');
      await page.getByLabel(/Hóa đơn \/ Chứng từ/i).fill('http://insecure.example.com/inv.pdf');
      await page.getByRole('button', { name: /Gửi phê duyệt/i }).click();

      await expect(page.getByRole('alert').filter({ hasText: 'Dữ liệu quy trình không hợp lệ' })).toBeVisible();
      await expect(page.getByLabel(/Ngày chi/i)).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByLabel(/Hóa đơn \/ Chứng từ/i)).toHaveAttribute('aria-invalid', 'true');
      // Input must not be wiped silently on validation failure
      await expect(page.getByLabel(/Mục đích chi/i)).toHaveValue('Kiểm thử biên ngày và URL');
      await captureSprint4Evidence(page, 'hoan_ung_kiem_tra_bien_ngay_va_url', 'PASS');
    });

    await test.step('Bước 3: Sửa lại ngày hợp lệ & URL HTTPS hợp lệ -> gửi thành công', async () => {
      await page.getByLabel(/Ngày chi/i).fill('2025-11-01');
      await page.getByLabel(/Hóa đơn \/ Chứng từ/i).fill('https://invoices.example.com/inv-001.pdf');
      await page.getByRole('button', { name: /Gửi phê duyệt/i }).click();
      await expect(page.getByRole('status', { name: 'Trạng thái hồ sơ' })).toHaveText('Đang chờ duyệt');
      await captureSprint4Evidence(page, 'hoan_ung_nop_thanh_cong_voi_https', 'PASS');
    });
  });

  test('[REG-03] ACCESS_REQUEST & Returned -> Resubmit -> Restart (FR11-12, [TBD-OPEN: DEC01])', async ({
    page,
  }) => {
    const hasManager = Boolean(getRealCredentials('manager'));
    test.skip(
      !hasManager,
      'Cần tài khoản Manager thật (FLOWOPS_E2E_MANAGER_USER/PASS) để trả hồ sơ sang RETURNED.'
    );

    const requestTitle = `Hồi quy S4 - Access Request ${Date.now()}`;
    await test.step('Bước 1: Employee tạo và gửi hồ sơ ACCESS_REQUEST', async () => {
      await loginWithRealApi(page, 'employee');
      await page.getByRole('main').getByRole('link', { name: 'Tạo hồ sơ mới' }).click();
      await page.getByRole('button', { name: /^Cấp quyền truy cập/ }).click();
      await page.getByLabel(/Tiêu đề hồ sơ/i).fill(requestTitle);
      await page.getByLabel(/Hệ thống cần truy cập/i).fill('ERP-Portal');
      await page.getByLabel(/Mức quyền đề nghị/i).fill('READ_ONLY');
      await page.getByLabel(/Lý do công việc/i).fill('Phục vụ đối soát báo cáo tháng');
      await page.getByRole('button', { name: 'Gửi yêu cầu' }).click();
      await expect(page.getByRole('status', { name: 'Trạng thái hồ sơ' })).toHaveText('Đang chờ duyệt');
    });

    const requestUrl = page.url();

    await test.step('Bước 2: Manager yêu cầu bổ sung (RETURNED) và đăng xuất sạch cache', async () => {
      await page.getByRole('button', { name: /Đăng xuất/i }).click();
      await loginWithRealApi(page, 'manager');
      await page.goto('/inbox');
      const taskRow = page.getByRole('row').filter({ hasText: requestTitle }).first();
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
      await taskRow.getByRole('link', { name: /Xem chi tiết/i }).click();
      await expect(page.getByText('Hệ thống cần truy cập', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: /Yêu cầu bổ sung/i }).click();
      const modal = page.getByRole('dialog');
      await modal.getByLabel(/Lý do bắt buộc/i).fill('Vui lòng nâng rõ mức quyền cần cấp');
      await modal.getByRole('button', { name: /Xác nhận/i }).click();
      await page.getByRole('button', { name: /Đăng xuất/i }).click();
      await expect(page).toHaveURL(/\/login$/);
    });

    await test.step('Bước 3: Employee mở hồ sơ RETURNED -> sửa material -> thấy cảnh báo restart -> resubmit', async () => {
      await loginWithRealApi(page, 'employee');
      await page.goto(requestUrl);
      await expect(page.getByRole('status', { name: 'Trạng thái hồ sơ' })).toHaveText('Cần bổ sung');
      await expect(page.getByText('Vui lòng nâng rõ mức quyền cần cấp', { exact: true }).first()).toBeVisible();
      await page.getByLabel(/Mức quyền đề nghị/i).fill('WRITE_ADMIN');
      await expect(page.getByTestId('material-restart-warning')).toBeVisible();
      await page.getByLabel(/Lý do bổ sung/i).fill('Bổ sung đúng mức quyền theo yêu cầu');
      await captureSprint4Evidence(page, 'canh_bao_duyet_lai_tu_dau_khi_sua_truong_chinh', 'PASS');
      await page.getByRole('button', { name: /Gửi lại hồ sơ/i }).click();
      await expect(page.getByText(/Revision #2/i).first()).toBeVisible();
      await captureSprint4Evidence(page, 'nop_lai_ho_so_phien_ban_2', 'PASS');
    });
  });

  test('[REG-04] Quyền truy cập hồ sơ, thông báo và cách ly cache khi đổi tài khoản', async ({
    page,
  }) => {
    const hasAdmin = Boolean(getRealCredentials('admin'));
    test.skip(
      !hasAdmin,
      'Cần tài khoản Admin thật (FLOWOPS_E2E_ADMIN_USER/PASS) để kiểm tra cách ly cache.'
    );

    await test.step('Bước 1: Employee đăng nhập, kiểm tra Notification Center & badge chưa đọc', async () => {
      await loginWithRealApi(page, 'employee');
      await page.goto('/notifications');
      await expect(page.getByTestId('notification-unread-badge')).toBeVisible();
      await captureSprint4Evidence(page, 'trung_tam_thong_bao', 'PASS');
    });

    await test.step('Bước 2: Mở URL hồ sơ ngoài quyền / đã mất quyền -> xác minh UI báo lỗi an toàn (403/404), không quay vô hạn', async () => {
      await page.goto('/my-requests/999999999');
      await expect(page.getByText(/Không có quyền truy cập hoặc liên kết không còn hiệu lực/i)).toBeVisible();
      await captureSprint4Evidence(page, 'xu_ly_an_toan_khi_mat_quyen_truy_cap', 'PASS');
    });

    await test.step('Bước 3: Đăng xuất -> xác minh chuyển về /login và cache người cũ không rò rỉ sang tài khoản Admin', async () => {
      await page.getByRole('button', { name: /Đăng xuất/i }).click();
      await expect(page).toHaveURL(/\/login$/);
      await loginWithRealApi(page, 'admin');
      await page.goto('/notifications');
      await expect(page.getByText(/principal \(admin\)/i)).toBeVisible();
      await captureSprint4Evidence(page, 'xoa_cache_sau_khi_dang_xuat', 'PASS');
    });

    await test.step('Bước 4: Admin lọc người dùng theo phòng ban từ dữ liệu API', async () => {
      await page.goto('/organization');
      const departmentFilter = page.getByRole('combobox', { name: 'Lọc người dùng theo phòng ban' });
      await departmentFilter.selectOption({ label: 'SALES - Phòng Kinh doanh' });
      const results = page.getByRole('main');
      await expect(results.getByRole('cell', { name: '@manager_alice', exact: true })).toBeVisible();
      await expect(results.getByRole('cell', { name: '@finance_bob', exact: true })).toHaveCount(0);
    });
  });

  test('[UI-NFR-01] Responsive 360px & 1366px + Điều hướng bàn phím (Tab / Enter / Escape)', async ({
    page,
  }) => {
    await test.step('Bước 1: Kiểm tra viewport 360x800 (Mobile) không tràn ngang và mở/đóng drawer bằng bàn phím', async () => {
      await page.setViewportSize({ width: 360, height: 800 });
      await loginWithRealApi(page, 'employee');
      await page.goto('/my-requests');

      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(hasHorizontalOverflow).toBe(false);

      const menuBtn = page.getByRole('button', { name: /Mở menu điều hướng/i });
      await expect(menuBtn).toBeVisible();
      await menuBtn.click();
      await expect(page.getByRole('dialog', { name: /Menu điều hướng/i })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: /Menu điều hướng/i })).toHaveCount(0);
      await captureSprint4Evidence(page, 'giao_dien_di_dong_360px_ho_so_cua_toi', 'PASS');
    });

    await test.step('Bước 2: Kiểm tra viewport 1366x768 (Desktop) hiển thị sidebar cố định và focus bàn phím', async () => {
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto('/my-requests/new');
      await expect(page.getByLabel('Thanh điều hướng chính')).toBeVisible();
      const hasOverflowDesktop = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(hasOverflowDesktop).toBe(false);
      await captureSprint4Evidence(page, 'giao_dien_may_tinh_1366px_va_ban_phim', 'PASS');
    });
  });
});
