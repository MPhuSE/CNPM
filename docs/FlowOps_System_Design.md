# FlowOps — Thiết kế hệ thống hiện hành

| | |
|---|---|
| Mã tài liệu | FLO-SAD-002 |
| Phiên bản tài liệu | 1.0 · 16/12/2026 |
| Phạm vi | Bản bàn giao local trên `dev`, SRS 2.0 và MVP Request, Workflow, BPM |
| Đối tượng | Nhóm phát triển, kiểm thử, quản trị và người nghiệm thu |
| Nguồn đối chiếu | Mã nguồn, Flyway V1–V11, API hiện hành và kết quả kiểm thử |

## 1. Những thay đổi so với thiết kế ban đầu

| Hạng mục | Thiết kế ban đầu | Bản hiện hành |
|---|---|---|
| Điều hướng | Khu làm việc chia theo vai trò nhân viên, người duyệt và quản trị | Ba khu nghiệp vụ Request, Workflow, BPM. Ba vai trò hệ thống tiếp tục kiểm soát quyền thao tác. |
| Mẫu và thực thi | Quy trình duyệt V1 với các bước và chuyển tiếp lưu trong bảng | V1 tiếp tục chạy hồ sơ đã ghim. V2 dùng lưu đồ có điều kiện, nhánh song song, bước chờ và quy trình con. |
| Bàn giao | Hồ sơ chủ yếu đi hết vòng duyệt trong cùng quy trình | Một Request được duyệt có thể tự tạo một nhiệm vụ Workflow riêng. Hai hồ sơ có trạng thái riêng và liên kết qua BPM. |
| Phối hợp | Hộp thư duyệt, điều phối, thông báo và lịch sử | Bổ sung người theo dõi, bình luận, bảng giai đoạn, checklist, công việc con và kết quả thực hiện. |
| Dữ liệu | Sơ đồ đề xuất 21 bảng | 28 bảng ứng dụng qua V11. V10 thêm 6 bảng thực thi và phối hợp. V11 thêm bảng bàn giao và phân loại mẫu. |
| Danh sách hồ sơ | Quyền xem được đặc tả theo vai trò và ngữ cảnh | `MINE` cho hồ sơ cá nhân. `VISIBLE` cho hồ sơ được xem theo quyền hiện tại. Lọc quyền trước khi phân trang và đếm. |

[Thiết kế gốc FLO-DEV-001](FlowOps_Team_Development_Design.md) · [Thiết kế dữ liệu gốc](FlowOps_CSDL_SRS20.md)

## 2. Ba khu nghiệp vụ

| Khu | Vai trò và chức năng | Đường dẫn chính |
|---|---|---|
| **Request** | Nhân viên tạo nháp, gửi, bổ sung, hủy và theo dõi đề xuất. Người duyệt nhận việc nhóm và xử lý tác vụ. Admin và người duyệt có danh sách hồ sơ được xem theo quyền. | `/my-requests`, `/inbox`, `/request-register` |
| **Workflow** | Bảng giai đoạn hiển thị tác vụ đang xử lý, người nhận và SLA. Người thực thi hoàn thành công việc con, checklist và biểu mẫu kết quả. Người được cấp quyền điều phối có thể phân công theo điều kiện của bước. Admin có thể tạo nhiệm vụ trực tiếp từ mẫu đã xuất bản. | `/workflow-board` |
| **BPM** | Tạo mẫu Request và Workflow, soạn lưu đồ V2, lưu nháp, xuất bản và cấu hình bàn giao. Admin xem lịch sử bàn giao và chạy lại bản ghi lỗi. Quyền thiết kế thực tế theo phạm vi quản trị được cấp. | `/bpm`, `/bpm/handoffs` |

Dashboard, tổ chức, điều phối, audit và thông báo là các chức năng dùng chung. Trình cấu hình V1 vẫn mở qua `/workflows`. Các liên kết V2 cũ `/workflow-designer` và `/workflow-stages/:id` vẫn được phục vụ.

## 3. Kiến trúc và phiên bản

```mermaid
flowchart LR
    UI["React · Request, Workflow, BPM"] --> API["Spring Boot · API /api/v1"]
    API --> Config["Cấu hình và phân quyền"]
    API --> Runtime["Hồ sơ, tác vụ và thực thi V1/V2"]
    Config --> DB[("PostgreSQL · Flyway V1–V11")]
    Runtime --> DB
    Worker["Worker bước chờ, quy trình con và bàn giao"] --> DB
    Worker --> Runtime
```

