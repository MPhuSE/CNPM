# FlowOps — Danh mục Chi tiết FR01–FR21 và AT01–AT14

> **Ghi chú nguồn tổng hợp:** Tài liệu SRS 2.0 gốc không được lưu trực tiếp trong thư mục `docs/` của repository này. Danh mục dưới đây được tổng hợp và đối chiếu từ các tài liệu hiện có trong repo: [FlowOps_CSDL_SRS20.md](FlowOps_CSDL_SRS20.md), [FlowOps_Team_Development_Design.md](FlowOps_Team_Development_Design.md), [FlowOps_FR_AT_Test_Matrix.md](FlowOps_FR_AT_Test_Matrix.md), [sprint4_acceptance_test_matrix.md](sprint4_acceptance_test_matrix.md), [decisions.md](decisions.md) và [README.md](../README.md).

---

## 1. Danh mục 21 Yêu cầu Chức năng (FR01 – FR21)

### Nhóm A: Định danh, Tổ chức & Phân quyền (M1)

| Mã FR | Tên / Phạm vi chức năng | Thành phần dữ liệu / Module | AT liên quan | TC liên quan |
|---|---|---|---|---|
| **FR01** | **Xác thực & Quản lý phiên:** Đăng nhập (JWT Access Token + Refresh cookie), refresh rotation, đăng xuất theo từng phiên (`logout`), đổi mật khẩu thu hồi toàn bộ phiên, rate limit và chính sách mật khẩu mới. | `users`, `user_sessions` (`identity`) | AT01 | TC01, TC02 |
| **FR02** | **Quản trị người dùng, vai trò & nhóm duyệt:** Quản lý 3 vai trò (`ROLE_EMPLOYEE`, `ROLE_APPROVER`, `ROLE_ADMIN`), phòng ban, nhóm duyệt (`approval_groups`), bảo vệ Admin cuối cùng và chống tự duyệt (SoD). | `users`, `roles`, `user_roles`, `departments`, `approval_groups`, `approval_group_members` (`organization`) | AT02 | TC03 |
| **FR03** | **Phân quyền ngữ cảnh & Kiểm soát phiên trực tiếp:** Xác thực live user/session và role hiện tại trong DB ở mỗi Bearer request; ngăn IDOR; phân tách giao diện & API theo 3 vai trò; xử lý thu hồi quyền/nhóm đang hiệu lực. | `user_sessions`, `user_roles`, `approval_group_members` (`identity`, `organization`) | AT01, AT02 | TC01, TC02 |

### Nhóm B: Cấu hình & Phiên bản Quy trình (M2)

| Mã FR | Tên / Phạm vi chức năng | Thành phần dữ liệu / Module | AT liên quan | TC liên quan |
|---|---|---|---|---|
| **FR04** | **Định nghĩa quy trình & Biểu mẫu động:** Tạo/chỉnh sửa quy trình ở trạng thái `DRAFT`, định nghĩa cấu trúc form (kiểu dữ liệu, ràng buộc, cờ `affectsApproval`). | `workflow_definitions`, `workflow_versions` (`workflowconfig`) | AT08 | TC04 |
| **FR05** | **Cấu hình bước phê duyệt & SLA:** Định nghĩa các bước duyệt (`steps`), người/nhóm duyệt (Quản lý trực tiếp hoặc Nhóm duyệt), thời hạn SLA theo bước và cờ cho phép yêu cầu bổ sung. | `workflow_steps` (`workflowconfig`) | AT03, AT08 | TC04, TC05 |
| **FR06** | **Cấu hình luật rẽ nhánh & Kiểm tra đồ thị:** Định nghĩa điều kiện chuyển bước (`transitions` theo priority, phép toán `GTE`, nhánh default, `END_APPROVED`) và kiểm tra đồ thị không vòng lặp / khả năng tới đích. | `workflow_transitions` (`workflowconfig`, `workflowruntime`) | AT03, AT08, AT11 | TC04, TC21 |
| **FR07** | **Xuất bản phiên bản & Tính bất biến:** Publish phiên bản mới (`PUBLISHED`), chặn sửa đổi step/rule sau khi đã publish; hồ sơ đang chạy tiếp tục pin theo version cũ, hồ sơ mới áp dụng version mới. | `workflow_versions`, trigger bất biến V6/V8 (`workflowconfig`) | AT08, AT11 | TC21 |

