# FlowOps — Hệ thống Quản lý Quy trình & Phê duyệt

FlowOps là nền tảng quản lý quy trình nghiệp vụ (Business Workflow & Approval Engine) theo kiến trúc **Modular Monolith** và **Ports & Adapters**, bám sát đặc tả SRS 2.0 và tài liệu thiết kế SAD `FLO-DEV-001`.

---

## 1. Cấu trúc Source Code

Hệ thống được tổ chức theo mô hình Monorepo:

```text
flowops/
├── client/                      # Frontend: React 18, TypeScript, Vite, Tailwind CSS
│   ├── src/
│   │   ├── app/                 # Providers (Auth, Query), Layout (Navbar, Sidebar), Router
│   │   ├── features/            # Feature slices theo 3 khu giao diện:
│   │   │   ├── auth/            # Đăng nhập, quản lý phiên
│   │   │   ├── my-requests/     # [ROLE_EMPLOYEE] Tạo nháp, gửi, bổ sung, hủy hồ sơ
│   │   │   ├── task-inbox/      # [ROLE_APPROVER] Nhận việc (claim), phê duyệt, trả bổ sung
│   │   │   ├── coordination/    # [ROLE_ADMIN] Hàng đợi cần phân công, xử lý sự cố
│   │   │   ├── workflow-builder/# [ROLE_ADMIN] Cấu hình form & bước duyệt, xuất bản
│   │   │   ├── organization/    # [ROLE_ADMIN] Quản lý tài khoản, phòng ban, nhóm duyệt
│   │   │   ├── audit/           # [ROLE_ADMIN] Nhật ký kiểm toán bất biến
│   │   │   ├── dashboard/       # [ROLE_ADMIN] Báo cáo SLA & số liệu vận hành
│   │   │   └── notifications/   # Trung tâm thông báo in-app
│   │   └── shared/              # API Client (Axios/Fetch), UI Components, Formatters, Types
│   ├── package.json
│   ├── tailwind.config.js
│   └── vite.config.ts
├── server/                      # Backend: Java 21, Spring Boot 3.3.x, Spring Security, JPA, Flyway
│   ├── src/main/java/com/flowops/
│   │   ├── bootstrap/           # Application entrypoint, Security, Jackson, CORS, OpenAPI
│   │   ├── shared/              # Domain BaseEntity, Exceptions, ClockPort, GlobalExceptionHandler
│   │   ├── identity/            # M1: Users, Roles, UserSessions, JWT Auth
│   │   ├── organization/        # M1: Departments, ApprovalGroups, Members
│   │   ├── workflowconfig/      # M2: Definitions, Versions, Steps, Transitions
│   │   ├── requests/            # M3: Requests, Revisions, Working Copy (Edits)
│   │   ├── approvals/           # M4: Tasks, RevisionApprovals, Claims, Decisions
│   │   ├── workflowruntime/     # M4 Engine: WorkflowEngine, RuleEvaluator, AssignmentResolver
│   │   ├── operations/          # M5: WorkflowIncidents, CommandReceipts (Idempotency)
│   │   ├── notifications/       # M5: In-app Notifications, SLA Overdue Scheduler
│   │   ├── audit/               # M5: Immutable AuditLogs, RequestEvents
│   │   └── reporting/           # M5: Metrics & Dashboard aggregations
│   ├── src/main/resources/
│   │   ├── application.yml      # Cấu hình Datasource, JPA, Flyway, JWT, Actuator
│   │   └── db/migration/        # Flyway migrations (21 bảng CSDL, seed và các forward migrations)
│   └── pom.xml
├── docs/                        # Tài liệu đặc tả & thiết kế (SAD, DBML, Data Dictionary)
├── infra/                       # Docker Compose (PostgreSQL 16), .env.example
├── scripts/                     # Script kiểm thử khói (smoke.sh)
├── frontend -> client           # Symlink tiện ích
└── backend -> server            # Symlink tiện ích
```

---

## 2. Ba vai trò và ba phân vùng giao diện

| Vai trò | Phân vùng giao diện | Thẩm quyền chính |
|---|---|---|
| **ROLE_EMPLOYEE** | Hồ sơ của tôi (`/my-requests`) | Tạo nháp, gửi phê duyệt, nhận yêu cầu bổ sung, gửi lại, hủy hồ sơ, xem revision |
| **ROLE_APPROVER** | Hộp thư duyệt (`/inbox`) | Xem nhiệm vụ cá nhân/nhóm, nhận việc (claim), phê duyệt (Approve), từ chối (Reject), yêu cầu bổ sung (Request Changes) |
| **ROLE_ADMIN** | Quản trị (`/dashboard`, `/coordination`, `/workflows`, `/organization`, `/audit`) | Điều phối nhiệm vụ thiếu người duyệt, giải quyết sự cố, quản lý tài khoản/nhóm duyệt, cấu hình và xuất bản quy trình |

