# Tài liệu FlowOps MVP · V21

Dùng bộ tài liệu này để chạy, kiểm thử, bàn giao và vận hành FlowOps ở phiên bản Flyway V21.

| Nhu cầu | Tài liệu |
|---|---|
| Khởi chạy, build và kiểm thử | [README dự án](../README.md) |
| Hiểu kiến trúc, phân quyền, vòng đời hồ sơ và dữ liệu | [Thiết kế hệ thống V21](FlowOps_System_Design.md) |
| Tạo đề xuất, duyệt và hoàn tất việc | [Hướng dẫn người dùng](Employee_Quickstart_Guide.md) |
| Cấu hình mẫu mua và bàn giao thiết bị | [Kịch bản pilot](Workflow_V2_Pilot.md) |
| Triển khai, cấp tài khoản và xử lý sự cố | [Runbook quản trị](Admin_Runbook.md) |
| Chuẩn bị kiểm thử và lưu bằng chứng | [Hướng dẫn E2E](FlowOps_E2E_Evidence_Convention.md) |
| Đối chiếu từng hạng mục bàn giao | [Ma trận nghiệm thu V21](Approved_Plan_Acceptance.md) · [Ma trận FR–AT](FlowOps_FR_AT_Test_Matrix.md) |
| Đọc kết quả và tình trạng phát hành | [Báo cáo nghiệm thu](release_acceptance_report.md) |
| Tích hợp API và kiểm tra lược đồ | [OpenAPI](openapi.yaml) · [Migration Flyway](../server/src/main/resources/db/migration) |
| Xem quyết định kỹ thuật và việc cần chốt khi triển khai | [Nhật ký quyết định](decisions.md) |

## Tài liệu lịch sử

- [Đặc tả phát triển SRS 2.0](FlowOps_Team_Development_Design.md), [từ điển 21 bảng](FlowOps_CSDL_SRS20.md), [ERD gốc](FlowOps_DB_SRS20.dbml) và [bộ sơ đồ đồ án](so-do-tieu-luan/FlowOps-so-do.pdf) lưu thiết kế ban đầu. Sơ đồ V21 nằm trong [thiết kế hệ thống hiện hành](FlowOps_System_Design.md#dữ-liệu-và-migration).
- [Ma trận Sprint 4](sprint4_acceptance_test_matrix.md) và [báo cáo xử lý lỗi giao diện Sprint 4](TV2_Sprint4_UI_Bug_Closure_Report.md) lưu kết quả từng đợt phát triển. Quyết định phát hành dùng [báo cáo V21](release_acceptance_report.md).
