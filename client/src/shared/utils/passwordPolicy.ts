export const MIN_PASSWORD_CODE_POINTS = 15;
export const MAX_PASSWORD_UTF8_BYTES = 72;

/**
 * Đếm số lượng Unicode code point thực tế trong chuỗi.
 * Dùng Array.from(value) thay cho value.length để đếm đúng các ký tự ngoài Basic Multilingual Plane
 * (ví dụ: emoji như 😀 chỉ tính là 1 code point thay vì 2 UTF-16 code unit).
 */
export function countUnicodeCodePoints(value: string): number {
  return Array.from(value).length;
}

/**
 * Đếm kích thước chuỗi theo số byte khi mã hóa UTF-8.
 * Dùng để kiểm tra giới hạn 72 byte của BCrypt (ký tự tiếng Việt có dấu tốn 2–3 byte, emoji tốn 4 byte).
 */
export function countUtf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Kiểm tra tính hợp lệ của mật khẩu mới theo chính sách NewPasswordPolicy ở backend
 * - Tối thiểu 15 Unicode code point
 * - Tối đa 72 byte UTF-8 (giới hạn của BCrypt)
 * - Không cắt bỏ (trim) khoảng trắng ở đầu hoặc cuối mật khẩu
 * Trả về chuỗi thông báo lỗi nếu không hợp lệ, hoặc null nếu hợp lệ.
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