### Nhóm C: Vòng đời Hồ sơ của Nhân viên (M3)

| Mã FR | Tên / Phạm vi chức năng | Thành phần dữ liệu / Module | AT liên quan | TC liên quan |
|---|---|---|---|---|
| **FR08** | **Tạo & Lưu nháp hồ sơ:** Tạo bản nháp (`DRAFT`, chưa cấp mã hồ sơ chính thức), cập nhật nội dung nháp và kiểm tra hợp lệ dữ liệu đầu vào (số tiền dương, ngày hợp lệ, URL HTTPS). | `requests`, `request_edits` (`requests`) | AT03, AT05 | TC05 |
| **FR09** | **Nộp hồ sơ phê duyệt:** Chuyển nháp sang `PENDING`, cấp mã hồ sơ, ghi nhận `first_submitted_at`, chốt Revision #1 bất biến và khởi tạo nhiệm vụ duyệt đầu tiên theo workflow version. | `requests`, `request_revisions` (`requests`, `workflowruntime`) | AT03, AT04 | TC05 |
| **FR10** | **Hủy hồ sơ:** Nhân viên hủy hồ sơ (kèm lý do khi đang `PENDING`); hủy toàn bộ task đang chờ, chặn duyệt tiếp và đảm bảo loại trừ lẫn nhau với lệnh duyệt đồng thời. | `requests`, `tasks` (`requests`, `approvals`) | AT09 | TC13 |
| **FR11** | **Sửa đổi bổ sung khi bị trả lại (`RETURNED`):** Mở bản sao chỉnh sửa (`request_edits`), đối chiếu diff các trường có `affectsApproval` để xác định `restart_required = true` (duyệt lại từ bước 1) hoặc `false` (tiếp tục tại bước hiện tại). | `request_edits`, `request_revisions` (`requests`) | AT05, AT08 | TC11, TC12 |
| **FR12** | **Nộp lại hồ sơ (Resubmit) & Lưu vết Revision:** Sinh Revision mới (`#2+`) bất biến, giữ nguyên lịch sử dữ liệu các revision trước và không làm tăng trùng số liệu lần nộp đầu. | `request_revisions`, `revision_approvals` (`requests`) | AT08, AT13 | TC11, TC12 |

### Nhóm D: Phê duyệt, Điều phối Ngoại lệ & An toàn Đồng thời (M4)

