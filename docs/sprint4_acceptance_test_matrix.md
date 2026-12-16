# Sprint 4 — Ma trận Kiểm thử Nghiệm thu Toàn hệ thống (AT01–14 & NFR)

> Hồ sơ lịch sử của nhánh Trinh. Trạng thái V21 nằm trong [báo cáo nghiệm thu hiện hành](release_acceptance_report.md).

- **Dự án:** FlowOps (SRS 2.0 — CSDL 21 bảng)
- **Nhánh kiểm thử:** `Trinh`
- **Ngày cập nhật:** 2026-12-08
- **Nguyên tắc trung thực dữ liệu test:** Chỉ đánh dấu `PASS` đối với các ca kiểm thử đã thực thi trực tiếp và đạt kết quả; các ca cần Docker/PostgreSQL hoặc môi trường live chưa có sẵn trong phiên chạy được ghi rõ `BLOCKED` kèm nguyên nhân.

---

## 1. Tổng hợp kết quả thực thi tự động trong phiên

| Bộ kiểm thử | Lệnh chạy | Kết quả thực tế | Ghi chú |
|---|---|---|---|
| Backend Unit Tests | `cd server && ./mvnw test -Dtest='!AuthSessionIntegrationTest,!TaskVerticalSliceIntegrationTest'` | **23/23 PASS** | `LoginRateLimiterTest` (4), `AuthSecurityUnitTest` (3), `RuleEvaluatorTest` (4), `TaskServiceUnitTest` (5), `CoordinationAndIncidentUnitTest` (5), `DashboardServiceUnitTest` (2) |
| Backend DB Integration Tests | `./mvnw test -Dtest=TaskVerticalSliceIntegrationTest` | **BLOCKED** | Lỗi môi trường: `Could not find a valid Docker environment` (Testcontainers không khởi tạo được PostgreSQL container) |
| Frontend Typecheck & Build | `cd client && npm run lint && npm run build` | **PASS** | `tsc --noEmit` (0 lỗi) và `vite build` (1696 modules, 0 lỗi) |

---

## 2. Ma trận Kiểm thử Nghiệm thu `AT01–14` & `NFR`