> **Nguyên tắc chống tự duyệt (Anti-Self-Approval):** Người tạo hồ sơ tuyệt đối không thể claim hoặc approve bất kỳ nhiệm vụ nào thuộc chính hồ sơ của mình, kể cả khi giữ vai trò Approver hoặc Trưởng bộ phận.

---

## 3. Khởi chạy hệ thống

### Bước 1: Khởi động Cơ sở dữ liệu (PostgreSQL 16)

```bash
# Chạy từ thư mục gốc CNPM; chỉ cần copy lần đầu.
cp infra/.env.example infra/.env
# Sửa FLOWOPS_JWT_SECRET trong infra/.env bằng một key riêng, ví dụ output của: openssl rand -base64 48
# Với Docker volume đã tồn tại, giữ đúng DB name/user/password hiện có; đổi POSTGRES_PASSWORD không đổi password trong volume cũ.
docker compose --env-file infra/.env -f infra/compose.yaml up -d
docker compose --env-file infra/.env -f infra/compose.yaml ps
```

`infra/.env.example` là template được commit; `infra/.env` bị Git ignore. Compose lấy cùng `SPRING_DATASOURCE_USERNAME/PASSWORD` mà backend dùng. Nếu cổng 5432 đã được PostgreSQL khác dùng, xử lý xung đột cổng trước khi khởi động; không xóa volume để reset.

### Bước 2: Khởi động Backend (Spring Boot)

```bash
cd server
./mvnw spring-boot:run
```

Profile `dev` tự đọc `../infra/.env` khi chạy lệnh từ thư mục `server`; không cần `source` trong terminal. Nếu file thiếu, hãy copy template ở bước 1 trước khi chạy. Profile production không nạp file dev và vẫn yêu cầu biến môi trường riêng.

* Backend chạy tại: `http://localhost:8080`
* Swagger UI: `http://localhost:8080/swagger-ui/index.html`
* Flyway chạy các migration đến V11, bao gồm cấu trúc thực thi V2 và bàn giao BPM.

Kiểm tra DB local sau khi backend khởi động (không thay đổi dữ liệu):

```bash
docker exec flowops-postgres psql -U flowops -d flowops -c "SELECT installed_rank, version, description, success FROM flyway_schema_history ORDER BY installed_rank;"
docker exec flowops-postgres psql -U flowops -d flowops -c "SELECT count(*) AS table_count FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'flyway_schema_history';"
curl -i http://localhost:8080/actuator/health
```

`./mvnw clean verify -Dapi.version=1.44` dùng PostgreSQL tạm của Testcontainers; nó không kiểm tra database trong Docker Compose. Để xem V8/V9 trên DB local hiện có, phải chạy backend với `infra/.env` rồi truy vấn `flyway_schema_history` như trên. Không chạy `docker compose down -v`.

### Bước 3: Khởi động Frontend (React + Tailwind CSS)

```bash
cd client
npm run dev
```

* Frontend chạy tại: `http://localhost:5173`

---

## 4. Tài khoản Demo trong V7

Hướng dẫn cấu hình và chạy thử ba khu Request, Workflow và BPM nằm trong [Vận hành thử FlowOps](docs/Workflow_V2_Pilot.md).

**Lưu ý:** hash BCrypt trong V7 hiện không khớp các mật khẩu minh họa dưới đây; login thủ công bằng những mật khẩu này chưa phải phép kiểm hợp lệ. Owner/Leader cần cung cấp fixture development hoặc chốt cách bootstrap Admin trước khi kiểm thử API có đăng nhập. Không sửa V7 đã áp dụng hoặc ghi mật khẩu demo vào migration production.

| Tên đăng nhập | Mật khẩu | Vai trò | Chức danh / Nhóm |
|---|---|---|---|
| `admin` | `admin123` | `ROLE_ADMIN`, `ROLE_EMPLOYEE` | Quản trị viên hệ thống |
| `approver` | `approver123` | `ROLE_APPROVER` | Người phê duyệt |
| `employee` | `employee123` | `ROLE_EMPLOYEE` | Nhân viên kinh doanh |
| `manager_alice` | `approver123` | `ROLE_EMPLOYEE`, `ROLE_APPROVER` | Quản lý trực tiếp |
| `finance_bob` | `approver123` | `ROLE_APPROVER` | Ban Tài chính / Kế toán |
| `it_charlie` | `approver123` | `ROLE_APPROVER` | Đội IT Support |