| Mã FR | Tên / Phạm vi chức năng | Thành phần dữ liệu / Module | AT liên quan | TC liên quan |
|---|---|---|---|---|
| **FR13** | **Hộp thư duyệt & Phân công nhiệm vụ:** Hiển thị task cá nhân và hàng đợi nhóm (`GROUP_OPEN`), nhận việc (`Claim`), chống tự duyệt (Anti-Self-Approval), và chuyển `NEEDS_ASSIGNMENT` khi thiếu quản lý hoặc nhóm rỗng. | `tasks`, `approval_group_members` (`approvals`, `workflowruntime`) | AT02, AT03, AT06, AT10 | TC03, TC06, TC07, TC08, TC15 |
| **FR14** | **Ra quyết định phê duyệt:** Thực hiện `APPROVE`, `REJECT` (bắt buộc lý do), `REQUEST_CHANGES` (bắt buộc lý do); đánh giá luật chuyển bước để rẽ nhánh, trả bổ sung hoặc kết thúc luồng (`APPROVED` / `REJECTED`). | `tasks`, `revision_approvals`, `requests` (`approvals`, `workflowruntime`) | AT03, AT07, AT09 | TC06, TC07, TC10, TC14 |
| **FR15** | **Điều phối ngoại lệ, Phân công lại & Khôi phục sự cố:** Quản trị viên xử lý hàng đợi `/coordination`, gán/phân công lại (`Reassign`) người duyệt hợp lệ (giữ nguyên `due_at` gốc) và khôi phục sự cố `ROUTING_ERROR` mà không tự duyệt thay. | `tasks`, `workflow_incidents` (`approvals`, `operations`) | AT06, AT09, AT10, AT11 | TC08, TC09, TC15, TC16 |
| **FR16** | **Bảo vệ ngữ cảnh quyết định:** Chặn thao tác yêu cầu bổ sung tại bước không cho phép; từ chối quyết định gửi trên snapshot cũ (`taskVersion` / `revision` đã thay đổi). | `tasks`, `workflow_steps` (`approvals`) | AT07, AT08 | TC10 |
| **FR17** | **Idempotency & Chống xung đột đồng thời:** Xử lý `Idempotency-Key` qua `command_receipts` (replay kết quả đã commit khi retry/timeout, báo xung đột nếu trùng key khác payload); khóa đồng thời đảm bảo 100 quyết định trên cùng snapshot chỉ 1 lệnh thành công. | `command_receipts`, optimistic/pessimistic locks (`operations`, `approvals`) | AT04, AT07, AT09 | TC17 |

### Nhóm E: SLA, Thông báo, Kiểm toán & Báo cáo (M5)

| Mã FR | Tên / Phạm vi chức năng | Thành phần dữ liệu / Module | AT liên quan | TC liên quan |
|---|---|---|---|---|
| **FR18** | **Theo dõi SLA & Quét quá hạn:** Tính hạn `due_at` theo cấu hình bước; scheduler quét task `PENDING` quá hạn an toàn khi restart hoặc có nhiều worker cạnh tranh; không trùng cảnh báo khi reassign/restart. | `tasks`, `request_events` (`notifications`) | AT12 | TC18 |
| **FR19** | **Trung tâm thông báo in-app:** Tạo và gửi thông báo đúng người nhận theo sự kiện nghiệp vụ và quá hạn; khử trùng lặp khi một người thuộc nhiều nhóm; cung cấp API đọc/đánh dấu đã đọc theo phạm vi người nhận. | `notifications` (`notifications`) | AT12 | TC18 |
| **FR20** | **Dòng thời gian hồ sơ & Nhật ký kiểm toán bất biến:** Ghi nhận đầy đủ sự kiện vòng đời hồ sơ (revision, nguồn quyết định) và bảng `audit_logs` bất biến (actor, IP, timestamp, command, payload) cho màn hình `/audit`. | `request_events`, `audit_logs` (`audit`) | AT13 | TC19 |
| **FR21** | **Dashboard quản trị & Drill-down:** Tổng hợp chỉ số vận hành theo múi giờ UTC+7 (tổng đã nộp theo `first_submitted_at`, đang duyệt, đã duyệt, từ chối, quá hạn, cần phân công) và cho phép drill-down tới danh sách hồ sơ chi tiết. | `requests`, `tasks`, `workflow_incidents` (`reporting`) | AT13 | TC20 |

---

## 2. Danh mục 14 Tiêu chuẩn Nghiệm thu (AT01 – AT14)

> Trạng thái và bằng chứng bên dưới tham chiếu snapshot QA tại [sprint4_acceptance_test_matrix.md](sprint4_acceptance_test_matrix.md) và ánh xạ kịch bản từ [FlowOps_FR_AT_Test_Matrix.md](FlowOps_FR_AT_Test_Matrix.md).

