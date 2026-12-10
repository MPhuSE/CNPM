import { expect, Page } from '@playwright/test';

export type RealActorKey = 'employee' | 'manager' | 'finance' | 'it' | 'admin';

export interface RealCredentials {
  username: string;
  password: string;
}

/**
 * Real-API credential lookup from environment variables.
 * TV2 personal account mapping is intentionally NOT hardcoded here ([TV2-PENDING-MAP]).
 * Never fall back to mock JWT tokens or localStorage stubs in acceptance tests.
 */
export function getRealCredentials(actor: RealActorKey): RealCredentials | null {
  const envMap: Record<RealActorKey, { userKey: string; passKey: string }> = {
    employee: { userKey: 'FLOWOPS_E2E_EMPLOYEE_USER', passKey: 'FLOWOPS_E2E_EMPLOYEE_PASS' },
    manager: { userKey: 'FLOWOPS_E2E_MANAGER_USER', passKey: 'FLOWOPS_E2E_MANAGER_PASS' },
    finance: { userKey: 'FLOWOPS_E2E_FINANCE_USER', passKey: 'FLOWOPS_E2E_FINANCE_PASS' },
    it: { userKey: 'FLOWOPS_E2E_IT_USER', passKey: 'FLOWOPS_E2E_IT_PASS' },
    admin: { userKey: 'FLOWOPS_E2E_ADMIN_USER', passKey: 'FLOWOPS_E2E_ADMIN_PASS' },
  };

  const keys = envMap[actor];
  const username = process.env[keys.userKey];
  const password = process.env[keys.passKey];
  if (!username || !password) return null;
  return { username, password };
}

/**
 * Performs real UI login against POST /api/v1/auth/login (no mock tokens).
 */
export async function loginWithRealApi(page: Page, actor: RealActorKey): Promise<void> {
  const creds = getRealCredentials(actor);
  if (!creds) {
    throw new Error(
      `Thiếu biến môi trường đăng nhập thật cho actor "${actor}". Không dùng mock cho nghiệm thu Sprint 4.`
    );
  }

  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập').fill(creds.username);
  await page.getByLabel('Mật khẩu').fill(creds.password);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

/**
 * Captures evidence screenshot following docs/FlowOps_E2E_Evidence_Convention.md.
 */
export async function captureSprint4Evidence(
  page: Page,
  caseName: string,
  status: 'PASS' | 'FAIL' = 'PASS'
): Promise<string> {
  const filePath = `e2e-evidence/TV2_S4_${caseName}_${status}.png`;
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
}
