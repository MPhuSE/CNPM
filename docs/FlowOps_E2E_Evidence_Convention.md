# FlowOps V21 — Kiểm thử trình duyệt và bằng chứng

Playwright dùng hai nhóm ca. Smoke kiểm tra giao diện với API mô phỏng. Nhóm `real-api` dùng giao diện, backend và PostgreSQL thật. Biến thể chứng từ gọi một bucket S3 riêng hoặc dịch vụ giả lập tương thích S3.

## Chạy

Trong `client`, cài phụ thuộc bằng `npm ci` và trình duyệt bằng `npx playwright install chromium`.

| Lệnh | Phạm vi |
|---|---|
| `npm run test:smoke` | Tương tác giao diện với dữ liệu và phản hồi API mô phỏng. |
| `npx playwright test e2e/real-api` | Các ca API thật. |
| `npm run test:e2e` | Cả smoke và API thật. |
| `npm run test:report` | Mở báo cáo HTML đã sinh. |

Mặc định Playwright mở Vite tại `http://localhost:5173`, chuyển `/api` tới backend tại cổng 8080. Đặt `FLOWOPS_DEV_API_TARGET` nếu backend chạy trên cổng khác. Nếu đã chạy frontend ở địa chỉ khác, đặt `FLOWOPS_E2E_BASE_URL` và cho phép đúng origin đó trên backend. Có thể đặt `FLOWOPS_E2E_BROWSER_CHANNEL=msedge` để dùng Edge đã cài và `FLOWOPS_E2E_VIDEO=off` để tắt ghi video.

## Chuẩn bị API thật

1. Chạy backend V21 với cơ sở dữ liệu kiểm thử và tài khoản mẫu đã được cấp mật khẩu. Các ca tạo mẫu, hồ sơ và tác vụ trong cơ sở dữ liệu đó.
2. Đặt hai biến `FLOWOPS_E2E_<VAI_TRÒ>_USER` và `FLOWOPS_E2E_<VAI_TRÒ>_PASS` cho `ADMIN`, `EMPLOYEE`, `MANAGER`, `FINANCE`, `IT`. Kiểm tra số ca bỏ qua trong báo cáo. Thiếu thông tin đăng nhập có thể khiến ca API thật bị bỏ qua.
3. Bật `FLOWOPS_E2E_ATTACHMENTS=true` để chạy nhánh tệp của ca bàn giao. Backend cần bucket riêng còn truy cập được và quyền đọc/ghi. CI tạo bucket bằng Moto để kiểm tra API S3; staging dùng kho của môi trường đích.
4. Ca API thật đăng nhập nhiều lần từ cùng IP. Trên backend kiểm thử riêng, có thể dùng `FLOWOPS_LOGIN_IP_LIMIT=200` để tránh bộ test tự chạm giới hạn. Kiểm tra chính sách giới hạn mặc định trong các test backend về xác thực.

## Lưu bằng chứng

- Test artifacts mặc định nằm trong `client/test-results/`. Báo cáo HTML ở `client/playwright-report/`. Dùng `FLOWOPS_E2E_EVIDENCE_DIR` để đổi chỗ lưu ảnh đính kèm phục vụ nghiệm thu.
- Mỗi lần nghiệm thu, lưu bản mã, môi trường, migration cuối cùng, lệnh, số ca đạt/lỗi/bỏ qua và liên kết report hoặc trace. Ghi rõ S3 mô phỏng hay hạ tầng thật.
- Tên ảnh nên nêu ca, thao tác và kết quả. Gắn bảng số liệu tải, sao lưu và khôi phục với đúng bản mã và môi trường đã chạy.
- Dùng dữ liệu thử trong ảnh và trace. Trước khi chia sẻ, kiểm tra các tệp không chứa thông tin xác thực hoặc hồ sơ thật.

[GitHub Actions](../.github/workflows/flowops-pr.yml) · [Ma trận nghiệm thu](Approved_Plan_Acceptance.md) · [Báo cáo V21](release_acceptance_report.md)