- **Kiến trúc.** React, TypeScript và Vite ở `client`. Java 21 và Spring Boot 3.3.5 ở `server`. Backend là một modular monolith. Các phần chính gồm `identity`, `organization`, `workflowconfig`, `requests`, `approvals`, `workflowruntime`, `operations`, `notifications`, `audit` và `reporting`.
- **Loại mẫu.** `workflow_definitions.kind` có hai giá trị `REQUEST` và `WORKFLOW`. BPM là khu quản trị và thực thi cấu hình liên kết. Mẫu hiện có được gán `REQUEST` khi nâng lên V11. Mẫu `WORKFLOW` cần lưu đồ V2 có ít nhất một bước thực hiện trước khi xuất bản.
- **Phiên bản.** `model_version=1` dùng các bước và chuyển tiếp V1. `model_version=2` dùng lưu đồ JSON. Số phiên bản mẫu `version_no` và số migration Flyway là hai thông tin riêng. Hồ sơ ghim `workflow_version_id` từ lúc tạo nháp. Bản nháp có thể chuyển sang phiên bản đang phát hành theo thao tác đổi phiên bản. Hồ sơ đã gửi tiếp tục dùng phiên bản đã ghim. Xuất bản phiên bản mới đưa bản phát hành trước vào `ARCHIVED`.

## 4. Luồng nghiệp vụ và bất biến

### Request và Workflow

- Request từ `DRAFT` sang `PENDING` khi gửi, tạo một phiên bản nội dung đã gửi. Phê duyệt, từ chối và hủy đưa hồ sơ đến trạng thái tương ứng. Yêu cầu bổ sung đưa hồ sơ về `RETURNED`. Gửi lại tạo revision mới và chạy từ bước đầu, giữ revision và lịch sử cũ để tra cứu.
- V2 hỗ trợ bước phê duyệt, thực hiện, điều kiện, tách nhánh, gộp nhánh, chờ, quy trình con và kết thúc. Khối duyệt hỗ trợ lần lượt, đồng thời hoặc chỉ cần một người. Điều kiện hiện đọc dữ liệu trong revision; biểu mẫu kết quả của bước thực hiện được lưu và hiển thị trên lần chạy.
- Một giai đoạn thực hiện chỉ hoàn tất khi công việc con, checklist và biểu mẫu đạt cấu hình. SLA được tính bằng giờ liên tục. Ở hồ sơ loại Workflow, giao diện dùng **Đang thực hiện** và **Hoàn thành** cho các trạng thái lưu trữ `PENDING` và `APPROVED`.

### Bàn giao BPM

```mermaid
sequenceDiagram
    participant E as Nhân viên
    participant R as Request
    participant D as PostgreSQL
    participant B as Worker BPM
    participant W as Workflow
    E->>R: Tạo và gửi đề xuất
    R->>D: Lưu revision và khối duyệt
    R->>D: Duyệt cuối và ghi bàn giao PENDING
    B->>D: Khóa bản ghi bàn giao
    B->>W: Tạo nhiệm vụ từ phiên bản đích đã ghim
    W->>D: Lưu nhiệm vụ và liên kết DONE
    E->>R: Xem nhiệm vụ và kết quả từ đề xuất gốc
```

1. Cấu hình bàn giao lưu trên phiên bản Request. Mỗi phiên bản chọn tối đa một đích Workflow và ánh xạ khóa trường đích sang khóa trường nguồn. Trường bắt buộc cần ánh xạ tương thích.
2. Khi đề xuất chuyển sang `APPROVED`, trigger ghi bàn giao `PENDING` cùng giao dịch duyệt. Từ chối hoặc hủy không khởi tạo bàn giao. Mẫu đích được ghim theo ID phiên bản đã chọn.
3. Worker đọc revision nguồn, chuyển dữ liệu và tạo hồ sơ Workflow cùng tác vụ đầu tiên trong một giao dịch với việc cập nhật liên kết `DONE`. Khóa theo hồ sơ nguồn và ràng buộc duy nhất ngăn tạo trùng.
4. Bàn giao lỗi hiển thị `FAILED` và mã lỗi. Admin có thể chọn **Chạy lại** sau khi xử lý nguyên nhân. Trạng thái duyệt của Request giữ nguyên khi bàn giao lỗi. Bàn giao tách biệt với bước **Quy trình con**, nơi luồng cha đợi kết quả của hồ sơ con để tiếp tục.

## 5. Phân quyền và hợp đồng kỹ thuật

