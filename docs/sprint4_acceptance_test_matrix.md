# Sprint 4 — Ma trận kiểm thử nghiệm thu FlowOps

> Hồ sơ lịch sử của nhánh Trinh. Trạng thái V21 nằm trong [báo cáo nghiệm thu hiện hành](release_acceptance_report.md).

- **Dự án:** FlowOps (SRS 2.0 — CSDL 21 bảng)
- **Nhánh kiểm thử:** `Trinh`
- **Ngày cập nhật:** 2026-12-08
- **Nguyên tắc trung thực dữ liệu test:** Chỉ đánh dấu `PASS` đối với các ca kiểm thử đã thực thi trực tiếp và đạt kết quả; các ca cần Docker/PostgreSQL hoặc môi trường live chưa có sẵn trong phiên chạy được ghi rõ `BLOCKED` kèm nguyên nhân.
- Baseline `0f6582d7a3c4b711ac0c4d76b84c77357fef8fa9`. Phiên QA kiểm working tree Phase B trên nhánh `chore/flowops-deployment-qa`.
- Maven chạy với Java 21 và PostgreSQL 16 Testcontainers. Real-API, API Smoke, restore và k6 dùng Docker Desktop trên macOS arm64, PostgreSQL 16 và API `prod` trong project `flowops-qa-86ddd17f`. DB nguồn `flowops_qa_source`, DB khôi phục `flowops_qa_restore_drill`.
- Các số liệu của PR #5/#6 thuộc những lần chạy trước. Bảng dưới ghi nhận lần chạy trên baseline này.

## 1. Lệnh và kết quả

| Kiểm tra | Lệnh thực thi | Pass / fail / skip và artifact |
|---|---|---|
| Backend | `./mvnw clean verify -Dapi.version=1.44 -Dflowops.scheduler.cron=- -Dflowops.workflow.worker-delay-ms=3600000 -Dflowops.workflow.handoff-worker-enabled=false` | **119 / 0 / 0**, gồm 26 unit và 93 integration. `verify.log` và Surefire XML. Các test gọi scheduler/worker trực tiếp. |
| Frontend | `npm ci`, `npm run lint`, `npm run build` | **3 / 0 / 0** lệnh. `frontend-build.log`. |
| Playwright Smoke | `CI=1 npm run test:smoke -- --output <scratch>/smoke-results` | **21 / 0 / 0**, 14 ảnh trong `smoke-screenshots/`. Vite riêng, mock/fixture API. `playwright-smoke.log`. |
| Compose và API Smoke | `docker compose ... up -d --wait`, `bash scripts/smoke.sh` | 3 container healthy, **5 / 0 / 0** bước smoke trên API thật. `compose-ps.log`, `api-smoke.log`, `nginx-preflight.log`. |
| Playwright Real-API | `FLOWOPS_E2E_BASE_URL=http://localhost:15173 npx --no-install playwright test e2e/real-api` | **17 / 0 / 0** trong 8 file, 33,7 giây và 13 ảnh QA. `real-api.log`, `real-api-report/`, `real-api-screenshots/`. |
| Backup/restore | `scripts/backup.sh <project> <env> flowops_qa_source <archive>` rồi `scripts/restore.sh <project> <env> <archive> flowops_qa_restore_drill` | **1 / 0 / 0** drill. Đối soát count và fingerprint **8/8** bảng. `backup-restore.log`, `restore-source.tsv`, `restore-target.tsv`. |
| k6 | `grafana/k6:1.0.0 run --summary-export=... scripts/load-test.js` vào API trong mạng QA | **5 / 0 / 0** ngưỡng, 5.430/5.430 checks, 0/5.429 HTTP lỗi. `k6.log`, `k6-summary.json`, `k6-residue.log`. |
| CI | `actionlint` với `.github/workflows/ci.yml` | **1 / 0 / 0** kiểm tra tĩnh. GitHub-hosted job **NOT RUN** khi nhánh ở local. |

Artifact Maven nằm tại `/private/tmp/flowops-devops-audit.V93IoZ/` trên máy QA. Build frontend và Smoke lưu tại `/private/tmp/flowops-deployment-qa.rMlrwg/evidence/`. Artifact Compose, Real-API, restore và k6 của lượt cuối nằm tại `/private/tmp/flowops-deployment-qa.rMlrwg/final/evidence/`. Report/trace và ảnh QA được giữ ngoài Git. Khi chuyển evidence sang máy khác, chỉ chia sẻ bản đã rà dữ liệu và thông tin xác thực.

## 2. Truy vết AT01–AT14

Mỗi hàng dùng baseline và môi trường ở trên. Cột bằng chứng chỉ tới lệnh, kết quả và artifact tương ứng trong mục 1.

