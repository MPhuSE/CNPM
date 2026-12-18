# FlowOps MVP · V21

FlowOps quản lý đề xuất nội bộ và công việc theo quy trình. **Request** nhận và phê duyệt đề xuất. **Workflow** giao việc theo giai đoạn và theo dõi kết quả. **BPM** quản lý phiên bản mẫu, lưu đồ và bàn giao giữa hai khu.

Bản này dùng React 18, TypeScript, Vite, Java 21, Spring Boot 3.3.5 và PostgreSQL 16 trở lên. Flyway áp dụng migration đến V21. [Bộ tài liệu](docs/README.md) · [Kết quả nghiệm thu](docs/release_acceptance_report.md)

## Chạy trên máy phát triển

Cài JDK 21, Node.js 22 và PostgreSQL 16 trở lên. Nếu đã có PostgreSQL, bỏ qua lệnh Docker Compose và điền thông tin máy chủ đó trong `infra/.env`. Các lệnh bên dưới chạy PostgreSQL bằng Compose. Xem [runbook Docker](docs/FlowOps_Docker_Runbook.md) để chạy cả ba dịch vụ bằng container.

```powershell
if (-not (Test-Path infra/.env)) {
    Copy-Item infra/.env.example infra/.env
}
docker compose --env-file infra/.env -f infra/compose.yaml up -d postgres
```

Điền lại giá trị JDBC, tài khoản, mật khẩu và khóa JWT riêng có ít nhất 32 byte. Nếu dùng lại Docker volume, giữ thông tin đăng nhập phù hợp với volume.

Mở terminal ở thư mục `server` và chạy `.\mvnw.cmd spring-boot:run` trên Windows hoặc `./mvnw spring-boot:run` trên Linux và macOS. Profile `dev` đọc `../infra/.env`. [Health](http://localhost:8080/actuator/health) phải trả `UP`. [Swagger UI](http://localhost:8080/swagger-ui/index.html) mô tả API của bản đang chạy.

Mở terminal thứ hai ở thư mục `client`, chạy `npm ci` và `npm run dev`. [Mở FlowOps](http://localhost:5173/login). Vite chuyển tiếp `/api` sang backend tại cổng 8080. Nếu chạy backend ở cổng riêng, đặt `FLOWOPS_DEV_API_TARGET` trước khi chạy Vite. Nếu đổi origin frontend, cập nhật `FLOWOPS_CORS_ORIGINS`.

## Chạy thử

Đăng nhập bằng tài khoản được cấp cho môi trường demo. V7 tạo các tài khoản mẫu `admin`, `employee`, `approver`, `manager_alice`, `finance_bob` và `it_charlie`. Dùng [runbook quản trị](docs/Admin_Runbook.md) để cấp quyền truy cập. Mẫu **Mua thiết bị - Pilot** mô phỏng nhân viên gửi đề xuất, quản lý và tài chính duyệt, rồi BPM tạo việc cho IT. [Hướng dẫn pilot](docs/Workflow_V2_Pilot.md)

## Build và kiểm thử

| Việc | Lệnh và phạm vi |
|---|---|
| Backend | Trong `server`, chạy `.\mvnw.cmd verify` hoặc `./mvnw verify`. Test tích hợp dùng Docker/Testcontainers hoặc PostgreSQL riêng qua `FLOWOPS_TEST_POSTGRES_URL`, `FLOWOPS_TEST_POSTGRES_USER` và `FLOWOPS_TEST_POSTGRES_PASSWORD`. Tài khoản kiểm thử cần quyền tạo cơ sở dữ liệu. |
| Frontend | Trong `client`, chạy `npm ci` và `npm run build`. |
| Smoke và API thật | Chạy `npx playwright install chromium`, rồi `npm run test:smoke` hoặc `npm run test:e2e`. Chuẩn bị backend, cơ sở dữ liệu và tài khoản riêng trước khi chạy ca API thật. [Cấu hình E2E](docs/FlowOps_E2E_Evidence_Convention.md) |
| Chạy trên PR | GitHub Actions build backend, chạy kiểm thử trên PostgreSQL, chạy E2E API thật với bộ giả lập S3, rồi kiểm tra build và smoke frontend. [Workflow API](.github/workflows/flowops-pr.yml) · [CI](.github/workflows/ci.yml) |

Kiểm thử nâng cấp, cấu hình staging và quy trình sao lưu/khôi phục nằm trong [runbook](docs/Admin_Runbook.md) và [ma trận nghiệm thu V21](docs/Approved_Plan_Acceptance.md).
