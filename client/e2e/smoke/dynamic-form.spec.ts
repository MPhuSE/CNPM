import { test, expect } from '@playwright/test';

/**
 * Kiểm thử Dynamic Form từ pinned schema & giao diện Tạo / Chi tiết hồ sơ (SCRUM-19 / TV2)
 * Bao phủ:
 * - Chọn thẻ quy trình ở mục 01 -> đổi ngay form động (02) và lộ trình duyệt live (03)
 * - RHF/Zod 7 kiểu OpenAPI, VND string chính xác số lớn (> Number.MAX_SAFE_INTEGER)
 * - Draft vs Submit, API validation (422) vẫn là nguồn sự thật, chế độ chỉ đọc
 */
test.describe('@smoke @TV2 Dynamic Form từ pinned schema', () => {
  const procurementSchema = {
    fields: [
      { key: 'item', label: 'Thiết bị yêu cầu', type: 'text', required: true, maxLength: 50, affectsApproval: true },
      { key: 'quantity', label: 'Số lượng', type: 'number', integer: true, min: 1, max: 100, required: true, affectsApproval: true },
      { key: 'amount', label: 'Tổng tiền', type: 'vnd', min: 1, required: true, affectsApproval: true },
      { key: 'expenseDate', label: 'Ngày cần hàng', type: 'date', required: true, affectsApproval: true },
      {
        key: 'priority',
        label: 'Mức ưu tiên',
        type: 'select',
        required: true,
        affectsApproval: true,
        options: [
          { label: 'Thường', value: 'NORMAL' },
          { label: 'Khẩn cấp', value: 'URGENT' },
        ],
      },
      { key: 'hasWarranty', label: 'Có bảo hành', type: 'bool', required: true, affectsApproval: true },
      { key: 'receiptUrl', label: 'Link báo giá', type: 'url', required: false, affectsApproval: false },
    ],
  };

  const expenseSchema = {
    fields: [
      { key: 'expenseDate', label: 'Ngày chi', type: 'date', required: true, affectsApproval: true },
      { key: 'purpose', label: 'Mục đích chi', type: 'text', required: true, maxLength: 250, affectsApproval: true },
    ],
  };

  test('Đổi thẻ 01 cập nhật ngay 02 & 03, render đủ 7 kiểu OpenAPI, giữ VND lớn và map lỗi API', async ({ page }) => {
    const savedPayloads: any[] = [];
    let currentStatus: 'DRAFT' | 'PENDING' = 'DRAFT';
    let currentWorkingCopy: Record<string, unknown> = {};
    let currentFormData: Record<string, unknown> = {};
    let editVersion = 0;
    let requestVersion = 0;
    let failNextSubmitWithApi422 = true;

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
              description: 'Quy trình đề xuất mua sắm thiết bị CNTT',
              isActive: true,
              activeVersionNo: 2,
              activeVersionId: '99',
              formSchema: procurementSchema,
              startStepKey: 'MANAGER_APPROVAL',
              steps: [
                {
                  stepKey: 'MANAGER_APPROVAL',
                  stepName: 'Quản lý trực tiếp duyệt',
                  displayOrder: 1,
                  assigneeType: 'REQUESTER_MANAGER',
                  slaHours: 24,
                  allowRequestChanges: true,
                },
                {
                  stepKey: 'FINANCE_APPROVAL',
                  stepName: 'Ban Tài chính duyệt',
                  displayOrder: 2,
                  assigneeType: 'GROUP',
                  slaHours: 48,
                  allowRequestChanges: true,
                },
              ],
              transitions: [
                {
                  fromStepKey: 'MANAGER_APPROVAL',
                  targetType: 'STEP',
                  toStepKey: 'FINANCE_APPROVAL',
                  conditionExpression: { field: 'amount', op: 'GTE', value: '10000000' },
                  isDefault: false,
                  priority: 1,
                },
                {
                  fromStepKey: 'MANAGER_APPROVAL',
                  targetType: 'END_APPROVED',
                  toStepKey: null,
                  conditionExpression: {},
                  isDefault: true,
                  priority: 2,
                },
              ],
            },
            {
              id: '2',
              code: 'EXPENSE_REIMBURSEMENT',
              name: 'Hoàn chi phí',
              description: 'Hoàn ứng chi phí công tác',
              isActive: true,
              activeVersionNo: 1,
              activeVersionId: '100',
              formSchema: expenseSchema,
              startStepKey: 'MANAGER_APPROVAL',
              steps: [
                {
                  stepKey: 'MANAGER_APPROVAL',
                  stepName: 'Quản lý trực tiếp duyệt',
                  displayOrder: 1,
                  assigneeType: 'REQUESTER_MANAGER',
                  slaHours: 24,
                  allowRequestChanges: true,
                },
                {
                  stepKey: 'ACCOUNTING_APPROVAL',
                  stepName: 'Phòng Kế toán duyệt',
                  displayOrder: 2,
                  assigneeType: 'GROUP',
                  slaHours: 48,
                  allowRequestChanges: true,
                },
              ],
              transitions: [
                {
                  fromStepKey: 'MANAGER_APPROVAL',
                  targetType: 'STEP',
                  toStepKey: 'ACCOUNTING_APPROVAL',
                  conditionExpression: {},
                  isDefault: true,
                  priority: 1,
                },
              ],
            },
          ]),
        });
      }

      if (url.endsWith('/api/v1/requests') && method === 'POST') {
        const body = route.request().postDataJSON();
        expect(body.workflowVersionId).toBe('99');
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '101',
            requestCode: null,
            workflowVersionId: '99',
            workflowName: 'Mua sắm thiết bị',
            formSchema: procurementSchema,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: body.title,
            status: 'DRAFT',
            formData: null,
            workingCopyData: {},
            requestVersion: 0,
            editVersion: 0,
            flags: [],
            allowedActions: ['EDIT', 'SUBMIT', 'CANCEL', 'VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/101') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '101',
            requestCode: currentStatus === 'PENDING' ? 'REQ-2026-000101' : null,
            workflowVersionId: '99',
            workflowName: 'Mua sắm thiết bị',
            formSchema: procurementSchema,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Đề xuất kiểm thử dynamic form',
            status: currentStatus,
            currentRevisionId: currentStatus === 'PENDING' ? '201' : null,
            currentRevisionNo: currentStatus === 'PENDING' ? 1 : null,
            formData: currentFormData,
            workingCopyData: currentStatus === 'DRAFT' ? currentWorkingCopy : null,
            requestVersion,
            editVersion,
            flags: [],
            allowedActions: currentStatus === 'DRAFT' ? ['EDIT', 'SUBMIT', 'CANCEL', 'VIEW'] : ['VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/101/revisions') && method === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }

      if (url.endsWith('/api/v1/requests/101/draft') && method === 'PATCH') {
        const body = route.request().postDataJSON();
        savedPayloads.push(body.formData);
        currentWorkingCopy = body.formData;
        editVersion += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '101',
            requestCode: null,
            workflowVersionId: '99',
            workflowName: 'Mua sắm thiết bị',
            formSchema: procurementSchema,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Đề xuất kiểm thử dynamic form',
            status: 'DRAFT',
            formData: null,
            workingCopyData: currentWorkingCopy,
            requestVersion,
            editVersion,
            flags: [],
            allowedActions: ['EDIT', 'SUBMIT', 'CANCEL', 'VIEW'],
          }),
        });
      }

      if (url.endsWith('/api/v1/requests/101/submit') && method === 'POST') {
        if (failNextSubmitWithApi422) {
          failNextSubmitWithApi422 = false;
          return route.fulfill({
            status: 422,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'WORKFLOW_VALIDATION_FAILED',
              message: 'Dữ liệu quy trình không hợp lệ',
              details: [
                { field: 'formData.amount', reason: 'Vượt hạn mức phê duyệt từ backend' },
              ],
            }),
          });
        }

        currentStatus = 'PENDING';
        currentFormData = { ...currentWorkingCopy };
        requestVersion += 1;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '101',
            requestCode: 'REQ-2026-000101',
            workflowVersionId: '99',
            workflowName: 'Mua sắm thiết bị',
            formSchema: procurementSchema,
            requesterId: '3',
            requesterName: 'Trần Thị Nhân Viên',
            title: 'Đề xuất kiểm thử dynamic form',
            status: 'PENDING',
            currentRevisionId: '201',
            currentRevisionNo: 1,
            formData: currentFormData,
            workingCopyData: null,
            requestVersion,
            editVersion,
            flags: [],
            allowedActions: ['VIEW'],
          }),
        });
      }

      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    });

    // Bước 0: Mở /my-requests/new -> tự chọn quy trình đầu tiên và render ngay 02 & 03
    await page.goto('/my-requests/new');
    await expect(page.locator('text=01 / CHỌN QUY TRÌNH NGHIỆP VỤ')).toBeVisible();
    await expect(page.locator('#field-item')).toBeVisible();
    await expect(page.locator('[data-field-key="amount"] [data-affects-approval="true"]')).toContainText('Ảnh hưởng phê duyệt');
    await expect(page.locator('[data-field-key="receiptUrl"] [data-affects-approval="false"]')).toContainText('Không ảnh hưởng duyệt');
    await expect(page.getByTestId('routing-preview-steps')).toContainText('Ban Tài chính duyệt');
    await expect(page.getByTestId('routing-preview-steps')).toContainText('Chưa kích hoạt');

    // Bấm thẻ "Hoàn chi phí" -> 02 và 03 đổi ngay lập tức
    await page.getByRole('button', { name: /Hoàn chi phí/i }).click();
    await expect(page.locator('#field-purpose')).toBeVisible();
    await expect(page.locator('#field-item')).not.toBeVisible();
    await expect(page.getByTestId('routing-preview-steps')).toContainText('Phòng Kế toán duyệt');

    // Quay lại thẻ "Mua sắm thiết bị" -> gõ số tiền >= 10M -> Ban Tài chính chuyển "Đang kích hoạt"
    await page.getByRole('button', { name: /Mua sắm thiết bị/i }).click();
    await expect(page.locator('#field-amount')).toBeVisible();
    await page.locator('#field-amount').fill('10000000');
    await expect(page.getByTestId('routing-preview-steps')).toContainText('Đang kích hoạt');

    // Điền tiêu đề và lưu nháp từ /my-requests/new -> chuyển sang /my-requests/101
    await page.locator('#create-request-title').fill('Đề xuất kiểm thử dynamic form');
    await page.getByRole('button', { name: 'Lưu nháp' }).click();

    await expect(page).toHaveURL(/.*\/my-requests\/101/);
    await expect(page.locator('h1')).toContainText('Đề xuất kiểm thử dynamic form');
    await expect(page.locator('text=Sơ đồ tiến trình xử lý')).toBeVisible();

    // 1. Render đủ 7 loại trường & Số lượng + Tổng tiền hiển thị đúng
    for (const field of procurementSchema.fields) {
      await expect(page.locator(`[data-field-key="${field.key}"][data-field-type="${field.type}"]`)).toBeVisible();
    }
    await expect(page.locator('[data-field-row="quantity+amount"]')).toBeVisible();

    // 2. Lưu nháp thiếu trường được phép (URL sai bị chặn, URL đúng hiển thị badge HTTPS Hợp lệ + lưu được)
    await page.locator('#field-item').fill('Máy chủ AI');
    await page.locator('#field-receiptUrl').fill('http://insecure.local/quote.pdf');
    await page.getByRole('button', { name: 'Lưu nháp' }).click();
    await expect(page.locator('text=Link báo giá phải là URL https:// hợp lệ')).toBeVisible();

    await page.locator('#field-receiptUrl').fill('https://docs.example.com/quote.pdf');
    await expect(page.locator('text=HTTPS Hợp lệ')).toBeVisible();
    await page.getByRole('button', { name: 'Lưu nháp' }).click();
    await expect(page.locator('text=Đã lưu dữ liệu biểu mẫu.')).toBeVisible();

    // 3. Submit thiếu required -> Zod chặn inline
    await page.locator('#field-amount').fill('');
    await page.getByRole('button', { name: 'Gửi phê duyệt' }).click();
    await expect(page.locator('text=Vui lòng nhập Tổng tiền')).toBeVisible();

    // 4. Nhập đủ 7 kiểu với số tiền VND cực lớn > Number.MAX_SAFE_INTEGER
    const hugeVnd = '9007199254740993123456';
    await page.locator('#field-quantity').fill('2');
    await page.getByRole('button', { name: 'Tăng Số lượng' }).click(); // 2 -> 3 qua stepper
    await page.locator('#field-amount').fill(hugeVnd);
    await expect(page.locator('text=9.007.199.254.740.993.123.456')).toBeVisible();
    await page.locator('#field-expenseDate').fill('2026-12-01');
    await page.locator('#field-priority').selectOption('URGENT');
    await page.locator('#field-hasWarranty').selectOption('false');

    // 5. Gửi lần 1 -> API trả 422 -> hiển thị lỗi ngay tại trường amount (API là validation nguồn)
    await page.getByRole('button', { name: 'Gửi phê duyệt' }).click();
    await expect(page.locator('text=Vượt hạn mức phê duyệt từ backend')).toBeVisible();

    // Kiểm tra payload gửi lên API giữ nguyên chuỗi VND chính xác và kiểu number/boolean chuẩn
    const lastSaved = savedPayloads[savedPayloads.length - 1];
    expect(typeof lastSaved.amount).toBe('string');
    expect(lastSaved.amount).toBe(hugeVnd);
    expect(lastSaved.quantity).toBe(3);
    expect(lastSaved.hasWarranty).toBe(false);

    // 6. Gửi lần 2 thành công -> chuyển sang chế độ chỉ đọc (revision snapshot)
    await page.getByRole('button', { name: 'Gửi phê duyệt' }).click();
    await expect(page.locator('text=Dữ liệu revision đã gửi (chỉ đọc)')).toBeVisible();
    await expect(page.locator('[data-field-key="amount"]')).toContainText('9.007.199.254.740.993.123.456');
    await expect(page.locator('[data-field-key="priority"]')).toContainText('Khẩn cấp');
    await expect(page.locator('[data-field-key="hasWarranty"]')).toContainText('Không');
    await expect(page.locator('[data-field-key="expenseDate"]')).toContainText('01/12/2026');
  });
});