| Mã AT | Nhóm / Nội dung kiểm thử | SRS / FR | Trạng thái | Bằng chứng / Ghi chú thực tế |
|---|---|---|---|---|
| **AT01** | Auth, Session JWT, Rate Limit, Thu hồi phiên, Password policy | FR01, FR03, NFR04 | **PARTIAL / BLOCKED (DB)** | Unit tests `AuthSecurityUnitTest` (3/3) & `LoginRateLimiterTest` (4/4) **PASS**. Phần tích hợp PostgreSQL `AuthSessionIntegrationTest` **BLOCKED** do thiếu Docker daemon. |
| **AT02** | Phân quyền 3 roles (`EMPLOYEE`, `APPROVER`, `ADMIN`), IDOR, Admin cuối, Group revoked | FR02–03 | **PARTIAL / BLOCKED (DB)** | Guard `@PreAuthorize` & `RequireRole` đã kiểm tra trên code (`CoordinationController`, `IncidentController`, `DashboardController`, `TaskController`). Kiểm thử DB/HTTP đa role end-to-end **BLOCKED** do thiếu PostgreSQL live. |
| **AT03** | Workflow `PROCUREMENT`: 3 biên tiền (`9.999.999` / `10.000.000` / `10.000.001`) | FR05–06, FR08 | **PARTIAL / BLOCKED (E2E)** | `RuleEvaluatorTest` (4/4) **PASS** cho logic điều kiện số/VND/AND/OR. Luồng E2E trên PostgreSQL **BLOCKED** do thiếu DB live. |
| **AT04** | Idempotency-Key khi submit/claim/reassign/recover (timeout retry, conflict khác payload) | FR17 | **PARTIAL / BLOCKED (DB)** | Unit test `TaskServiceUnitTest` & `CoordinationAndIncidentUnitTest` kiểm tra logic hash/replay **PASS**. Test DB constraint `command_receipts` **BLOCKED** do thiếu Docker/PostgreSQL. |
| **AT05** | Workflow `EXPENSE_REIMBURSEMENT`: Validate ngày chi tương lai & URL chứng từ | FR05, FR09 | **BLOCKED (E2E)** | Cần môi trường Backend + PostgreSQL live để chạy kịch bản submit/validate E2E. |
| **AT06** | Concurrency Claim: Hai Approver cùng claim 1 task `GROUP_OPEN` | FR13–14 | **PARTIAL / BLOCKED (DB)** | `TaskServiceUnitTest` **PASS** (khóa & kiểm state `TASK_ALREADY_CLAIMED` 409). Test đa luồng PostgreSQL (`TaskVerticalSliceIntegrationTest`) **BLOCKED** do thiếu Docker. |
| **AT07** | Concurrency Decision: 100 quyết định cùng lúc trên 1 task `ASSIGNED` (1 thắng, 99 conflict) | FR14, BR08 | **BLOCKED (DB)** | Yêu cầu PostgreSQL thật để kiểm tra row lock & `lock_version`. |
| **AT08** | Revision & Snapshot: `REQUEST_CHANGES` -> edit working copy -> `RESUBMIT`, publish v2 giữ hồ sơ cũ | FR07, FR11–12 | **BLOCKED (E2E)** | Yêu cầu PostgreSQL + API live để đối chiếu `request_revisions` và `revision_approvals`. |
| **AT09** | Cạnh tranh `Cancel-vs-Approve` & `Reassign-vs-Decision` (`409 Conflict`) | FR14–15 | **PARTIAL / BLOCKED (DB)** | `CoordinationAndIncidentUnitTest` **PASS** (kiểm `TASK_VERSION_CONFLICT` 409 khi `taskVersion` cũ). Test race 2 transaction trên DB thật **BLOCKED** do thiếu Docker. |
| **AT10** | Ngoại lệ phân công: Nhóm rỗng, người gửi là manager (`ACCESS_REQUEST`), mất quyền, DEC02 | FR13, FR15 | **PASS (Unit) / BLOCKED (E2E)** | `CoordinationAndIncidentUnitTest` **PASS**: `GROUP` lọc active + `ROLE_APPROVER` + loại requester; `USER`/`MANAGER` giữ `DEC02 OPEN` (`422`); giữ nguyên `dueAt`. |
| **AT11** | Lỗi định tuyến (`ROUTING_ERROR`) & Khôi phục (`Recover`) không duyệt thay, giữ `workflow_version_id` | FR16 | **PASS (Unit) / BLOCKED (E2E)** | `CoordinationAndIncidentUnitTest` **PASS**: `safeTrace` ẩn stack trace; `recoverIncident` đóng incident `RESOLVED`, giữ `PENDING` và `pinned workflow_version_id`. |
| **AT12** | Scheduler SLA quá hạn, restart/multi-worker không trùng thông báo, reassign khi quá hạn | FR18–19 | **BLOCKED (DB)** | Cần PostgreSQL thật để kiểm tra unique constraint `notifications(task_id, user_id)` và scheduler checkpoint. |
| **AT13** | Timeline, Audit Log & Admin Dashboard (`UTC+7`, đếm 1 lần `first_submitted_at`, drill-down khớp) | FR20–21 | **PASS (Unit) / BLOCKED (E2E)** | `DashboardServiceUnitTest` (2/2) **PASS**: chuẩn `UTC+7`, loại `DRAFT`, không đếm trùng resubmit, `dueSoon` 0–4h, tổng drill-down khớp tuyệt đối thẻ metric. |
| **AT14** | NFR01 (Hiệu năng / tải), Backup & Restore PostgreSQL (DEC04), UI responsive/bàn phím | NFR01, DEC03–04 | **BLOCKED** | Chưa có môi trường Docker/PostgreSQL & công cụ load test (`k6`/`JMeter`) trong phiên này; `DEC03` và `DEC04` đang `OPEN`. |

---

## 3. Nhật ký Defect Triage & Retest

| ID | Mô tả lỗi phát hiện | Severity | Repro Steps | Owner | Trạng thái & Retest |
|---|---|---|---|---|---|
| **DEF-S3-01** | `IncidentService.recoverIncident` gọi nhầm `check.isHasError()` thay vì `check.isRoutingError()` | High (Compile) | Chạy `./mvnw test-compile` | TV3/TV4 | **FIXED & RETESTED** — Đổi sang `check.isRoutingError()`, biên dịch & test pass. |
| **DEF-S4-01** | `IncidentDetailModal` truyền `maxWidth="max-w-2xl"` không khớp union type `'2xl'` của `Modal` | Low (TS) | Chạy `cd client && npm run lint` | TV4 | **FIXED & RETESTED** — Sửa thành `maxWidth="2xl"`, `tsc --noEmit` pass. |
| **DEF-S4-02** | `CoordinationPage` dùng `data.totalPages` / `data.totalItems` thay vì `data.total` của `PageResponse<T>` | Medium (TS) | Chạy `cd client && npm run lint` | TV4 | **FIXED & RETESTED** — Tính từ `data.total` và `data.size`, `tsc --noEmit` & `vite build` pass. |
