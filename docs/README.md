# FlowOps — Bộ tài liệu bàn giao

Bản cập nhật ngày **16/12/2026**, áp dụng cho FlowOps trên nhánh `dev` với ba khu **Request, Workflow, BPM** và Flyway đến V11.

## Tài liệu hiện hành

| Nhu cầu | Tài liệu |
|---|---|
| Khởi chạy và kiểm thử | [README dự án](../README.md) |
| Hiểu kiến trúc, dữ liệu và khác biệt với thiết kế gốc | [Thiết kế hệ thống hiện hành](FlowOps_System_Design.md) |
| Hướng dẫn thao tác cho nhân viên | [Hướng dẫn nhanh](Employee_Quickstart_Guide.md) |
| Cấu hình, vận hành và xử lý lỗi | [Runbook quản trị](Admin_Runbook.md) |
| Demo ba khu từ đầu đến cuối | [Pilot mua và bàn giao thiết bị](Workflow_V2_Pilot.md) |
| Xem bằng chứng và giới hạn nghiệm thu | [Báo cáo nghiệm thu](release_acceptance_report.md) |
| Tích hợp API, kiểm tra schema, tra cứu quyết định | [OpenAPI](openapi.yaml) · [Migration](../server/src/main/resources/db/migration) · [Nhật ký quyết định](decisions.md) |

Khi triển khai, đối chiếu mã nguồn, migration Flyway và Swagger của backend đang chạy. Báo cáo nghiệm thu ghi kết quả trên cấu hình đã thử. Các quyết định vận hành còn mở được ghi riêng trong runbook.

## Tài liệu gốc và lịch sử

- [Thiết kế phát triển FLO-DEV-001](FlowOps_Team_Development_Design.md), [từ điển dữ liệu 21 bảng](FlowOps_CSDL_SRS20.md) và [ERD gốc](FlowOps_DB_SRS20.dbml) dùng để truy vết SRS 2.0 và lựa chọn ban đầu.
- [Ma trận FR/AT theo SRS](FlowOps_FR_AT_Test_Matrix.md), [ma trận Sprint 4](sprint4_acceptance_test_matrix.md) và [báo cáo lỗi UI Sprint 4](TV2_Sprint4_UI_Bug_Closure_Report.md) lưu bối cảnh các đợt phát triển.
- [Quy ước bằng chứng E2E](FlowOps_E2E_Evidence_Convention.md) dùng khi đặt tên và bàn giao ảnh kiểm thử.
