import { test, expect } from '@playwright/test';

/**
 * Kiểm thử [S2][TV2] Tạo list/detail và revision history:
 * - Pagination & filters (status, workflow, from, to, page, size) theo server
 * - States loading / empty / no access (403) ở cả list và detail
 * - Refresh sau submit; không bind revision đã gửi vào working copy
 * - Revision history & Timeline placeholder theo API
 */
test.describe('@smoke @TV2 List, Detail và Revision History', () => {
  const procurementSchema = {
    fields: [
      { key: 'item', label: 'Thiết bị yêu cầu', type: 'text', required: true, maxLength: 100, affectsApproval: true },
      { key: 'amount', label: 'Tổng tiền', type: 'vnd', min: 1, required: true, affectsApproval: true },
    ],
  };

  test('List hỗ trợ pagination/filters theo server, empty và no access (403)', async ({ page }) => {
    const requestedUrls: string[] = [];
    let force403 = false;

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      const parsed = new URL(url);

      if (url.endsWith('/api/v1/me')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '3',
            username: 'employee',
            email: 'employee@flowops.local',
            fullName: 'Trần Thị Nhân Viên',
            roles: ['ROLE_EMPLOYEE'],
          }),
        });
      }

      if (url.endsWith('/api/v1/workflows/available')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: '1',
              code: 'PROCUREMENT',
              name: 'Mua sắm thiết bị',
              isActive: true,
              activeVersionNo: 1,
              activeVersionId: '10',
            },
          ]),
        });
      }

      if (parsed.pathname === '/api/v1/requests' && route.request().method() === 'GET') {
        requestedUrls.push(parsed.search);
        if (force403) {
          return route.fulfill({
            status: 403,
            contentType: 'application/json',
            body: JSON.stringify({ code: 'ACCESS_DENIED', message: 'Không thuộc phạm vi của bạn' }),
          });
        }

        const reqPage = Number(parsed.searchParams.get('page') || '0');
        const status = parsed.searchParams.get('status') || '';
        const workflow = parsed.searchParams.get('workflow') || '';

        if (status === 'REJECTED') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ items: [], page: 0, size: 20, total: 0 }),
          });
        }

        const itemTitle =
          reqPage === 1
            ? 'Hồ sơ trang 2 (server)'
            : workflow === 'PROCUREMENT'
              ? 'Hồ sơ mua sắm lọc server'
              : 'Hồ sơ trang 1 (server)';

        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                id: reqPage === 1 ? '22' : '11',
                requestCode: reqPage === 1 ? 'REQ-2026-000022' : 'REQ-2026-000011',
                workflowName: 'Mua sắm thiết bị',
                workflowCode: 'PROCUREMENT',
                workflowVersionNo: 1,
                title: itemTitle,
                status: 'PENDING',
                requesterName: 'Trần Thị Nhân Viên',
                firstSubmittedAt: '2026-12-01T10:00:00Z',
                flags: [],
              },
            ],
            page: reqPage,
            size: 20,
            total: 25,
          }),
        });
      }

      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    await page.goto('/my-requests');
    await expect(page.locator('text=Hồ sơ trang 1 (server)')).toBeVisible();
    await expect(page.locator('[data-testid="my-requests-pagination"]')).toContainText('Trang 1 / 2');

    // Chuyển trang 2 -> gọi API với page=1
    await page.getByRole('button', { name: 'Trang sau' }).click();
    await expect(page.locator('text=Hồ sơ trang 2 (server)')).toBeVisible();
    expect(requestedUrls.some((q) => q.includes('page=1'))).toBe(true);

    // Lọc theo quy trình -> reset về page=0 & gửi param workflow=PROCUREMENT
    await page.locator('#filter-workflow').selectOption('PROCUREMENT');
    await expect(page.locator('text=Hồ sơ mua sắm lọc server')).toBeVisible();
    expect(requestedUrls.some((q) => q.includes('workflow=PROCUREMENT') && q.includes('page=0'))).toBe(true);

    // Lọc rỗng -> hiển thị Empty state & nút Xóa bộ lọc
    await page.locator('#filter-status').selectOption('REJECTED');
    await expect(page.locator('[data-testid="my-requests-empty"]')).toBeVisible();
    await page.getByRole('button', { name: 'Xóa bộ lọc' }).click();
    await expect(page.locator('text=Hồ sơ trang 1 (server)')).toBeVisible();

    // Server trả 403 -> hiển thị No Access (không hiện nhầm Empty state)
    force403 = true;
    await page.getByRole('button', { name: 'Làm mới' }).click();
    await expect(page.locator('[data-testid="my-requests-no-access"]')).toBeVisible();
  });

  test('Detail xử lý 403, refresh sau submit, không bind revision đã gửi vào working copy & hiển thị timeline placeholder', async ({ page }) => {
    let status: 'DRAFT' | 'PENDING' = 'DRAFT';
    let requestVersion = 0;
    let detailGetCount = 0;
    let revisionsGetCount = 0;

    await page.route('**/api/v1/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.endsWith('/api/v1/me')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '3',
            username: 'employee',
            email: 'employee@flowops.local',
            fullName: 'Trần Thị Nhân Viên',
            roles: ['ROLE_EMPLOYEE'],
          }),
        });
      }

      if (url.endsWith('/api/v1/workflows/available')) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }

      // 403 No-access cho hồ sơ không thuộc quyền
      if (url.endsWith('/api/v1/requests/999') && method === 'GET') {
        return route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'ACCESS_DENIED', message: 'Không có quyền xem hồ sơ 999' }),
        });
      }

      if (url.endsWith('/api/v1/requests/401') && method === 'GET') {
        detailGetCount += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '401',
            requestCode: status === 'PENDING' ? 'REQ-2026-000401' : null,
            workflowVersionId: '10',
            workflowName: 'Mua sắm thiết bị',
            formSchema: procurementSchema,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Test revision vs working copy',
            status,
            currentRevisionId: status === 'PENDING' ? '501' : null,
            currentRevisionNo: status === 'PENDING' ? 1 : null,
            formData:
              status === 'PENDING'
                ? { item: 'Thiết bị chính thức Rev1', amount: '15000000' }
                : {},
            // Cố tình trả workingCopyData khác để kiểm chứng màn sau submit KHÔNG bind vào working copy
            workingCopyData:
              status === 'PENDING'
                ? { item: 'WORKING_COPY_STALE_DO_NOT_SHOW', amount: '999' }
                : { item: 'Thiết bị chính thức Rev1', amount: '15000000' },
            firstSubmittedAt: status === 'PENDING' ? '2026-12-02T12:00:00Z' : null,
            lastSubmittedAt: status === 'PENDING' ? '2026-12-02T12:00:00Z' : null,
            requestVersion,
            editVersion: 1,
            flags: [],
            allowedActions: status === 'DRAFT' ? ['EDIT', 'SUBMIT', 'CANCEL', 'VIEW'] : ['VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/401/submit') && method === 'POST') {
        status = 'PENDING';
        requestVersion = 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '401',
            requestCode: 'REQ-2026-000401',
            workflowVersionId: '10',
            workflowName: 'Mua sắm thiết bị',
            formSchema: procurementSchema,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Test revision vs working copy',
            status: 'PENDING',
            currentRevisionId: '501',
            currentRevisionNo: 1,
            formData: { item: 'Thiết bị chính thức Rev1', amount: '15000000' },
            workingCopyData: { item: 'WORKING_COPY_STALE_DO_NOT_SHOW', amount: '999' },
            firstSubmittedAt: '2026-12-02T12:00:00Z',
            lastSubmittedAt: '2026-12-02T12:00:00Z',
            requestVersion: 1,
            editVersion: 1,
            flags: [],
            allowedActions: ['VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/401/revisions') && method === 'GET') {
        revisionsGetCount += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: '501',
              revisionNo: 1,
              submittedAt: '2026-12-02T12:00:00Z',
              submittedByName: 'Trần Thị Nhân Viên',
              changedFields: [],
              restartRequired: true,
              formData: { item: 'Thiết bị chính thức Rev1', amount: '15000000' },
            },
          ]),
        });
      }

      // Timeline API trả 404 để kiểm chứng Timeline placeholder theo API
      if (url.includes('/api/v1/requests/401/timeline') && method === 'GET') {
        return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      }

      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    // 1. Kiểm chứng No Access (403) ở trang detail
    await page.goto('/my-requests/999');
    await expect(page.locator('[data-testid="request-detail-no-access"]')).toBeVisible();

    // 2. Mở DRAFT 401 -> Submit -> Refresh detail + revisions -> Chỉ bind formData của Revision #1, không bind workingCopyData
    await page.goto('/my-requests/401');
    await expect(page.locator('#field-item')).toHaveValue('Thiết bị chính thức Rev1');
    const getsBeforeSubmit = detailGetCount;

    await page.getByRole('button', { name: 'Gửi phê duyệt' }).click();
    await expect(page.locator('text=REQ-2026-000401')).toBeVisible();

    // Refresh sau submit & revision history hiển thị
    expect(detailGetCount).toBeGreaterThan(getsBeforeSubmit);
    expect(revisionsGetCount).toBeGreaterThanOrEqual(1);
    await expect(page.locator('text=Revision #1')).toBeVisible();

    // Chỉ đọc revision đã gửi, tuyệt đối không hiện working copy stale
    await expect(page.locator('[data-field-key="item"]')).toContainText('Thiết bị chính thức Rev1');
    await expect(page.locator('text=WORKING_COPY_STALE_DO_NOT_SHOW')).not.toBeVisible();

    // Timeline placeholder theo API
    await expect(page.locator('[data-testid="request-timeline-placeholder"]')).toBeVisible();
  });
});
