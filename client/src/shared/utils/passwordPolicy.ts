export const MIN_PASSWORD_CODE_POINTS = 15;
export const MAX_PASSWORD_UTF8_BYTES = 72;

export function countUnicodeCodePoints(value: string): number {
  return Array.from(value).length;
}

export function countUtf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Validates new password according to backend NewPasswordPolicy (SCRUM-75):
 * - At least 15 Unicode code points
 * - At most 72 UTF-8 bytes (BCrypt limit)
 * - No trimming of leading/trailing whitespace
 */
export function validateNewPassword(password: string): string | null {
  if (!password) {
    return 'Mật khẩu khởi tạo không được để trống.';
  }
  if (countUnicodeCodePoints(password) < MIN_PASSWORD_CODE_POINTS) {
    return `Mật khẩu phải có tối thiểu ${MIN_PASSWORD_CODE_POINTS} ký tự Unicode.`;
  }
  if (countUtf8Bytes(password) > MAX_PASSWORD_UTF8_BYTES) {
    return `Mật khẩu không được vượt quá ${MAX_PASSWORD_UTF8_BYTES} byte UTF-8.`;
  }
  return null;
}
