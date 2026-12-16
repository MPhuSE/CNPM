# FlowOps V21 — Thiết kế hệ thống

FlowOps xử lý đề xuất và tổ chức công việc nội bộ. Phiên bản MVP gồm Request, Workflow và BPM. Thiết kế này mô tả bản dùng Flyway V1–V21. [Thiết kế SRS gốc](FlowOps_Team_Development_Design.md) · [Runbook](Admin_Runbook.md)

## Thành phần

| Thành phần | Trách nhiệm |
|---|---|
| Frontend React | Điều hướng theo quyền, chỉnh biểu mẫu, hộp thư duyệt, bảng giai đoạn, trình thiết kế và màn hình quản trị. |
| Spring Boot | API `/api/v1`, kiểm tra quyền hiện tại, quản lý cấu hình, hồ sơ, tác vụ, tích hợp và báo cáo. |
| PostgreSQL + Flyway | Tài khoản, phiên, cấu hình đã xuất bản, lịch sử bất biến, tình trạng chạy và hàng đợi. |
| Kho S3 | Nội dung chứng từ. PostgreSQL giữ metadata tệp và mối liên hệ với hồ sơ. |
| Worker | Tiếp tục bước chờ và quy trình con, xử lý bàn giao, nhắc SLA, dọn tệp chưa gắn, gửi email và webhook. |

```mermaid
flowchart LR
    UI["React"] --> API["Spring Boot API"]
    API --> DB[("PostgreSQL")]
    API --> S3[("Kho chứng từ S3")]
    Worker["Worker"] <--> DB
    Worker --> Receiver["Gateway email và webhook"]
```

## Chức năng theo khu

| Khu | Chức năng và điểm vào |
|---|---|
| Request | Tạo nháp, gửi, bổ sung, hủy, bình luận, theo dõi, duyệt và xuất hồ sơ trong phạm vi được cấp. `/my-requests`, `/inbox`, `/request-register`. |
| Workflow | Xem việc theo giai đoạn, phân công, checklist, việc con, đầu ra, lịch sử lần thực hiện và bảng xuất CSV/XLSX. `/workflow-board`. |
| BPM | Thiết kế, xác thực, xuất bản mẫu, cấu hình bàn giao, xem lịch sử, quản trị ủy quyền và webhook. `/bpm`, `/bpm/handoffs`, `/bpm/delegations`, `/bpm/webhooks`. |

Một mẫu có loại `REQUEST` hoặc `WORKFLOW`. Mẫu V1 dùng các bước và chuyển tiếp đã lưu. Mẫu V2 hỗ trợ bước duyệt, thực hiện, điều kiện, tách nhánh, gộp nhánh, chờ, quy trình con và kết thúc. Các chế độ duyệt V2 là `SEQUENTIAL`, `ALL`, `ANY`. Mẫu Workflow cần ít nhất một bước thực hiện để xuất bản.

## Vòng đời hồ sơ và tác vụ

1. Hồ sơ được gắn vào phiên bản mẫu cụ thể. Khi gửi, hệ thống tạo một revision và mở tác vụ theo phiên bản đó. Bản nháp làm việc, bản đã gửi và quyết định đã ghi có vòng đời riêng.
2. Khi yêu cầu bổ sung, V21 ghi ngữ cảnh duyệt. Nếu thay đổi ảnh hưởng duyệt hoặc định tuyến, hệ thống duyệt lại. Nếu dữ liệu đủ điều kiện tiếp tục, hệ thống khôi phục ngữ cảnh và kế thừa quyết định phù hợp, kể cả nhánh song song hoặc quy trình con. Hồ sơ cũ thiếu dữ liệu khôi phục được xử lý theo chính sách duyệt lại.
3. Mỗi lần mở lại một giai đoạn có lịch sử riêng. Checklist, việc con và đầu ra được kiểm tra trước khi hoàn tất. Chính sách mẫu xác định giữ hạn cũ hoặc tính lại khi trả giai đoạn. Lịch SLA theo giờ làm việc và ngày nghỉ được ghim theo phiên bản. Mẫu không đặt lịch dùng giờ liên tục.
4. Hồ sơ có thể có người theo dõi và bình luận. Chứng từ đã gửi giữ liên kết với từng revision. Quyền đọc hồ sơ và revision được kiểm tra khi tải tệp.
5. Bàn giao Request → Workflow sau khi đề xuất được duyệt, hoặc Workflow → Request sau khi công việc hoàn tất. Hệ thống ghi đích đã ghim và ánh xạ trường. Mỗi nguồn có tối đa một đích, nguồn và đích có trạng thái riêng. Hệ thống chặn bàn giao lặp từ hồ sơ đã được tạo bởi một bàn giao.

