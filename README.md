# FlowOps

FlowOps quản lý đề xuất nội bộ và công việc theo quy trình. **Request** tiếp nhận và phê duyệt đề xuất. **Workflow** giao việc và theo dõi thực hiện. **BPM** thiết kế, xuất bản và tự động bàn giao giữa hai khu.

Bản bàn giao local dùng React 18, TypeScript, Vite, Java 21, Spring Boot 3.3.5 và PostgreSQL. Flyway áp dụng các migration đến V11.

> **Nguyên tắc chống tự duyệt (Anti-Self-Approval):** Người tạo hồ sơ tuyệt đối không thể claim hoặc approve bất kỳ nhiệm vụ nào thuộc chính hồ sơ của mình, kể cả khi giữ vai trò Approver hoặc Trưởng bộ phận.

---

## 3. Khởi chạy hệ thống

### Docker Compose đầy đủ

```bash
# Chạy ở thư mục gốc CNPM.
test -f infra/.env || (umask 077; cp infra/.env.example infra/.env)
# Điền SPRING_DATASOURCE_PASSWORD và JWT secret riêng vào infra/.env trước khi chạy.
# Có thể dùng openssl rand -hex 48 để tạo JWT secret.
docker compose --env-file infra/.env -f infra/compose.yaml up -d --build --wait
docker compose --env-file infra/.env -f infra/compose.yaml ps
curl -fsS http://localhost:8080/actuator/health
```

Mở `http://localhost:5173` để vào Nginx. Nginx chuyển `/api/` tới `server:8080` trên mạng Compose. Server chạy `prod`, vào PostgreSQL qua `postgres:5432`, và đặt refresh cookie `Secure`. Dùng `localhost` cho demo loopback. Nếu triển khai qua hostname khác, cung cấp HTTPS và khai báo đúng Origin trình duyệt. PostgreSQL phải trả lời `SELECT 1` trước khi API khởi động. Nginx chờ API qua `/actuator/health`, rồi healthcheck trang chủ.

Compose project mặc định tiếp tục dùng volume hiện có của project. Giữ DB name, user và password khớp volume cũ, vì biến `POSTGRES_PASSWORD` chỉ khởi tạo password trên volume mới. `FLOWOPS_DB_HOST_PORT`, `FLOWOPS_API_HOST_PORT` và `FLOWOPS_WEB_HOST_PORT` đặt cổng loopback. Khi đổi cổng web, cập nhật `FLOWOPS_CORS_ORIGINS` theo URL mới.

### Chỉ chạy PostgreSQL, dùng Spring Boot và Vite trên host

```bash
docker compose --env-file infra/.env -f infra/compose.yaml up -d --wait postgres
cd server
java -version
./mvnw spring-boot:run
```

Trên Windows, chạy `.\mvnw.cmd spring-boot:run` trong PowerShell. Profile `dev` tự đọc `../infra/.env` từ thư mục `server`. Backend mặc định ở `http://localhost:8080`, Swagger UI ở `/swagger-ui/index.html`. Flyway áp dụng các migration đến V11 trên DB mới.

Từ thư mục gốc, kiểm tra Flyway trên DB Compose sau khi backend khởi động.

```bash
docker compose --env-file infra/.env -f infra/compose.yaml exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT installed_rank, version, description, success FROM flyway_schema_history ORDER BY installed_rank"'
curl -fsS http://localhost:8080/actuator/health
```

`./mvnw clean verify -Dapi.version=1.44` chạy trên PostgreSQL tạm của Testcontainers. Docker Desktop trên Mac có thể cần `DOCKER_HOST=unix://$HOME/.docker/run/docker.sock`. Thứ tự và các tùy chọn chạy trong CI nằm trong [workflow](.github/workflows/ci.yml).

Mở tab riêng để chạy Vite từ `client/` khi dùng backend trên host.

```bash
npm ci
npm run dev
```

### QA cách ly và diễn tập backup/restore

- Dùng project riêng tên `flowops-qa-*`, file env riêng có `FLOWOPS_ENVIRONMENT=qa`, DB nguồn tên `flowops_qa_*` và ba cổng loopback chưa sử dụng. Compose tạo network và volume theo tên project. Cấp riêng năm tài khoản QA theo vai trò Employee, Manager, Finance, IT và Admin. Chỉ đặt lại mật khẩu seed trên DB QA mới, giữ quan hệ manager và approval group. Giữ secrets, archive và trace ngoài checkout.
- Real-API nhận `FLOWOPS_E2E_BASE_URL` là URL của Nginx QA. Từ `client/`, chạy `npm ci`, `npx --no-install playwright install chromium`, rồi `npx --no-install playwright test e2e/real-api` với năm cặp `FLOWOPS_E2E_<ACTOR>_USER/PASS`. `npm run test:smoke` trong CI dùng API fixture. API Smoke dùng URL API và `FLOWOPS_ORIGIN` đúng với URL Nginx. Chạy k6 sau kiểm thử chức năng với tài khoản Employee và Approver QA, rồi đối chiếu trạng thái hồ sơ do workload tạo.
- `backup.sh` tạo archive PostgreSQL custom format với quyền hạn chế. `restore.sh` yêu cầu archive tin cậy và tên DB chưa tồn tại bắt đầu bằng `flowops_qa_restore_`. Đối soát Flyway history, requests, revisions, approvals, audit, notifications và events giữa snapshot nguồn và DB phục hồi. **DEC04 vẫn OPEN** cho lịch, retention, RPO và RTO.

