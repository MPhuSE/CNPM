# Báo cáo Nghiệm thu & Checklist Bàn giao Release — FlowOps (SRS 2.0)

## Kết quả nghiệm thu trên `dev` ngày 16/12/2026

- **Backend và frontend:** Maven đạt **85/85** test, gồm kiểm thử tích hợp với PostgreSQL 17.6 trên database riêng theo lớp. TypeScript và build frontend thành công.
- **Giao diện:** Playwright đạt **39/39** ca smoke và API thật. Ca bổ sung xác nhận Admin xem hồ sơ đã gửi, người duyệt chỉ thấy hồ sơ khi còn tác vụ hợp lệ, hồ sơ nháp thuộc về chủ hồ sơ và tổng số bản ghi tuân theo cùng bộ lọc quyền.
- **AT14 — tải:** k6 1.8.3 chạy `scripts/load-test.js` trên môi trường local riêng, tối đa 20 người dùng ảo trong khoảng 60 giây. Có 4.370 HTTP request, tỷ lệ lỗi 0%. P95 đọc **85 ms** dưới ngưỡng **500 ms** và p95 ghi **101,75 ms** dưới ngưỡng **800 ms**.
- **AT14 — sao lưu và khôi phục:** `pg_dump` và `pg_restore` trên dữ liệu kiểm thử hoàn tất trong **0,88 giây**. Đối chiếu số hàng khớp ở hồ sơ, phiên bản hồ sơ, quyết định duyệt, bàn giao, audit, sự kiện và thông báo.
- **Phạm vi:** SRS 2.0 và MVP nội bộ Request → BPM → Workflow, với migration đến V11. Số đo tải và khôi phục thuộc môi trường local, dùng cho nghiệm thu chức năng và hồi quy. Ngưỡng trên hạ tầng triển khai, lịch sao lưu và RPO/RTO vận hành vẫn theo DEC03–DEC04.

## Báo cáo lịch sử nhánh `Trinh` ngày 08/12/2026

- **Phiên bản:** `1.0.0-SNAPSHOT` (Nhánh `Trinh`)
- **Ngày lập:** 2026-12-08
- **Phạm vi:** Sprint 1–4 (FR01–FR21, AT01–14, NFR)

---

## 1. Bảng ánh xạ truy vết (Traceability Matrix: FR $\rightarrow$ Module $\rightarrow$ AT)

| FR | Mô tả ngắn | Module Backend / Frontend | Test Case (AT) | Trạng thái thực tế |
|---|---|---|---|---|
| **FR01** | Đăng nhập, JWT session, refresh rotation, logout, đổi mật khẩu | `identity` / `features/auth` | AT01 | Unit PASS; DB Integration BLOCKED (thiếu Docker) |
| **FR02** | Quản lý phòng ban, người dùng, nhóm duyệt | `organization`, `identity` / `features/organization` | AT02 | Đã triển khai & build sạch; E2E BLOCKED (thiếu DB) |
| **FR03** | Phân quyền 3 roles (`EMPLOYEE`, `APPROVER`, `ADMIN`), chống IDOR | `shared/infrastructure`, `RequireRole` | AT01, AT02 | `@PreAuthorize` & `RequireRole` hoàn chỉnh; E2E BLOCKED |
| **FR04–07** | Định nghĩa workflow, form schema, rule AND/OR, publish/archive v2 | `workflowconfig`, `workflowruntime` / `workflow-builder` | AT03, AT08 | `RuleEvaluatorTest` (4/4 PASS); E2E BLOCKED |
| **FR08–12** | Tạo nháp, submit, xem hồ sơ, yêu cầu bổ sung, resubmit revision | `requests` / `features/my-requests` | AT04, AT05, AT08 | Đã triển khai; E2E BLOCKED |
| **FR13–14** | Task Inbox (mine/group), Claim (`GROUP_OPEN -> ASSIGNED`), Decision | `approvals` / `features/task-inbox` | AT06, AT07, AT09 | `TaskServiceUnitTest` (5/5 PASS); DB Integration BLOCKED |
| **FR15** | Hàng đợi điều phối `NEEDS_ASSIGNMENT`, Reassign theo DEC02, giữ SLA | `operations`, `approvals` / `features/coordination` | AT09, AT10 | `CoordinationAndIncidentUnitTest` PASS; E2E BLOCKED |
| **FR16** | Sự cố `ROUTING_ERROR`, `safeTrace`, Recover giữ `workflow_version_id` | `operations` / `features/coordination` | AT11 | `CoordinationAndIncidentUnitTest` PASS; E2E BLOCKED |
| **FR17** | Idempotency-Key (`command_receipts`) & Khóa lạc quan (`lock_version`) | `operations`, `approvals`, `requests` | AT04, AT06, AT09 | Unit PASS; DB constraint test BLOCKED |
| **FR18–19** | Thông báo in-app & Scheduler nhắc quá hạn SLA | `notifications` / `features/notifications` | AT12 | Đã triển khai; Scheduler DB test BLOCKED |
| **FR20** | Request timeline (`request_events`) & Audit log quản trị | `audit` / `features/audit` | AT13 | Đã triển khai; E2E BLOCKED |
| **FR21** | Admin Dashboard (`UTC+7`, `first_submitted_at`, `0–4h` due-soon, drill-down) | `reporting` / `features/dashboard` | AT13 | `DashboardServiceUnitTest` (2/2 PASS); E2E BLOCKED |

---

