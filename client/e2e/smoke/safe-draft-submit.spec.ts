import { test, expect } from '@playwright/test';

/**
 * Kiểm thử [S2][TV2] Tích hợp tạo/lưu nháp và submit an toàn (SCRUM-97):
 * - Lưu thiếu trường được (DRAFT)
 * - Gửi sai trả 400 / 422 hiển thị đúng field errors
 * - Double click không tạo trùng; timeout rồi retry giữ nguyên Idempotency-Key
 * - Xử lý 409 Conflict giữ lại phần đang nhập, tải lại version mới và yêu cầu xác nhận lại
 * - Xác nhận chuyển phiên bản bản nháp (POST /api/v1/requests/{id}/draft-version) khi WORKFLOW_VERSION_CLOSED
 */
test.describe('@smoke @TV2 @SCRUM-97 Tạo/lưu nháp và submit an toàn', () => {
  const schemaV1 = {
    fields: [
      { key: 'item', label: 'Thiết bị yêu cầu', type: 'text', required: true, maxLength: 100, affectsApproval: true },
      { key: 'amount', label: 'Tổng tiền', type: 'vnd', min: 1, required: true, affectsApproval: true },
      {
        key: 'category',
        label: 'Loại thiết bị',
        type: 'select',
        required: false,
        affectsApproval: true,
        options: [
          { label: 'Laptop', value: 'LAPTOP' },
          { label: 'Màn hình (Cũ)', value: 'LEGACY_MONITOR' },
        ],
      },
      { key: 'receiptUrl', label: 'Link chứng từ', type: 'url', required: false, affectsApproval: false },
    ],
  };

  const schemaV2 = {
    fields: [
      { key: 'item', label: 'Thiết bị yêu cầu', type: 'text', required: true, maxLength: 100, affectsApproval: true },
      { key: 'amount', label: 'Tổng tiền', type: 'vnd', min: 1, required: true, affectsApproval: true },
      {
        key: 'category',
        label: 'Loại thiết bị',
        type: 'select',
        required: false,
        affectsApproval: true,
        options: [{ label: 'Laptop', value: 'LAPTOP' }],
      },
      { key: 'costCenter', label: 'Mã trung tâm chi phí', type: 'text', required: true, maxLength: 40, affectsApproval: true },
      { key: 'receiptUrl', label: 'Link chứng từ', type: 'url', required: false, affectsApproval: false },
    ],
  };

  test('Double-click & retry sau timeout giữ nguyên Idempotency-Key và hiển thị lỗi 400/422', async ({ page }) => {
    let createCalls = 0;
    let patchCalls = 0;
    const submitIdempotencyKeys: string[] = [];
    let submitBehavior: 'BAD_REQUEST_400' | 'TIMEOUT_503' | 'VALIDATION_422' | 'OK' = 'BAD_REQUEST_400';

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

      if (url.endsWith('/api/v1/workflows/available') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: '1',
              code: 'PROCUREMENT',
              name: 'Mua sắm thiết bị',
              description: 'Mua sắm thiết bị CNTT',
              isActive: true,
              activeVersionNo: 1,
              activeVersionId: '10',
              formSchema: schemaV1,
              startStepKey: 'MANAGER',
              steps: [
                { stepKey: 'MANAGER', stepName: 'Quản lý duyệt', displayOrder: 1, assigneeType: 'REQUESTER_MANAGER', slaHours: 24, allowRequestChanges: true },
              ],
              transitions: [
                { fromStepKey: 'MANAGER', targetType: 'END_APPROVED', toStepKey: null, conditionExpression: {}, isDefault: true, priority: 1 },
              ],
            },
          ]),
        });
      }

      if (url.endsWith('/api/v1/requests') && method === 'POST') {
        createCalls += 1;
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '201',
            requestCode: null,
            workflowVersionId: '10',
            workflowCode: 'PROCUREMENT',
            workflowName: 'Mua sắm thiết bị',
            formSchema: schemaV1,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Đề xuất test idempotency',
            status: 'DRAFT',
            formData: {},
            workingCopyData: {},
            requestVersion: 0,
            editVersion: 0,
            flags: [],
            allowedActions: ['EDIT', 'SUBMIT', 'CANCEL', 'VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/201/draft') && method === 'PATCH') {
        patchCalls += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '201',
            requestCode: null,
            workflowVersionId: '10',
            workflowCode: 'PROCUREMENT',
            workflowName: 'Mua sắm thiết bị',
            formSchema: schemaV1,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Đề xuất test idempotency',
            status: 'DRAFT',
            formData: {},
            workingCopyData: { item: 'Laptop Pro', amount: '12000000' },
            requestVersion: 0,
            editVersion: 1,
            flags: [],
            allowedActions: ['EDIT', 'SUBMIT', 'CANCEL', 'VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/201/submit') && method === 'POST') {
        const key = route.request().headers()['idempotency-key'] || '';
        submitIdempotencyKeys.push(key);

        if (submitBehavior === 'BAD_REQUEST_400') {
          submitBehavior = 'TIMEOUT_503';
          return route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'BAD_REQUEST',
              message: 'Payload gửi yêu cầu sai định dạng',
              details: [{ field: 'title', reason: 'Tiêu đề chứa ký tự không hợp lệ từ backend' }],
            }),
          });
        }

        if (submitBehavior === 'TIMEOUT_503') {
          submitBehavior = 'VALIDATION_422';
          await new Promise((r) => setTimeout(r, 150));
          return route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'SERVICE_UNAVAILABLE',
              message: 'Máy chủ tạm thời quá tải',
            }),
          });
        }

        if (submitBehavior === 'VALIDATION_422') {
          submitBehavior = 'OK';
          return route.fulfill({
            status: 422,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'FORM_INVALID',
              message: 'Dữ liệu không đạt quy tắc nghiệp vụ',
              details: [{ field: 'formData.amount', reason: 'Vượt hạn mức quý hiện tại' }],
            }),
          });
        }

        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '201',
            requestCode: 'REQ-2026-000201',
            workflowVersionId: '10',
            workflowCode: 'PROCUREMENT',
            workflowName: 'Mua sắm thiết bị',
            formSchema: schemaV1,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Đề xuất test idempotency',
            status: 'PENDING',
            currentRevisionId: '301',
            currentRevisionNo: 1,
            formData: { item: 'Laptop Pro', amount: '12000000' },
            workingCopyData: null,
            requestVersion: 1,
            editVersion: 1,
            flags: [],
            allowedActions: ['VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/201') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '201',
            requestCode: 'REQ-2026-000201',
            workflowVersionId: '10',
            workflowCode: 'PROCUREMENT',
            workflowName: 'Mua sắm thiết bị',
            formSchema: schemaV1,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Đề xuất test idempotency',
            status: 'PENDING',
            currentRevisionId: '301',
            currentRevisionNo: 1,
            formData: { item: 'Laptop Pro', amount: '12000000' },
            workingCopyData: null,
            requestVersion: 1,
            editVersion: 1,
            flags: [],
            allowedActions: ['VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/201/revisions') && method === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }

      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    await page.goto('/my-requests/new');
    await page.locator('#create-request-title').fill('Đề xuất test idempotency');
    await page.locator('#field-item').fill('Laptop Pro');
    await page.locator('#field-amount').fill('12000000');

    // Double-click "Gửi yêu cầu" -> lock chặn phát sinh thêm request -> gặp 400 hiển thị lỗi field title
    const submitBtn = page.getByRole('button', { name: 'Gửi yêu cầu' });
    await submitBtn.dblclick();
    await expect(page.locator('text=Tiêu đề chứa ký tự không hợp lệ từ backend')).toBeVisible();
    expect(createCalls).toBe(1);
    expect(patchCalls).toBe(1);
    expect(submitIdempotencyKeys.length).toBe(1);

    // Gửi lại (dính 503 tạm thời) -> KHÔNG tạo draft mới và KHÔNG patch lại
    await submitBtn.click();
    await expect(page.getByRole('button', { name: 'Thử lại an toàn' })).toBeVisible();
    expect(createCalls).toBe(1);
    expect(patchCalls).toBe(1);
    expect(submitIdempotencyKeys.length).toBe(2);
    expect(submitIdempotencyKeys[1]).toBe(submitIdempotencyKeys[0]);

    // Bấm "Thử lại an toàn" -> giữ đúng cùng Idempotency-Key, gặp 422 map lỗi lên Tổng tiền
    await page.getByRole('button', { name: 'Thử lại an toàn' }).click();
    await expect(page.locator('text=Vượt hạn mức quý hiện tại')).toBeVisible();
    expect(submitIdempotencyKeys.length).toBe(3);
    expect(submitIdempotencyKeys[2]).toBe(submitIdempotencyKeys[0]);

    // Bấm Gửi lại lần cuối -> OK, vẫn không tạo trùng draft và giữ đúng Idempotency-Key
    await submitBtn.click();
    await expect(page).toHaveURL(/.*\/my-requests\/201/);
    expect(createCalls).toBe(1);
    expect(patchCalls).toBe(1);
    expect(submitIdempotencyKeys.length).toBe(4);
    expect(submitIdempotencyKeys[3]).toBe(submitIdempotencyKeys[0]);
  });

  test('409 Conflict giữ nguyên nội dung đang sửa & confirm draft-version migration bảo toàn dữ liệu', async ({ page }) => {
    let requestStatus: 'DRAFT' | 'PENDING' = 'DRAFT';
    let requestVersion = 1;
    let editVersion = 1;
    let activeSchema = schemaV1;
    let activeWorkflowVersionId = '10';
    let workingCopyData: Record<string, unknown> = {
      item: 'Laptop cũ',
      amount: '5000000',
      category: 'LEGACY_MONITOR',
      receiptUrl: 'https://drive.local/old.pdf',
    };
    let nextPatchReturns409 = true;
    let nextSubmitReturnsVersionClosed = true;
    let migratedVersionCalled = false;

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

      if (url.endsWith('/api/v1/workflows/available') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: '1',
              code: 'PROCUREMENT',
              name: 'Mua sắm thiết bị',
              description: 'Mua sắm thiết bị CNTT',
              isActive: true,
              activeVersionNo: 2,
              activeVersionId: '20',
              formSchema: schemaV2,
              startStepKey: 'MANAGER',
              steps: [],
              transitions: [],
            },
          ]),
        });
      }

      if (url.endsWith('/api/v1/requests/301') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '301',
            requestCode: requestStatus === 'PENDING' ? 'REQ-2026-000301' : null,
            workflowVersionId: activeWorkflowVersionId,
            workflowCode: 'PROCUREMENT',
            workflowName: 'Mua sắm thiết bị',
            formSchema: activeSchema,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Test 409 & draft-version',
            status: requestStatus,
            currentRevisionId: requestStatus === 'PENDING' ? '401' : null,
            currentRevisionNo: requestStatus === 'PENDING' ? 1 : null,
            formData: requestStatus === 'PENDING' ? workingCopyData : {},
            workingCopyData: requestStatus === 'PENDING' ? null : workingCopyData,
            requestVersion,
            editVersion,
            flags: [],
            allowedActions: requestStatus === 'DRAFT' ? ['EDIT', 'SUBMIT', 'CANCEL', 'VIEW'] : ['VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/301/draft') && method === 'PATCH') {
        if (nextPatchReturns409) {
          nextPatchReturns409 = false;
          requestVersion = 2;
          editVersion = 2;
          return route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'CONCURRENCY_CONFLICT',
              message: 'Phiên bản bản nháp đã thay đổi từ thiết bị khác',
            }),
          });
        }
        const body = JSON.parse(route.request().postData() || '{}');
        workingCopyData = body.formData;
        editVersion += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '301',
            requestCode: null,
            workflowVersionId: activeWorkflowVersionId,
            workflowCode: 'PROCUREMENT',
            workflowName: 'Mua sắm thiết bị',
            formSchema: activeSchema,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Test 409 & draft-version',
            status: 'DRAFT',
            formData: {},
            workingCopyData,
            requestVersion,
            editVersion,
            flags: [],
            allowedActions: ['EDIT', 'SUBMIT', 'CANCEL', 'VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/301/submit') && method === 'POST') {
        if (nextSubmitReturnsVersionClosed) {
          nextSubmitReturnsVersionClosed = false;
          return route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'WORKFLOW_VERSION_CLOSED',
              message: 'Phiên bản quy trình #10 đã ngừng nhận hồ sơ mới',
              details: [{ field: 'targetVersionId', reason: '20' }],
            }),
          });
        }
        requestStatus = 'PENDING';
        requestVersion += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '301',
            requestCode: 'REQ-2026-000301',
            workflowVersionId: activeWorkflowVersionId,
            workflowCode: 'PROCUREMENT',
            workflowName: 'Mua sắm thiết bị',
            formSchema: activeSchema,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Test 409 & draft-version',
            status: 'PENDING',
            currentRevisionId: '401',
            currentRevisionNo: 1,
            formData: workingCopyData,
            workingCopyData: null,
            requestVersion,
            editVersion,
            flags: [],
            allowedActions: ['VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/301/draft-version') && method === 'POST') {
        migratedVersionCalled = true;
        const headerKey = route.request().headers()['idempotency-key'];
        expect(headerKey).toBeTruthy();
        activeWorkflowVersionId = '20';
        activeSchema = schemaV2;
        requestVersion += 1;
        editVersion += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '301',
            requestCode: null,
            workflowVersionId: '20',
            workflowCode: 'PROCUREMENT',
            workflowName: 'Mua sắm thiết bị',
            formSchema: schemaV2,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Test 409 & draft-version',
            status: 'DRAFT',
            formData: {},
            workingCopyData: { item: 'MacBook Pro M4', amount: '5000000', receiptUrl: 'https://drive.local/old.pdf' },
            requestVersion,
            editVersion,
            flags: [],
            allowedActions: ['EDIT', 'SUBMIT', 'CANCEL', 'VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/301/revisions') && method === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }

      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    await page.goto('/my-requests/301');
    await expect(page.locator('#field-item')).toHaveValue('Laptop cũ');

    // 1. Sửa field -> Lưu nháp -> dính 409 -> tải lại dữ liệu -> giữ phần đã nhập
    await page.locator('#field-item').fill('MacBook Pro M4');
    await page.getByRole('button', { name: 'Lưu nháp' }).click();
    await expect(page.locator('text=Phiên bản bản nháp đã thay đổi từ thiết bị khác')).toBeVisible();

    await page.getByRole('button', { name: 'Tải lại dữ liệu' }).click();
    await expect(page.getByRole('button', { name: 'Giữ lại phần tôi đã nhập' })).toBeVisible();
    await page.getByRole('button', { name: 'Giữ lại phần tôi đã nhập' }).click();
    await expect(page.locator('#field-item')).toHaveValue('MacBook Pro M4');

    // 2. Bấm Gửi phê duyệt -> dính WORKFLOW_VERSION_CLOSED -> mở modal xác nhận chuyển phiên bản
    await page.getByRole('button', { name: 'Gửi phê duyệt' }).click();
    await expect(page.locator('text=Xác nhận cập nhật phiên bản cho bản nháp')).toBeVisible();
    await expect(page.locator('text=Giá trị đã chọn không còn trong danh sách mới')).toBeVisible();
    await expect(page.locator('text=Mã trung tâm chi phí')).toBeVisible();

    await page.getByRole('button', { name: 'Xác nhận chuyển phiên bản' }).click();
    expect(migratedVersionCalled).toBe(true);
    await expect(page.locator('#field-costCenter')).toBeVisible();
    await expect(page.locator('#field-item')).toHaveValue('MacBook Pro M4');

    // 3. Điền trường mới bắt buộc và gửi thành công
    await page.locator('#field-costCenter').fill('CC-ENG-01');
    await page.getByRole('button', { name: 'Gửi phê duyệt' }).click();
    await expect(page.locator('text=REQ-2026-000301')).toBeVisible();
  });
});