```bash
scripts/backup.sh "$QA_PROJECT" "$QA_ENV_FILE" flowops_qa_source "$QA_OUTPUT/flowops.dump"
scripts/restore.sh "$QA_PROJECT" "$QA_ENV_FILE" "$QA_OUTPUT/flowops.dump" flowops_qa_restore_drill
```

Xem [ma trận nghiệm thu](docs/sprint4_acceptance_test_matrix.md) và [báo cáo release](docs/release_acceptance_report.md) để đối chiếu phiên kiểm chứng và artifact.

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
- [Thiết kế hiện hành](docs/FlowOps_System_Design.md)
- [Hướng dẫn nhân viên](docs/Employee_Quickstart_Guide.md) và [runbook quản trị](docs/Admin_Runbook.md)
- [OpenAPI](docs/openapi.yaml) và [migration PostgreSQL](server/src/main/resources/db/migration)

## SCRUM-75 — auth session

- Browser auth commands (`POST /api/v1/auth/login|refresh|logout|password`) require an exact allowed `Origin` and `X-FlowOps-CSRF: 1`. The refresh secret is only in the `flowops_refresh` cookie (HttpOnly, SameSite=Lax, host-only, path `/api/v1/auth`); access token stays in frontend memory. Business APIs authenticate only the Bearer token.
- Login returns `accessToken` and `user`; refresh returns `accessToken`. Logout and password change return 204. `/api/v1/me` retains the current user JSON. See [partial auth OpenAPI](docs/openapi.yaml) and [auth decisions](docs/decisions.md).
- Development profile uses localhost CORS and an explicitly development-only signing key. For production set `SPRING_PROFILES_ACTIVE=prod`, a private `FLOWOPS_JWT_SECRET` of at least 32 bytes, exact `FLOWOPS_CORS_ORIGINS`, HTTPS, and `FLOWOPS_COOKIE_SECURE=true`. The base configuration has no JWT secret or CORS fallback. Session TTL is `flowops.jwt.refresh-token-expiration-ms` (default 7 days); access TTL is 15 minutes and is capped at session expiry.
- Provisional TBD09 values: BCrypt strength 12, 5 failed logins per username and 30 total attempts per remote IP per 15 minutes, configurable by `FLOWOPS_BCRYPT_STRENGTH`, `FLOWOPS_LOGIN_ACCOUNT_LIMIT`, `FLOWOPS_LOGIN_IP_LIMIT`, `FLOWOPS_LOGIN_WINDOW_SECONDS`, `FLOWOPS_LOGIN_MAX_ENTRIES`. IP uses the servlet remote address without trusting `X-Forwarded-For`. Counters are bounded process-local memory; restart resets them and instances do not share state.
- Run backend tests with `cd server && ./mvnw clean verify -Dapi.version=1.44` (Windows: `mvnw.cmd clean verify -Dapi.version=1.44`). The wrapper pins Maven 3.9.14. On Docker Desktop 29 in this environment, set `DOCKER_HOST=unix://$HOME/.docker/run/docker.sock` for Testcontainers.
- Provision a valid password for each demo account before use. Those Leader-added credentials are not an auth acceptance criterion; Owner/Leader must resolve demo fixtures separately. Auth tests use an isolated short legacy password fixture.

## SCRUM-76 — organization management (partial)

- Admin Bearer APIs: `GET/POST /api/v1/users|departments|approval-groups` and `PATCH /api/v1/users/{id}|departments/{id}|approval-groups/{id}`. See [partial OpenAPI](docs/openapi.yaml) and [approved decisions/dependencies](docs/decisions.md).
- User creation requires Admin-provided initial password (15 Unicode code points minimum, 72 UTF-8 bytes maximum), username, email, full name and one or more of the three fixed roles. A successful user PATCH requires the current `lockVersion`. To replace group members from the group API, send `memberIds` and a `memberVersions` object containing current user versions for each changed member.
- User disable revokes all sessions; role/active/membership changes write append-only audit entries. Mutations needing task invalidation return `503 TASK_IMPACT_UNAVAILABLE` and roll back until the approvals owner connects the same-transaction task impact adapter. No task is automatically reassigned.
- V9 advances M1 identity sequences after V7's explicit seed IDs; department/group mapping matches the baseline schema without `lock_version`. Existing Flyway migrations and DB volumes remain unchanged.

## SCRUM-24 — SLA và thông báo in-app

- `flowops.scheduler.sla-check-enabled` bật scheduler, `flowops.scheduler.cron` mặc định chạy mỗi phút. `flowops.scheduler.sla-max-attempts-per-tick` mặc định 100, chấp nhận 1–1000 và tính cả task ghi thất bại. Mỗi task xử lý trong một giao dịch riêng.
- Scheduler nhắc người đang có quyền xử lý. Tác vụ thiếu người thì nhắc Admin điều phối. Mỗi task chỉ gửi một `TASK_OVERDUE` cho từng người nhận. Theo dõi log `SLA tick` để thấy số task đã thử, thành công, số nhắc, dedup và lỗi. Mốc 5 phút cần được đo với workload xác định theo DEC03.
- Chạy `cd server && ./mvnw -Dapi.version=1.44 -Dtest=SlaNotificationIntegrationTest test` để kiểm backlog, khóa, dedup, rollback và notification API trên PostgreSQL Testcontainers. [Postman collection](docs/postman/SCRUM-24.postman_collection.json) kiểm API giao task, lọc và đánh dấu đã đọc bằng Employee và Approver trên DB thử nghiệm.