- Ba vai trò là `ROLE_EMPLOYEE`, `ROLE_APPROVER`, `ROLE_ADMIN`. Phòng ban, quan hệ quản lý và nhóm duyệt dùng để định tuyến. Người gửi bị chặn tự nhận và tự duyệt tác vụ. Người duyệt phải có quyền hiện tại, kèm tư cách thành viên nhóm khi tác vụ bắt nguồn từ nhóm.
- Nhân viên đọc hồ sơ và bản đang sửa của mình. Admin đọc hồ sơ đã gửi và làm thao tác quản trị theo quyền. Người duyệt đọc hồ sơ qua tác vụ đang đủ điều kiện. Quyền người theo dõi và quản trị giai đoạn mở rộng quyền đọc ở phạm vi tương ứng, không cấp quyền quyết định. Khi trả liên kết BPM, backend kiểm tra quyền đọc cả hai hồ sơ.
- API dùng Bearer token. Các lệnh đăng nhập, làm mới, đăng xuất và đổi mật khẩu kiểm tra origin chính xác cùng `X-FlowOps-CSRF: 1`. Cookie làm mới là HttpOnly. Các lệnh nghiệp vụ có thay đổi trạng thái dùng khóa idempotency và/hoặc phiên bản lạc quan theo từng endpoint.
- Điểm tích hợp chính gồm `GET /api/v1/requests?scope=VISIBLE`, `GET /api/v1/workflows/boards`, `GET /api/v1/workflows/{id}/stages/{step}/tasks`, `POST /api/v1/workflows/work-items`, `GET /api/v1/requests/{id}/handoff` và `GET /api/v1/bpm/handoffs`. [OpenAPI lưu trong repo](openapi.yaml)

## 6. Dữ liệu và triển khai

```mermaid
erDiagram
    WORKFLOW_DEFINITIONS ||--o{ WORKFLOW_VERSIONS : "có phiên bản"
    WORKFLOW_VERSIONS ||--o{ REQUESTS : "được ghim vào"
    REQUESTS ||--o{ REQUEST_REVISIONS : "lưu nội dung đã gửi"
    REQUEST_REVISIONS ||--o{ WORKFLOW_ACTIVATIONS : "chạy từng bước V2"
    REQUEST_REVISIONS ||--o{ TASKS : "giao việc trên revision"
    WORKFLOW_ACTIVATIONS |o--o{ TASKS : "tạo tác vụ V2"
    WORKFLOW_ACTIVATIONS ||--o{ WORKFLOW_WORK_ITEMS : "lưu việc con"
    REQUESTS ||--o| WORKFLOW_HANDOFFS : "làm hồ sơ nguồn"
    WORKFLOW_HANDOFFS |o--o| REQUESTS : "liên kết hồ sơ đích"
```

| Phần schema | Quan hệ và ràng buộc chính |
|---|---|
| V1–V9 | 21 bảng nền cho tài khoản, nhóm, mẫu, phiên bản, hồ sơ, revision, tác vụ, sự kiện, audit, thông báo, sự cố và idempotency. |
| V10 | `workflow_activations` lưu lần chạy từng bước. `workflow_join_arrivals` lưu nhánh đến điểm gộp. `workflow_work_items` lưu việc con. `workflow_permissions`, `request_followers` và `request_comments` lưu quyền và cộng tác. Tác vụ V2 tham chiếu lần chạy và vị trí người duyệt. |
| V11 | `workflow_handoffs` liên kết hồ sơ và revision nguồn với hồ sơ đích. Mỗi nguồn chỉ có một bàn giao. Trạng thái `DONE` đi kèm ID đích; `FAILED` đi kèm mã lỗi. |

Flyway là nguồn chuẩn cho schema chạy thực tế, gồm khóa ngoại, trigger và index có điều kiện. [Migration PostgreSQL](../server/src/main/resources/db/migration)

Nghiệm thu local ngày 16/12/2026 đạt **85 bài backend**, **39 ca Playwright** và frontend build thành công. Bài tải đạt ngưỡng script với 20 người dùng ảo. Bài sao lưu và khôi phục đối soát 7 bảng trên database kiểm thử. [Báo cáo nghiệm thu](release_acceptance_report.md)

Phạm vi hiện tại là SRS 2.0 và MVP nội bộ. Chuyển tiếp duyệt cho người ngoài khối, quay lại giai đoạn, giao riêng việc con, SLA theo lịch làm việc, tích hợp ngoài, ký số và nhập/xuất Excel thuộc phạm vi mở rộng. Môi trường production cần xác nhận tải, lịch sao lưu, RPO/RTO và chính sách cấp tài khoản. [Runbook quản trị](Admin_Runbook.md)
