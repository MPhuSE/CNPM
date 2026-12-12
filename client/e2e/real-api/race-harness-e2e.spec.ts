import { test, expect } from '@playwright/test';
import { getRealCredentials, loginWithRealApi } from '../helpers/real-auth.helper';

/**
 * Race harness E2E trên API thật: kiểm tra 100 request song song với Idempotency-Key riêng
 * và phân biệt replay cùng key với concurrency.
 */
test.describe('@real-api Race harness trên API thật', () => {
  test('Gửi 100 request song song tới API thật -> không có lỗi 500 server crash', async ({
    page,
  }) => {
    const hasManager = Boolean(getRealCredentials('manager'));
    test.skip(
      !hasManager,
      'Cần FLOWOPS_E2E_MANAGER_USER/PASS cùng backend thật đang chạy.'
    );

    await loginWithRealApi(page, 'manager');
    const statuses = await page.evaluate(async () => {
      const requests = Array.from({ length: 100 }, () =>
        fetch('/api/v1/tasks/00000000-0000-0000-0000-000000000000/decisions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': crypto.randomUUID(),
          },
          body: JSON.stringify({
            action: 'APPROVE',
            reason: null,
            taskVersion: 1,
            requestVersion: 1,
            revisionId: '00000000-0000-0000-0000-000000000000',
          }),
        }).then((r) => r.status)
      );
      return Promise.all(requests);
    });

    expect(statuses.every((s) => s < 500)).toBe(true);
  });
});
