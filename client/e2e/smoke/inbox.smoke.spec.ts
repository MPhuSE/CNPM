import { test, expect } from '@playwright/test';
import { loginAs, captureEvidence } from '../helpers/auth.helper';

/**
 * Kiểm thử giao diện Hộp thư duyệt (Task Inbox) và màn hình chi tiết nhiệm vụ phê duyệt.
 */
test.describe('@smoke Hộp thư duyệt và chi tiết nhiệm vụ', () => {

  test.beforeEach(async ({ page }) => {
    let claimed = false;
    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();
      const json = (status: number, body: unknown) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

      if (url.endsWith('/api/v1/me')) {
        return json(200, {
          id: '20',
          username: 'approver_demo',
          email: 'approver@flowops.local',
          fullName: 'Trần Thị Người Duyệt',
          roles: ['ROLE_APPROVER'],
        });
      }
      if (url.includes('/api/v1/notifications')) {
        return json(200, { items: [], total: 0 });
      }
      if (url.includes('/api/v1/tasks') && method === 'GET' && !url.match(/\/api\/v1\/tasks\/[^/?]+/)) {
        return json(200, {
          items: [
            {
              id: 't-mine-1',
              requestId: 'req-1',
              requestCode: 'REQ-2026-001',
              requestTitle: 'Đề xuất mua màn hình Dell UltraSharp',
              requesterName: 'Nguyễn Văn A',
              workflowName: 'Mua sắm thiết bị',
              stepName: 'Quản lý trực tiếp duyệt',
              status: 'PENDING',
              assignmentState: 'ASSIGNED',
              assigneeName: 'Trần Thị Người Duyệt',
              isOverdue: false,
              createdAt: '2026-12-12T08:00:00Z',
            },
            {
              id: 't-group-1',
              requestId: 'req-2',
              requestCode: 'REQ-2026-002',
              requestTitle: 'Đề xuất mua thiết bị nhóm',
              requesterName: 'Nguyễn Văn B',
              workflowName: 'Mua sắm thiết bị',
              stepName: 'Quản lý trực tiếp duyệt',
              status: 'PENDING',
              assignmentState: 'GROUP_OPEN',
              assigneeName: null,
              isOverdue: false,
              createdAt: '2026-12-12T08:00:00Z',
            },
          ],
          total: 2,
          page: 0,
          size: 20,
        });
      }
      if (url.match(/\/api\/v1\/tasks\/[^/]+\/claim$/) && method === 'POST') {
        claimed = true;
        return json(200, { id: 't-group-1', assignmentState: 'ASSIGNED' });
      }
      if (url.match(/\/api\/v1\/tasks\/[^/]+\/decisions$/) && method === 'POST') {
        return json(200, {});
      }
      if (url.match(/\/api\/v1\/tasks\/[^/?]+$/) && method === 'GET') {
        const isNeedsAssignment = url.endsWith('/2') || url.includes('needs') || url.includes('t-2');
        const isGroupOpen = !claimed && (url.endsWith('/4') || url.includes('group') || url.includes('t-3'));
        const assignmentState = isNeedsAssignment
          ? 'NEEDS_ASSIGNMENT'
          : isGroupOpen
            ? 'GROUP_OPEN'
            : 'ASSIGNED';
        const allowedActions = isNeedsAssignment
          ? ['VIEW']
          : isGroupOpen
            ? ['CLAIM']
            : ['APPROVE', 'REJECT', 'REQUEST_CHANGES'];
        return json(200, {
          id: isGroupOpen ? 't-group-1' : 't-mine-1',
          requestId: 'req-1',
          requestCode: 'REQ-2026-001',
          requestTitle: 'Đề xuất mua màn hình Dell UltraSharp',
          requesterName: 'Nguyễn Văn A',
          workflowName: 'Mua sắm thiết bị',
          stepName: 'Quản lý trực tiếp duyệt',
          revisionId: 'rev-1',
          revisionNo: 1,
          status: 'PENDING',
          assignmentState,
          assigneeName: assignmentState === 'ASSIGNED' ? 'Trần Thị Người Duyệt' : null,
          isOverdue: false,
          createdAt: '2026-12-12T08:00:00Z',
          taskVersion: 1,
          requestVersion: 1,
          allowRequestChanges: true,
          allowedActions,
          formSchema: { fields: [{ key: 'item', label: 'Thiết bị', type: 'text' }] },
          formData: { item: 'Laptop dev' },
        });
      }
      return route.continue();
    });

    await test.step('Chuẩn bị: Đăng nhập hệ thống với quyền Người duyệt (Approver)', async () => {
      await loginAs(page, 'approver');
    });
  });

  test('[SMOKE-01] Hiển thị Hộp thư duyệt với 2 tab Cá nhân và Nhóm (FR13, AT03)', async ({ page }) => {
    await test.step('Bước 1: Điều hướng vào trang Hộp thư duyệt (/inbox)', async () => {
      await page.goto('/inbox');
      await expect(page).toHaveURL(/.*\/inbox/);
    });

    await test.step('Bước 2: Kiểm tra tiêu đề trang "Hộp thư duyệt"', async () => {
      const pageTitle = page.locator('h1');
      await expect(pageTitle).toContainText('Hộp thư duyệt');
    });

    await test.step('Bước 3: Xác minh sự hiện diện của 2 tab Cá nhân và Nhóm', async () => {
      const mineTab = page.getByRole('button', { name: /Nhiệm vụ của tôi/i });
      const groupTab = page.getByRole('button', { name: /Nhiệm vụ nhóm/i });
      await expect(mineTab).toBeVisible();
      await expect(groupTab).toBeVisible();
    });

    await test.step('Bước 4: Kiểm tra bảng danh sách nhiệm vụ hiển thị đầy đủ', async () => {
      const table = page.locator('table');
      await expect(table).toBeVisible();
    });

    await test.step('Bước 5: Chụp ảnh màn hình lưu bằng chứng nghiệm thu (Evidence)', async () => {
      await captureEvidence(page, 'SCRUM-84', 'hop_thu_duyet_hai_tab_ca_nhan_va_nhom', 'PASS');
    });
  });

  test('[SMOKE-02] Chuyển đổi sang tab Nhiệm vụ nhóm và kiểm tra trạng thái GROUP_OPEN (FR13, FR15)', async ({ page }) => {
    await test.step('Bước 1: Mở trang Hộp thư duyệt', async () => {
      await page.goto('/inbox');
    });

    await test.step('Bước 2: Bấm chuyển sang tab "Nhiệm vụ nhóm (Cần nhận việc)"', async () => {
      const groupTab = page.getByRole('button', { name: /Nhiệm vụ nhóm/i });
      await groupTab.click();
      await page.waitForTimeout(500);
    });

    await test.step('Bước 3: Xác minh xuất hiện Badge trạng thái "Chờ nhận việc"', async () => {
      const groupBadge = page.locator('text=Chờ nhận việc').first();
      await expect(groupBadge).toBeVisible();
    });

    await test.step('Bước 4: Chụp ảnh màn hình lưu bằng chứng nghiệm thu (Evidence)', async () => {
      await captureEvidence(page, 'SCRUM-84', 'hop_thu_duyet_tab_nhom_cho_nhan', 'PASS');
    });
  });

  test('[SMOKE-03] Xem chi tiết nhiệm vụ và snapshot biểu mẫu Revision (FR14, AT03)', async ({ page }) => {
    await test.step('Bước 1: Mở trang chi tiết nhiệm vụ (ID: 1)', async () => {
      await page.goto('/inbox/1');
      await page.waitForSelector('h1');
    });

    await test.step('Bước 2: Kiểm tra tiêu đề hồ sơ đề xuất', async () => {
      const detailHeader = page.locator('h1');
      await expect(detailHeader).toContainText('Đề xuất mua màn hình Dell UltraSharp');
    });

    await test.step('Bước 3: Kiểm tra hiển thị nội dung Revision Snapshot', async () => {
      const snapshotCard = page.locator('text=Nội dung hồ sơ cần xét duyệt (Revision snapshot)');
      await expect(snapshotCard).toBeVisible();
    });

    await test.step('Bước 4: Xác minh bộ 3 nút hành động (Chấp thuận, Yêu cầu bổ sung, Từ chối)', async () => {
      const approveBtn = page.getByRole('button', { name: /Chấp thuận/i });
      const changesBtn = page.getByRole('button', { name: /Yêu cầu bổ sung/i });
      const rejectBtn = page.getByRole('button', { name: /Từ chối/i });

      await expect(approveBtn).toBeVisible();
      await expect(changesBtn).toBeVisible();
      await expect(rejectBtn).toBeVisible();
    });

    await test.step('Bước 5: Chụp ảnh màn hình lưu bằng chứng nghiệm thu (Evidence)', async () => {
      await captureEvidence(page, 'SCRUM-84', 'chi_tiet_tac_vu_va_du_lieu_phien_ban', 'PASS');
    });
  });

  test('[SMOKE-04] Cảnh báo missing assignment khi nhiệm vụ ở trạng thái NEEDS_ASSIGNMENT (FR15, AT10)', async ({ page }) => {
    await test.step('Bước 1: Mở nhiệm vụ ở trạng thái Cần phân công (ID: 2)', async () => {
      await page.goto('/inbox/2');
    });

    await test.step('Bước 2: Kiểm tra hiển thị Alert cảnh báo màu vàng về phân công', async () => {
      const warningAlert = page.locator('text=Nhiệm vụ này đang ở trạng thái Cần phân công');
      await expect(warningAlert).toBeVisible();
    });

    await test.step('Bước 3: Chụp ảnh màn hình lưu bằng chứng nghiệm thu (Evidence)', async () => {
      await captureEvidence(page, 'SCRUM-84', 'canh_bao_tac_vu_can_phan_cong', 'PASS');
    });
  });

  test('[SMOKE-05] Thao tác Nhận việc (Claim) trên nhiệm vụ nhóm mở (FR15, AT06)', async ({ page }) => {
    await test.step('Bước 1: Mở nhiệm vụ nhóm đang chờ nhận việc (ID: 4)', async () => {
      await page.goto('/inbox/4');
    });

    await test.step('Bước 2: Kiểm tra sự hiện diện của nút "Nhận việc (Claim)"', async () => {
      const claimButton = page.getByRole('button', { name: /Nhận việc \(Claim\)/i });
      await expect(claimButton).toBeVisible();
    });

    await test.step('Bước 3: Click nút "Nhận việc (Claim)"', async () => {
      const claimButton = page.getByRole('button', { name: /Nhận việc \(Claim\)/i });
      await claimButton.click();
    });

    await test.step('Bước 4: Xác minh chuyển đổi trạng thái thành công và mở quyền phê duyệt', async () => {
      const claimButton = page.getByRole('button', { name: /Nhận việc \(Claim\)/i });
      await expect(claimButton).not.toBeVisible();
      const approveBtn = page.getByRole('button', { name: /Chấp thuận/i });
      await expect(approveBtn).toBeVisible();
    });

    await test.step('Bước 5: Chụp ảnh màn hình lưu bằng chứng nghiệm thu (Evidence)', async () => {
      await captureEvidence(page, 'SCRUM-84', 'nhan_viec_tu_nhom_thanh_cong', 'PASS');
    });
  });

  test('[SMOKE-06] Kiểm soát quyết định: Bắt buộc nhập lý do khi Từ chối (FR16, AT07)', async ({ page }) => {
    await test.step('Bước 1: Mở chi tiết nhiệm vụ (ID: 1)', async () => {
      await page.goto('/inbox/1');
    });

    await test.step('Bước 2: Click nút "Từ chối" để mở Modal quyết định', async () => {
      const rejectBtn = page.getByRole('button', { name: /Từ chối/i });
      await rejectBtn.click();
      const modalTitle = page.locator('text=Xác nhận từ chối hồ sơ');
      await expect(modalTitle).toBeVisible();
    });

    await test.step('Bước 3: Kiểm tra nút "Xác nhận" bị khóa khi chưa nhập lý do', async () => {
      const confirmBtn = page.getByRole('button', { name: /Xác nhận/i });
      await expect(confirmBtn).toBeDisabled();
    });

    await test.step('Bước 4: Nhập lý do từ chối và kiểm tra nút "Xác nhận" được mở', async () => {
      const reasonInput = page.getByPlaceholder(/Nhập lý do/i);
      await reasonInput.fill('Vượt ngân sách quý này');
      const confirmBtn = page.getByRole('button', { name: /Xác nhận/i });
      await expect(confirmBtn).toBeEnabled();
    });

    await test.step('Bước 5: Chụp ảnh màn hình lưu bằng chứng nghiệm thu (Evidence)', async () => {
      await captureEvidence(page, 'SCRUM-84', 'bat_buoc_nhap_ly_do_khi_tu_choi', 'PASS');
    });
  });

});
