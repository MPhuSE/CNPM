# FlowOps

FlowOps quản lý đề xuất nội bộ và công việc theo quy trình. **Request** tiếp nhận và phê duyệt đề xuất. **Workflow** giao việc và theo dõi thực hiện. **BPM** thiết kế, xuất bản và tự động bàn giao giữa hai khu.

Bản bàn giao local dùng React 18, TypeScript, Vite, Java 21, Spring Boot 3.3.5 và PostgreSQL. Flyway áp dụng các migration đến V11.

## Khởi chạy local

### PostgreSQL

Dùng PostgreSQL local đã có hoặc bật PostgreSQL 16 bằng Docker Compose. Tạo `infra/.env` từ template khi chạy lần đầu. Điền đúng URL JDBC, database, người dùng và mật khẩu theo môi trường đang sử dụng. Dùng khóa JWT riêng có độ dài tối thiểu 32 byte.

```powershell
if (-not (Test-Path .\infra\.env)) {
    Copy-Item .\infra\.env.example .\infra\.env
}
docker compose --env-file .\infra\.env -f .\infra\compose.yaml up -d postgres
```

Khi dùng PostgreSQL đã chạy sẵn, cấu hình `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME` và `SPRING_DATASOURCE_PASSWORD` trong `infra/.env` theo database đó. Giữ thông tin đăng nhập của Docker volume hiện có khi tái sử dụng volume.

### Backend

Mở terminal ở thư mục gốc. Backend cần Java 21 và tự đọc `../infra/.env` khi chạy với profile `dev` từ thư mục `server`.

```powershell
cd server
java -version
.\mvnw.cmd spring-boot:run
```

Linux và macOS dùng `./mvnw spring-boot:run`. Khi khởi động xong, [Actuator health](http://localhost:8080/actuator/health) trả trạng thái `UP`. [Swagger UI](http://localhost:8080/swagger-ui/index.html) mô tả endpoint theo backend đang chạy.

### Frontend

Mở terminal thứ hai ở thư mục gốc.

```powershell
cd client
npm.cmd ci
npm.cmd run dev
```

Mở [FlowOps](http://localhost:5173/login). Vite chuyển tiếp `/api` sang backend cổng 8080. Nếu đổi URL frontend, đồng bộ `FLOWOPS_CORS_ORIGINS`.

## Dùng thử

Đăng nhập bằng tài khoản được cấp cho môi trường demo. V7 tạo các tên mẫu `admin`, `employee`, `approver`, `manager_alice`, `finance_bob` và `it_charlie`. Database mới cần được cấp mật khẩu demo hợp lệ theo quy trình quản trị môi trường.

Nếu đã có mẫu **Mua thiết bị - Pilot**, nhân viên gửi đề xuất, quản lý và tài chính duyệt, sau đó BPM tạo nhiệm vụ bàn giao cho IT. Cách cấu hình mẫu trên database mới và chạy từng bước nằm trong [hướng dẫn pilot](docs/Workflow_V2_Pilot.md).

## Kiểm thử

- Backend: trong `server`, chạy `./mvnw test` hoặc `mvnw.cmd test` trên Windows. Mặc định sử dụng Testcontainers qua Docker. Để dùng PostgreSQL 16 trở lên đã chạy sẵn, đặt `FLOWOPS_TEST_POSTGRES_URL`, `FLOWOPS_TEST_POSTGRES_USER` và `FLOWOPS_TEST_POSTGRES_PASSWORD`. URL trỏ đến database điều khiển, tài khoản cần quyền tạo database kiểm thử. Mỗi lớp tự tạo và dọn database riêng.
- Frontend: trong `client`, chạy `npm run build` và `npx playwright install chromium`. Dùng `npm run test:smoke` để chạy các ca UI với API giả lập hoặc `npm run test:e2e` để chạy cả các ca dùng API thật.
- E2E API thật đọc `FLOWOPS_E2E_*_USER` và `FLOWOPS_E2E_*_PASS` cho `ADMIN`, `EMPLOYEE`, `MANAGER`, `FINANCE`, `IT`. Dùng database kiểm thử vì các ca tạo hồ sơ và mẫu. Nếu frontend kiểm thử đã chạy ở URL riêng, đặt `FLOWOPS_E2E_BASE_URL` và cấu hình origin tương ứng trên backend. Có thể dùng `FLOWOPS_E2E_BROWSER_CHANNEL=msedge` và `FLOWOPS_E2E_VIDEO=off` nếu đang dùng Edge có sẵn.
- Bằng chứng Playwright lưu mặc định trong `client/test-results/evidence`. Đặt `FLOWOPS_E2E_EVIDENCE_DIR` khi cần vị trí khác. [Báo cáo nghiệm thu](docs/release_acceptance_report.md)

## Tài liệu

- [Mục lục bàn giao](docs/README.md)
- [Thiết kế hiện hành và thay đổi so với SRS ban đầu](docs/FlowOps_System_Design.md)
- [Hướng dẫn nhân viên](docs/Employee_Quickstart_Guide.md) và [runbook quản trị](docs/Admin_Runbook.md)
- [OpenAPI](docs/openapi.yaml) và [migration PostgreSQL](server/src/main/resources/db/migration)