| AT | Phạm vi | Trạng thái | Bằng chứng |
|---|---|---|---|
| AT01 | Đăng nhập, session, JWT, thu hồi, rate limit, password | **PASS** | Backend `AuthSessionIntegrationTest` 13/13 và unit auth. Nginx kiểm login, Secure/HttpOnly, refresh rotation và Origin sai trả 403. |
| AT02 | Ba role, Admin cuối, IDOR, quyền nhóm | **PASS** | Backend `OrganizationIntegrationTest` 17/17 và `ContextualAuthorizationIntegrationTest` 5/5. Real-API kiểm tự duyệt, Dashboard ngoài quyền và REG-04. |
| AT03 | Ba biên tiền và định tuyến PROCUREMENT | **PASS** | Backend `runsThreeSeedWorkflowsAndProcurementBoundaries`; Real-API REG-01 chạy hồ sơ sát ngưỡng 10 triệu. |
| AT04 | Idempotency, replay và xung đột input | **PASS** | Backend `concurrentSubmitAndHttpReplayHaveOneSetOfEffects`, `oneHundredDecisionsCommitOnceThenRetryReplaysOnlyTheWinner` và replay trong Request API. |
| AT05 | Ngày tương lai và URL chứng từ | **PASS** | Real-API REG-02 trên PostgreSQL QA. |
| AT06 | Hai Approver cùng claim task nhóm | **PASS** | Backend `TaskVerticalSliceIntegrationTest` 3/3 và `twoClaimsAndReassignVersusDecisionUseSameSnapshotSafely`. |
| AT07 | 100 quyết định cùng snapshot | **PASS** | Backend `oneHundredDecisionsCommitOnceThenRetryReplaysOnlyTheWinner` và Real-API race harness kiểm một quyết định thành công. |
| AT08 | Revision, snapshot cũ, version pin và restart | **PASS** | Backend `RequestApiIntegrationTest` 21/21; Real-API REG-03 và Workflow V2 giữ hồ sơ V1 sau khi publish V2. DEC01 vẫn OPEN. |
| AT09 | Cancel-vs-Approve và Reassign-vs-Decision | **PASS (DB)** | Backend `cancelAndTerminalApproveHaveMutuallyExclusiveResults` và `twoClaimsAndReassignVersusDecisionUseSameSnapshotSafely`. |
| AT10 | Nhóm rỗng, requester là manager, mất eligibility và điều phối | **PASS (DB)** | Backend `missingManagerOrEmptyGroupCreatesIncidentWithoutAssigningAnAdmin` và các ca reassign/revoke. Real-API REG-03 và Coordination xác nhận hồ sơ và màn hình liên quan. DEC02 vẫn OPEN. |
| AT11 | Routing error, recovery giữ workflow version | **PASS (DB)** | Backend `routingFailureRollsBackDecisionAndRecordsIncidentInSeparateTransaction` và `recoveryOnlyReopensTheSameDecisionContextAndCanBeReplayed`. |
| AT12 | SLA quá hạn, restart, multiworker và dedup khi reassign | **PARTIAL** | `SlaNotificationIntegrationTest` 10/10 trên PostgreSQL, gồm worker cạnh tranh và restart. Stack QA có một instance API. Lượt deploy nhiều instance và đo toàn chu kỳ cron còn BLOCKED. |
| AT13 | Timeline, audit và Dashboard | **PASS** | Backend `DashboardIntegrationTest` 3/3 kiểm UTC+7, drill-down và đếm resubmit. Real-API kiểm lịch sử, audit UI/API, dashboard và quyền Employee. |
| AT14 | Hiệu năng, restore, responsive và bàn phím | **PARTIAL** | k6 QA 20 VU đỉnh, p95 đọc 12,04 ms, p95 ghi 25,64 ms và throughput 88,23 req/s. Restore 8/8 bảng khớp. Real-API UI-NFR-01 kiểm 360px, 1366px và Tab/Enter/Escape. Môi trường tham chiếu, chính sách backup production và kiểm accessibility diện rộng còn OPEN. |

---

## 3. Nhật ký Defect Triage & Retest

| ID | Mô tả lỗi phát hiện | Severity | Repro Steps | Owner | Trạng thái & Retest |
|---|---|---|---|---|---|
| **DEF-S3-01** | `IncidentService.recoverIncident` gọi nhầm `check.isHasError()` thay vì `check.isRoutingError()` | High (Compile) | Chạy `./mvnw test-compile` | TV3/TV4 | **FIXED & RETESTED** — Đổi sang `check.isRoutingError()`, biên dịch & test pass. |
| **DEF-S4-01** | `IncidentDetailModal` truyền `maxWidth="max-w-2xl"` không khớp union type `'2xl'` của `Modal` | Low (TS) | Chạy `cd client && npm run lint` | TV4 | **FIXED & RETESTED** — Sửa thành `maxWidth="2xl"`, `tsc --noEmit` pass. |
| **DEF-S4-02** | `CoordinationPage` dùng `data.totalPages` / `data.totalItems` thay vì `data.total` của `PageResponse<T>` | Medium (TS) | Chạy `cd client && npm run lint` | TV4 | **FIXED & RETESTED** — Tính từ `data.total` và `data.size`, `tsc --noEmit` & `vite build` pass. |