| Mã AT | Phạm vi nghiệm thu | FR liên quan | Trạng thái (Sprint 4 QA) | Bằng chứng / Kịch bản kiểm thử chính |
|---|---|---|---|---|
| **AT01** | Đăng nhập, quản lý session, JWT, thu hồi phiên (logout / đổi mật khẩu), rate limit, chính sách mật khẩu mới, cookie `Secure`/`HttpOnly` và Origin/CSRF | FR01, FR03 | **PASS** | `AuthSessionIntegrationTest` (13/13), unit auth; Nginx kiểm login, refresh rotation và Origin sai trả `403`; `scripts/smoke.sh`, TC01–TC02. |
| **AT02** | Ba vai trò (`EMPLOYEE`, `APPROVER`, `ADMIN`), đa role, bảo vệ Admin cuối, chống IDOR, quyền nhóm và chống tự duyệt (Anti-Self-Approval) | FR02, FR03, FR13 | **PASS** | `OrganizationIntegrationTest` (17/17), `ContextualAuthorizationIntegrationTest` (5/5); Real-API `access-control-e2e.spec.ts` kiểm tự duyệt, Dashboard ngoài quyền và REG-04; TC03. |
| **AT03** | Ba quy trình mẫu (`PROCUREMENT`, `EXPENSE_REIMBURSEMENT`, `ACCESS_REQUEST`) và ba giá trị biên tiền tệ (`9.999.999` / `10.000.000` / `10.000.001` VND) định tuyến `GTE 10M` | FR05, FR06, FR08, FR09, FR13, FR14 | **PASS** | Backend `runsThreeSeedWorkflowsAndProcurementBoundaries`; Real-API `employee-regression.spec.ts`, `task-decisions-e2e.spec.ts` (REG-01); TC05–TC07. |
| **AT04** | Tính lũy đẳng (Idempotency), replay khi timeout/retry cùng `Idempotency-Key` và phát hiện xung đột payload khác input | FR09, FR17 | **PASS** | Backend `concurrentSubmitAndHttpReplayHaveOneSetOfEffects`, `oneHundredDecisionsCommitOnceThenRetryReplaysOnlyTheWinner`; `safe-draft-submit.spec.ts`, `task-decisions-safety.spec.ts`, `race-harness-e2e.spec.ts`; TC10, TC17. |
| **AT05** | Validation dữ liệu biểu mẫu (ngày tương lai, URL chứng từ HTTPS) và sửa bổ sung hồ sơ bị trả lại | FR08, FR11 | **PASS** | Real-API REG-02 trên PostgreSQL QA (`employee-regression.spec.ts`); TC11–TC12. |
| **AT06** | Hai Approver cùng nhận việc (claim) một task nhóm (`GROUP_OPEN`) — chỉ một người thành công | FR13, FR15 | **PASS** | Backend `TaskVerticalSliceIntegrationTest` (3/3) và `twoClaimsAndReassignVersusDecisionUseSameSnapshotSafely`; `inbox.smoke.spec.ts`; TC08–TC09. |
| **AT07** | 100 quyết định đồng thời trên cùng một snapshot task (command key riêng) — đúng 1 lệnh commit, các lệnh còn lại nhận conflict `409` | FR14, FR16, FR17 | **PASS** | Backend `oneHundredDecisionsCommitOnceThenRetryReplaysOnlyTheWinner`; Real-API `race-harness-e2e.spec.ts` & `concurrency-race-harness.spec.ts`; TC09, TC14. |
| **AT08** | Vòng đời Revision, từ chối snapshot cũ, pin phiên bản quy trình (`v1` giữ nguyên sau khi publish `v2`) và logic restart/continue khi bổ sung | FR04, FR05, FR06, FR07, FR11, FR12, FR16 | **PASS** | Backend `RequestApiIntegrationTest` (21/21); Real-API REG-03 và `workflow-v2.spec.ts` (DEC01 còn OPEN); TC04, TC21. |
| **AT09** | Xung đột đồng thời `Cancel-vs-Approve` và `Reassign-vs-Decision` có kết quả loại trừ lẫn nhau | FR10, FR14, FR15, FR17 | **PASS (DB)** | Backend `cancelAndTerminalApproveHaveMutuallyExclusiveResults` và `twoClaimsAndReassignVersusDecisionUseSameSnapshotSafely`; TC13. |
| **AT10** | Ngoại lệ thiếu người duyệt: nhóm rỗng, requester chính là manager, mất eligibility giữa chừng và luồng điều phối `/coordination` | FR13, FR15 | **PASS (DB)** | Backend `missingManagerOrEmptyGroupCreatesIncidentWithoutAssigningAnAdmin` và các ca reassign/revoke; Real-API `admin-audit-coordination-e2e.spec.ts` (DEC02 còn OPEN); TC15. |
| **AT11** | Lỗi định tuyến (`ROUTING_ERROR`) rollback quyết định, ghi nhận incident ở transaction độc lập và khôi phục giữ đúng workflow version mà không duyệt thay | FR06, FR07, FR15 | **PASS (DB)** | Backend `routingFailureRollsBackDecisionAndRecordsIncidentInSeparateTransaction` và `recoveryOnlyReopensTheSameDecisionContextAndCanBeReplayed`; TC16. |
| **AT12** | SLA quá hạn, chịu lỗi khi restart, nhiều worker cạnh tranh và khử trùng lặp thông báo khi reassign/restart | FR18, FR19 | **PARTIAL** | `SlaNotificationIntegrationTest` (10/10) trên PostgreSQL. Còn **BLOCKED**: deploy nhiều instance API và đo toàn chu kỳ cron thực tế; TC18. |
| **AT13** | Dòng thời gian hồ sơ (Timeline), nhật ký kiểm toán bất biến (`/audit`) và Dashboard quản trị (UTC+7, drill-down, không đếm trùng resubmit) | FR12, FR20, FR21 | **PASS** | Backend `DashboardIntegrationTest` (3/3); Real-API `admin-audit-coordination-e2e.spec.ts`, `admin-dashboard-e2e.spec.ts`; TC19–TC20. |
| **AT14** | Hiệu năng (k6 load test), backup/restore đối chiếu toàn vẹn dữ liệu, giao diện responsive (`360px` / `1366px`) và điều hướng bàn phím | NFR01–09 (toàn hệ thống) | **PARTIAL** | k6 QA (20 VU đỉnh, p95 đọc 12,04 ms, p95 ghi 25,64 ms, 0 lỗi); restore khớp 8/8 bảng; Real-API UI-NFR-01. Còn **OPEN**: môi trường tham chiếu (DEC03), chính sách backup production (DEC04) và kiểm accessibility diện rộng; TC22. |