## 2. Tổng hợp số liệu kiểm thử thực tế

- **Backend Unit Tests:** `23/23 PASS` (0 fail, 0 skip).
- **Frontend TypeScript (`tsc --noEmit`) & Production Build (`vite build`):** `PASS` (0 errors).
- **Ma trận `AT01–14`:**
  - **PASS (mức Unit/Build):** 0 (nếu tính end-to-end DB đầy đủ), **4 nhóm AT có Unit Test PASS trực tiếp** (`AT01`, `AT10`, `AT11`, `AT13` phần logic).
  - **FAIL:** 0 (3 lỗi biên dịch/TS phát hiện trong quá trình phát triển đã được sửa và retest PASS).
  - **BLOCKED:** Các bài test tích hợp PostgreSQL/Docker (`TaskVerticalSliceIntegrationTest`, `AuthSessionIntegrationTest`), E2E full-flow và `AT14` (Load/Backup-Restore) bị **BLOCKED** do môi trường thực thi hiện tại không có Docker daemon / PostgreSQL instance đang chạy.

---

## 3. Hạn chế, Rủi ro & Quyết định còn mở (`DEC/TBD`)

| Mã | Trạng thái | Tác động & Phương án kiểm soát rủi ro |
|---|---|---|
| **DEC02** | `OPEN` | Chỉ mở luồng Reassign cho bước `GROUP` (thành viên active có `ROLE_APPROVER`, khác `requester_id`). Bước `USER`/`MANAGER` bị cô lập và trả `422 ASSIGNEE_NOT_ELIGIBLE` nếu chọn thay thế tùy ý. |
| **DEC03** | `OPEN` | Chưa chốt máy tham chiếu & ngưỡng p95 cho NFR01; cần chạy benchmark trên môi trường staging có PostgreSQL. |
| **DEC04** | `OPEN` | Chưa chốt retention policy & lịch backup/restore tự động; hiện không tự xóa log/receipt. |
| **TBD07–10** | `OPEN` | Giữ mặc định bảo mật chặt (chỉ quyền hiện tại được đọc, không auto-escalation khi requester là manager, giữ nguyên V7 seed dev). |
| **Schema Baseline** | `OPEN` | Theo `docs/decisions.md`, Flyway `V1` chưa có `lock_version` cho `departments`/`approval_groups` trong khi `BaseEntity` ánh xạ cột này; cần migration bổ sung được Owner phê duyệt trước khi chạy `ddl-auto: validate` trên DB sạch. |

---

## 4. Hướng dẫn Demo & Thứ tự Vận hành Chuẩn

1. **Khởi động PostgreSQL** (PostgreSQL 16+, database `flowops`).
2. **Khởi động Backend (`server/`):**
   - Cấu hình biến môi trường DB (`SPRING_DATASOURCE_URL`, `USER`, `PASSWORD`), `FLOWOPS_JWT_SECRET`.
   - Chạy `./mvnw spring-boot:run` — Flyway tự động chạy migration `V1..V7` (seed 3 workflows mẫu: `PROCUREMENT`, `EXPENSE_REIMBURSEMENT`, `ACCESS_REQUEST` và các tài khoản mẫu).
3. **Khởi động Frontend (`client/`):**
   - `npm install && npm run dev` (truy cập `http://localhost:5173`, proxy `/api` về `http://localhost:8080`).
4. **Kịch bản Demo End-to-End chuẩn:**
   - **Bước 1 (Employee):** Đăng nhập `ROLE_EMPLOYEE` -> tạo & submit hồ sơ `PROCUREMENT` với `amount = 15,000,000` (qua nhánh Finance) và `EXPENSE_REIMBURSEMENT`.
   - **Bước 2 (Approver):** Đăng nhập `ROLE_APPROVER` -> vào `/inbox` -> `Claim` task nhóm -> `REQUEST_CHANGES` -> Employee chỉnh sửa & `Resubmit` -> Approver `APPROVE` kết thúc.
   - **Bước 3 (Admin Coordination):** Submit `ACCESS_REQUEST` từ trưởng bộ phận (kích hoạt `NEEDS_ASSIGNMENT`) -> Đăng nhập `ROLE_ADMIN` -> vào `/coordination` -> lọc độc lập theo trạng thái/cờ/SLA -> thực hiện `Reassign` (theo DEC02, giữ nguyên `dueAt`) hoặc `Recover` sự cố `ROUTING_ERROR`.
   - **Bước 4 (Admin Dashboard):** Vào `/dashboard` -> lọc khoảng ngày `UTC+7` & Workflow -> kiểm tra số liệu không đếm trùng resubmit, kiểm thẻ `0–4h` sắp hạn và bấm drill-down đối chiếu tổng số bản ghi khớp tuyệt đối.

---

## 5. Checklist Bàn giao Release

- [x] Code Frontend & Backend biên dịch sạch (`npm run lint && npm run build`, `./mvnw test-compile`).
- [x] Unit tests Backend chạy thực tế (`23/23 PASS`).
- [x] API Contract (`docs/openapi.yaml`) đồng bộ với các endpoint Sprint 3 & Sprint 4.
- [x] Không chứa secret/credentials thật trong source code hoặc log.
- [ ] **Điều kiện trước khi Go-Live:** Chạy đầy đủ `AT01–14` trên môi trường có Docker/PostgreSQL thật và xác nhận đóng hoặc phê duyệt miễn trừ cho các mục `DEC/TBD` đang `OPEN`.
