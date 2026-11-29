# Workflow FlowOps trên nhánh Phu

Ghi chú đọc code cho Minh Phú (LEADER), FR04–07, parent SCRUM-16. Tài liệu đi theo ba phần tính năng đã push trên `Phu`, từ cấu hình đến runtime và publish. Hợp đồng endpoint nằm trong [OpenAPI chung](../openapi.yaml), còn quyết định nghiệp vụ và các mục đang OPEN nằm trong [thiết kế team](../FlowOps_Team_Development_Design.md).

| Muốn hiểu | Đọc |
|---|---|
| Admin lưu gì khi tạo workflow, clone hay sửa draft? Validator chạy ở đâu? | [01 — Cấu hình và validate](01-cau-hinh-va-validate.md) |
| Vì sao cần khóa definition? Flush khác commit ở đâu? Audit lỗi thì sao? | [02 — Publish, version pin và bất biến](02-publish-va-bat-bien.md) |
| Từ lúc nhân viên tạo hồ sơ đến lúc approver duyệt hoặc gặp lỗi routing | [03 — Hồ sơ, task và routing](03-ho-so-va-routing.md) |
| Chạy test nào, thử API ra sao và đối chiếu kết quả thế nào? | [04 — Nghiệm thu và test](04-nghiem-thu-va-test.md) |

```mermaid
flowchart LR
    A["Admin tạo workflow"] --> B["Tạo hoặc clone DRAFT"]
    B --> C["Sửa cấu hình và validate"]
    C --> D["Publish trong một transaction"]
    D --> E["Nhân viên tạo hồ sơ gắn version"]
    E --> F["Submit tạo revision và tác vụ đầu tiên"]
    F --> G["Approver duyệt"]
    G --> H["STEP: tạo tác vụ kế tiếp"]
    G --> I["END_APPROVED: kết thúc hồ sơ"]
    G --> J["ROUTING_ERROR: rollback và ghi incident"]
```

Ba lớp dữ liệu dễ nhầm:

- Workflow **definition** là danh mục có mã, tên và bật/tắt nhận hồ sơ. **Version** chứa schema biểu mẫu và đồ thị duyệt. Sửa quy trình đang dùng bằng cách tạo một draft mới.
- **Working copy** là dữ liệu hồ sơ còn sửa được. Khi gửi duyệt, backend chụp **revision** để approver duyệt đúng dữ liệu tại thời điểm gửi.
- **Task** là lần xử lý một bước trên một revision. Nó mang workflow version và step cụ thể. Lỗi định tuyến được lưu thành **incident** để theo dõi điều phối.

| Commit | Phần đọc lại |
|---|---|
| [`f989e41`](https://github.com/MPhuSE/CNPM/commit/f989e41) | API cấu hình, clone, validation biểu mẫu, publish, OpenAPI và V8 |
| [`91ab84e`](https://github.com/MPhuSE/CNPM/commit/91ab84e) | DAG, rule typed, routing và incident |
| [`fb07370`](https://github.com/MPhuSE/CNPM/commit/fb07370) | Ràng buộc đồng thời khi nhận hồ sơ, flush/audit và test PostgreSQL |

Phạm vi bàn giao là backend API workflow và các điểm nó nối sang hồ sơ, tác vụ và điều phối. Editor hiện gọi `GET /api/v1/workflows/{id}`, trong khi backend chưa có endpoint GET theo definition ID. Các bước chạy tay sử dụng API trên [trang nghiệm thu](04-nghiem-thu-va-test.md). [Mã editor](../../client/src/features/workflow-builder/pages/WorkflowEditorPage.tsx)