---

## 3. Bảng Ánh xạ Chéo nhanh (FR ↔ AT ↔ TC)

| Nhóm FR | Mã FR | Mã AT tương ứng | Mã TC tương ứng (`FlowOps_FR_AT_Test_Matrix.md`) |
|---|---|---|---|
| **Định danh & Phân quyền** | FR01, FR02, FR03 | AT01, AT02 | TC01, TC02, TC03 |
| **Cấu hình & Phiên bản Quy trình** | FR04, FR05, FR06, FR07 | AT03, AT08, AT11 | TC04, TC21 |
| **Vòng đời Hồ sơ** | FR08, FR09, FR10, FR11, FR12 | AT03, AT04, AT05, AT08, AT09, AT13 | TC05, TC11, TC12, TC13 |
| **Phê duyệt, Điều phối & Đồng thời** | FR13, FR14, FR15, FR16, FR17 | AT02, AT03, AT04, AT06, AT07, AT08, AT09, AT10, AT11 | TC06, TC07, TC08, TC09, TC10, TC14, TC15, TC16, TC17 |
| **SLA & Thông báo** | FR18, FR19 | AT12 | TC18 |
| **Kiểm toán & Báo cáo** | FR20, FR21 | AT13 | TC19, TC20 |
| **Phi chức năng (Hiệu năng / Restore / UI)** | *(NFR01–NFR09)* | AT14 | TC22 |
