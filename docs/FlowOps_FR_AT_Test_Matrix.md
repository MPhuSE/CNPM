# FlowOps V21 — Truy vết yêu cầu và kiểm thử

Mã FR và AT dùng theo [đặc tả SRS 2.0](FlowOps_Team_Development_Design.md). Bảng này nối những yêu cầu gốc với các ca kiểm tra của bản hiện tại. [Phần mở rộng V12–V21](Approved_Plan_Acceptance.md) · [Kết quả nghiệm thu](release_acceptance_report.md)

| Mã | Hành vi cần kiểm tra | Nguồn kiểm thử |
|---|---|---|
| AT01 · FR01, FR03 | Đăng nhập, làm mới, đăng xuất, đổi mật khẩu và kiểm tra phiên/role hiện tại. | `AuthSessionIntegrationTest`, `AuthSecurityUnitTest`, `LoginRateLimiterTest`. |
| AT02 · FR02, FR13 | Nhân viên và người duyệt chỉ thấy dữ liệu trong phạm vi hiện tại. Người gửi không tự xử lý. Thu hồi nhóm cập nhật quyền và tác vụ. | `ContextualAuthorizationIntegrationTest`, `OrganizationIntegrationTest`, `access-control-e2e.spec.ts`. |
| AT03 · FR08, FR09, FR13, FR14 | Tạo nháp, gửi và đọc snapshot. Mẫu mua sắm dưới 10 triệu dừng sau quản lý, từ 10 triệu đi tiếp tài chính. | `WorkflowRuntimeIntegrationTest`, `employee-regression.spec.ts`, `inbox.smoke.spec.ts`. |
| AT04 · FR14, FR16, FR17 | Yêu cầu bổ sung có lý do. Gửi lại lệnh cùng idempotency key cho cùng kết quả đã lưu. | `TaskVerticalSliceIntegrationTest`, `WorkflowRuntimeIntegrationTest`, `task-decisions-e2e.spec.ts`. |
| AT05 · FR11, FR12 | Gửi lại sau bổ sung. Giữ bước với dữ liệu không ảnh hưởng, quay lại bước đầu khi đổi số tiền hoặc dữ liệu định tuyến. | `WorkflowRuntimeIntegrationTest`, `employee-regression.spec.ts`. |
| AT06 · FR13, FR15 | Nhận tác vụ nhóm. Hai lệnh cùng phiên bản chỉ cho phép một kết quả hợp lệ. | `WorkflowRuntimeIntegrationTest`, `race-harness-e2e.spec.ts`, `concurrency-race-harness.spec.ts`. |
| AT07 · FR14, FR16 | Từ chối hoặc yêu cầu bổ sung theo quyền và cấu hình bước. Bắt buộc lý do khi quyết định cần lý do. | `TaskVerticalSliceIntegrationTest`, `task-decisions-safety.spec.ts`. |
| AT08 · FR04–FR07 | Kiểm tra cấu hình, xuất bản và mở bản nháp mới. Hồ sơ cũ tiếp tục chạy theo phiên bản đã ghim. | `WorkflowPublishIntegrationTest`, `WorkflowValidatorTest`, `workflow-v2.spec.ts`, `bpm-handoff.spec.ts`. |
| AT09 · FR10, FR17 | Hủy hồ sơ theo quyền. Hủy và duyệt cuối cùng đồng thời chỉ cho phép một kết quả. | `WorkflowRuntimeIntegrationTest`, `employee-regression.spec.ts`. |
| AT10 · FR13, FR15 | Thiếu người xử lý đi vào hàng đợi. Lỗi định tuyến ghi sự cố và có thể khôi phục theo trạng thái. | `WorkflowRuntimeIntegrationTest`, `admin-audit-coordination-e2e.spec.ts`. |
| AT11 · FR15 | Phân công lại cho người đủ điều kiện, giữ hạn và ghi audit. Thu hồi quyền xử lý tác vụ đang mở. | `OrganizationMissingTaskImpactIntegrationTest`, `WorkflowRuntimeIntegrationTest`. |
| AT12 · FR18, FR19 | Thông báo khi giao việc, nhắc SLA, lọc inbox và trạng thái đã đọc. | `WorkflowRuntimeIntegrationTest`, `task-decisions-e2e.spec.ts`, `SlaCalendarTest`. |
| AT13 · FR20, FR21 | Admin tra cứu audit, bộ lọc Dashboard và đối soát drill-down. | `DashboardIntegrationTest`, `admin-dashboard-e2e.spec.ts`, `admin-audit-coordination-e2e.spec.ts`. |
| AT14 · Vận hành | Đo tải đọc/ghi, nâng cấp bản có dữ liệu và phục hồi PostgreSQL cùng kho chứng từ. | `WorkflowV11UpgradeTest`, [k6](../scripts/load-test.js), [script backup](../scripts/flowops-backup.sh). |

## Dữ liệu mẫu

- Dùng các tài khoản thử được cấp riêng và mẫu gốc `PROCUREMENT`, `EXPENSE_REIMBURSEMENT`, `ACCESS_REQUEST`. Với mẫu mua sắm, thử 9.999.999 và 10.000.000 đồng để bao phủ hai phía của điều kiện.
- Với hồ sơ cần bổ sung, thử một chỉnh sửa chỉ thay chứng từ và một chỉnh sửa đổi số tiền hoặc trường định tuyến. Giữ bản đã gửi ban đầu để đối chiếu quyết định, dữ liệu và quyền tải tệp.
- Dùng dữ liệu riêng cho ca tranh chấp, bàn giao và quy trình con. Đối chiếu cả tổng và danh sách khi kiểm tra quyền truy cập. [Hướng dẫn E2E](FlowOps_E2E_Evidence_Convention.md)