## Phân quyền, độ nhất quán và tích hợp

- API dùng Bearer JWT gắn với phiên PostgreSQL. Các thao tác auth POST kiểm tra origin và `X-FlowOps-CSRF: 1`. Quyền dựa trên tài khoản, vai trò, nhóm và ngữ cảnh hiện tại. Hộp thư tách tác vụ cá nhân và nhóm, loại trừ tự duyệt. Lọc quyền diễn ra trước phân trang và đếm.
- Chủ hồ sơ có quyền đọc bản nháp làm việc. Admin xem hồ sơ đã gửi. Người duyệt cần tác vụ hợp lệ, và quyền theo dõi hay quản trị giai đoạn cấp quyền theo phạm vi. Mở liên kết bàn giao cần quyền đọc cả hai đầu.
- Các lệnh thay đổi trạng thái dùng khóa idempotency, phiên bản lạc quan hoặc cả hai theo từng endpoint. Quyết định, chuyển bước và bản ghi điều phối liên quan được cập nhật trong giao dịch. Tình trạng chờ, bàn giao và gửi tích hợp nằm trong PostgreSQL để tiếp tục sau khi khởi động lại.
- Ủy quyền được kiểm tra theo phiên bản, bước, người thay thế và thời gian hiệu lực. Email và webhook dùng hàng đợi, khóa gửi ổn định và lịch sử thử lại. [Cách cấu hình receiver](Admin_Runbook.md#email-webhook-và-theo-dõi-tải)

## Dữ liệu và migration

```mermaid
erDiagram
    workflow_definitions ||--o{ workflow_versions : "có phiên bản"
    workflow_versions ||--o{ requests : "ghim mẫu"
    requests ||--o{ request_revisions : "lưu lần gửi"
    requests ||--o{ request_attachments : "có chứng từ"
    request_revisions ||--o{ tasks : "mở tác vụ"
    request_revisions ||--o{ revision_approvals : "ghi quyết định"
    request_revisions ||--o{ workflow_activations : "theo dõi lần chạy"
    workflow_activations ||--o{ workflow_work_items : "chia việc con"
    requests ||--o| workflow_handoffs : "bàn giao từ nguồn"
    requests ||--o{ request_events : "ghi lịch sử"
    request_events ||--o{ workflow_webhook_deliveries : "đưa vào hàng gửi"
    notifications ||--o| email_notification_outbox : "đưa vào hàng gửi"
    workflow_versions ||--o{ approval_delegations : "ghim quyền thay thế"
```

| Migration | Thay đổi |
|---|---|
| V1–V9 | Tổ chức, tài khoản, phiên, mẫu, hồ sơ, revision, tác vụ, audit, thông báo, sự cố và idempotency. V7 tạo dữ liệu mẫu. |
| V10–V11 | Thực thi V2, quyền theo giai đoạn, người theo dõi, bình luận, loại mẫu Request/Workflow và bàn giao. |
| V12 | Kết quả lần bổ sung và tiếp tục xử lý. |
| V13 | Lịch sử các lần thực hiện giai đoạn. |
| V14 | Metadata và liên kết chứng từ. |
| V15 | Người phụ trách từng việc con. |
| V16 | Ngữ cảnh khôi phục lần bổ sung và quyết định kế thừa. |
| V17 | Bàn giao Workflow → Request. |
| V18 | Lịch SLA theo phiên bản mẫu. |
| V19 | Hàng đợi gửi email. |
| V20 | Đăng ký webhook, hàng đợi sự kiện và lịch sử thử gửi. |
| V21 | Ủy quyền phê duyệt. |

[Migration PostgreSQL](../server/src/main/resources/db/migration) là nguồn chuẩn của lược đồ. [Từ điển SRS 2.0](FlowOps_CSDL_SRS20.md) và [ERD gốc](FlowOps_DB_SRS20.dbml) lưu lại mô hình ban đầu.

## Hợp đồng và phát hành

Xem [OpenAPI](openapi.yaml) và Swagger runtime của bản đang chạy để tra tham số, payload và mã lỗi. FlowOps dùng API nội bộ và webhook theo hợp đồng riêng. Phạm vi này gồm pilot Request, Workflow và BPM. Kết quả V21 và các phần cần kiểm tra trên môi trường đích nằm trong [báo cáo nghiệm thu](release_acceptance_report.md).