## SCRUM-75 — auth session runbook (partial)

- Browser auth commands (`POST /api/v1/auth/login|refresh|logout|password`) require an exact allowed `Origin` and `X-FlowOps-CSRF: 1`. The refresh secret is only in the `flowops_refresh` cookie (HttpOnly, SameSite=Lax, host-only, path `/api/v1/auth`); access token stays in frontend memory. Business APIs authenticate only the Bearer token.
- Login returns `accessToken` and `user`; refresh returns `accessToken`. Logout and password change return 204. `/api/v1/me` retains the current user JSON. See [partial auth OpenAPI](docs/openapi.yaml) and [auth decisions](docs/decisions.md).
- Development profile uses localhost CORS and an explicitly development-only signing key. For production set `SPRING_PROFILES_ACTIVE=prod`, a private `FLOWOPS_JWT_SECRET` of at least 32 bytes, exact `FLOWOPS_CORS_ORIGINS`, HTTPS, and `FLOWOPS_COOKIE_SECURE=true`. The base configuration has no JWT secret or CORS fallback. Session TTL is `flowops.jwt.refresh-token-expiration-ms` (default 7 days); access TTL is 15 minutes and is capped at session expiry.
- Provisional TBD09 values: BCrypt strength 12, 5 failed logins per username and 30 total attempts per remote IP per 15 minutes, configurable by `FLOWOPS_BCRYPT_STRENGTH`, `FLOWOPS_LOGIN_ACCOUNT_LIMIT`, `FLOWOPS_LOGIN_IP_LIMIT`, `FLOWOPS_LOGIN_WINDOW_SECONDS`, `FLOWOPS_LOGIN_MAX_ENTRIES`. IP uses the servlet remote address without trusting `X-Forwarded-For`. Counters are bounded process-local memory; restart resets them and instances do not share state.
- Run backend tests with `cd server && ./mvnw clean verify -Dapi.version=1.44` (Windows: `mvnw.cmd clean verify -Dapi.version=1.44`). The wrapper pins Maven 3.9.14. On Docker Desktop 29 in this environment, set `DOCKER_HOST=unix://$HOME/.docker/run/docker.sock` for Testcontainers.
- V7's demo BCrypt hashes do not match the passwords documented above. Those Leader-added credentials are not an auth acceptance criterion; Owner/Leader must resolve demo fixtures separately. Auth tests use an isolated short legacy password fixture.

## SCRUM-76 — organization management (partial)

- Admin Bearer APIs: `GET/POST /api/v1/users|departments|approval-groups` and `PATCH /api/v1/users/{id}|departments/{id}|approval-groups/{id}`. See [partial OpenAPI](docs/openapi.yaml) and [approved decisions/dependencies](docs/decisions.md).
- User creation requires Admin-provided initial password (15 Unicode code points minimum, 72 UTF-8 bytes maximum), username, email, full name and one or more of the three fixed roles. A successful user PATCH requires the current `lockVersion`. To replace group members from the group API, send `memberIds` and a `memberVersions` object containing current user versions for each changed member.
- User disable revokes all sessions; role/active/membership changes write append-only audit entries. Mutations needing task invalidation return `503 TASK_IMPACT_UNAVAILABLE` and roll back until the approvals owner connects the same-transaction task impact adapter. No task is automatically reassigned.
- V9 advances M1 identity sequences after V7's explicit seed IDs; department/group mapping matches the baseline schema without `lock_version`. Existing Flyway migrations and DB volumes remain unchanged.

## SCRUM-24 — SLA và thông báo in-app

- `flowops.scheduler.sla-check-enabled` bật scheduler, `flowops.scheduler.cron` mặc định chạy mỗi phút. `flowops.scheduler.sla-max-attempts-per-tick` mặc định 100, chấp nhận 1–1000 và tính cả task ghi thất bại. Mỗi task xử lý trong một giao dịch riêng.
- Scheduler nhắc người đang có quyền xử lý. Tác vụ thiếu người thì nhắc Admin điều phối. Mỗi task chỉ gửi một `TASK_OVERDUE` cho từng người nhận. Theo dõi log `SLA tick` để thấy số task đã thử, thành công, số nhắc, dedup và lỗi. Mốc 5 phút cần được đo với workload xác định theo DEC03.
- Chạy `cd server && ./mvnw -Dapi.version=1.44 -Dtest=SlaNotificationIntegrationTest test` để kiểm backlog, khóa, dedup, rollback và notification API trên PostgreSQL Testcontainers. [Postman collection](docs/postman/SCRUM-24.postman_collection.json) kiểm API giao task, lọc và đánh dấu đã đọc bằng Employee và Approver trên DB thử nghiệm.

# CNPM
