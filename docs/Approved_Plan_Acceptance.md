# FlowOps V21 — Ma trận nghiệm thu tính năng

Các ca dưới đây dùng dữ liệu thử và mẫu đã xuất bản. Ghi bản mã, môi trường, kết quả thực tế và bằng chứng cho mỗi lượt. Kết quả local được ghi trong [báo cáo nghiệm thu](release_acceptance_report.md). Lặp lại các ca phụ thuộc hạ tầng trước khi mở staging hoặc production cho người dùng.

| Mục | Kịch bản và điều kiện đạt | Bằng chứng đối chiếu |
|---|---|---|
| 1 · Bổ sung | Quản lý duyệt, tài chính trả hồ sơ. Đổi chứng từ và gửi lại hai lần với cùng khóa. Có một revision mới, một tác vụ tài chính, quyết định quản lý được kế thừa và SLA tính từ khi mở lại. Thử ở ca riêng khi đổi số tiền hoặc trường định tuyến và kiểm tra duyệt lại. | `WorkflowRuntimeIntegrationTest`, `bpm-handoff.spec.ts`. |
| 2 · Trả giai đoạn | Tiếp nhận → Thực hiện → trả về Tiếp nhận → Thực hiện → hoàn tất. Kiểm tra checklist, đầu ra, giờ hạn và lịch sử từng lần theo cả hai chính sách. Thử quyền chỉ quản lý một bước và hai lệnh cùng phiên bản. | `WorkflowRuntimeIntegrationTest`. |
| 3 · Chứng từ | Tải và thay chứng từ qua hai revision, kiểm tra quyền tải, tiếp tục duyệt rồi bàn giao. Thử PDF, PNG, JPEG, tệp giả định dạng, tệp quá giới hạn và dọn tệp chưa gắn. | `bpm-handoff.spec.ts`, `WorkflowRuntimeIntegrationTest`, kiểm tra file và worker trên kho S3 thử. [Pilot](Workflow_V2_Pilot.md#kiểm-tra-các-nhánh-v21). |
| 4A · Việc con | Quản trị giai đoạn phân công từng việc. Người được giao sửa việc của mình. Người phụ trách hoàn tất đủ việc con và checklist trước khi đóng giai đoạn. | `WorkflowRuntimeIntegrationTest`. |
| 4B · Ủy quyền | Đặt người thay thế ở bước xuất bản. Đối chiếu trước, trong, sau hiệu lực. Kiểm tra cấm tự duyệt, giữ hạn và ghi audit. | `WorkflowRuntimeIntegrationTest`. |
| 4C · SLA và email | Tính SLA qua cuối tuần và ngày lễ. Cho gateway trả lỗi một lần rồi thành công, đối chiếu khóa gửi và lịch sử hàng đợi. | `SlaCalendarTest`, kiểm tra gateway HTTPS. |
| 5A · Rẽ nhánh | Rẽ nhánh theo đầu ra của bước thực hiện. Chạy các kết quả khác nhau. Thử điều kiện sai kiểu hoặc có nhánh bỏ qua bước tạo đầu ra. | `WorkflowRuntimeIntegrationTest`, kiểm tra lưu cấu hình BPM. |
| 5B · Bàn giao ngược | Hoàn tất Workflow có đích Request. Chạy lại worker và đối chiếu chỉ có một đích. Kiểm tra cơ chế chống bàn giao lặp khi đích đã có cấu hình chuyển ngược. | `WorkflowRuntimeIntegrationTest`. |
| 5C · Webhook | Receiver HTTPS nhận đủ ba loại sự kiện v1. Kiểm tra HMAC, thử lỗi tạm thời rồi thành công, so mã sự kiện và số lần thử. | `WorkflowRuntimeIntegrationTest`, kiểm tra receiver HTTPS. |
| 5D · Khôi phục lần bổ sung | Trả bổ sung khi một nhánh đã xong, nhánh khác chờ hoặc quy trình con đã mở. Không thay trường ảnh hưởng rồi kiểm tra khôi phục điểm gộp và liên kết con. Thử hồ sơ V11 thiếu ngữ cảnh. | `WorkflowRuntimeIntegrationTest`, `WorkflowV11UpgradeTest`. |
| 6A · Xuất dữ liệu | Đối chiếu số dòng CSV/XLSX với tổng API theo cùng bộ lọc. Kiểm tra tài khoản ngoài phạm vi và dữ liệu Unicode trong Excel. | `WorkflowRuntimeIntegrationTest`. |
| 6B · Hạ tầng | Chạy CI trên PR, nâng cấp bản sao V11, đo tải, diễn tập phục hồi PostgreSQL và chứng từ. Ghi ngưỡng tải, RPO/RTO và người xác nhận trên hạ tầng đích. | [CI](../.github/workflows/flowops-pr.yml), `WorkflowV11UpgradeTest`, [runbook](Admin_Runbook.md). |

## Ghi kết quả

Mỗi mục cần môi trường, dữ liệu thử, kết quả mong đợi, kết quả thực tế và bằng chứng. Với phép đo tải, ghi số người dùng ảo, số request, p95 đọc/ghi và tỷ lệ lỗi. Với khôi phục, ghi mốc snapshot, thời gian, số bảng, số chứng từ đã đối chiếu và tình trạng health của ứng dụng.

[Ma trận FR–AT của SRS](FlowOps_FR_AT_Test_Matrix.md) · [Quy ước bằng chứng](FlowOps_E2E_Evidence_Convention.md)
