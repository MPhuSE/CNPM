/**
 * Sprint 3 (TV2) — Context placeholders & open policy markers.
 *
 * IMPORTANT:
 * - Actual account mapping for TV2 is pending confirmation from Owner/Leader.
 *   Do NOT guess or hardcode name, email, username, or user_id for TV2.
 * - All live principal identity, roles, and permissions MUST come from GET /api/v1/me
 *   and server authorization policies.
 */
export const TV2_PRINCIPAL_CONTEXT = {
  roleSlot: 'TV2' as const,
  accountMappingStatus: 'PENDING_ACCOUNT_MAPPING' as const,
  userIdPlaceholder: null as string | null,
  usernamePlaceholder: '${TV2_USERNAME_PENDING}' as const,
  emailPlaceholder: '${TV2_EMAIL_PENDING}' as const,
} as const;

export type OpenPolicyDecisionCode = 'DEC01' | 'DEC02' | 'TBD07';

export interface OpenPolicyDecision {
  code: OpenPolicyDecisionCode;
  status: 'OPEN';
  tag: '[TBD-OPEN]';
  summary: string;
  interimBehavior: string;
}

export const OPEN_POLICY_DECISIONS: Record<OpenPolicyDecisionCode, OpenPolicyDecision> = {
  DEC01: {
    code: 'DEC01',
    status: 'OPEN',
    tag: '[TBD-OPEN]',
    summary:
      'Chính sách phân loại trường cho phép bổ sung tiếp tục (affectsApproval=false) và xử lý gửi lại khi không đổi dữ liệu.',
    interimBehavior:
      'Mặc định coi mọi trường chưa phân loại là ảnh hưởng phê duyệt (restart); quyết định restart/continue chính thức do server trả về.',
  },
  DEC02: {
    code: 'DEC02',
    status: 'OPEN',
    tag: '[TBD-OPEN]',
    summary: 'Chính sách người thay thế khi USER hoặc quản lý nguồn không còn hợp lệ.',
    interimBehavior: 'Giữ NEEDS_ASSIGNMENT; Admin điều phối theo thẩm quyền hợp lệ.',
  },
  TBD07: {
    code: 'TBD07',
    status: 'OPEN',
    tag: '[TBD-OPEN]',
    summary: 'Quyền đọc hồ sơ/task sau khi người duyệt đã ra quyết định hoặc quyền thay đổi.',
    interimBehavior:
      'Chỉ áp dụng quyền hiện tại từ server; lịch sử thông báo và timeline không tự cấp quyền truy cập.',
  },
};
