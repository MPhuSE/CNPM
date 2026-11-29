# Publish, version pin và tính bất biến

## Một ví dụ để lần code

Workflow mua sắm đang có bản 1 `PUBLISHED`. Hồ sơ A đã tạo và đang dùng bản 1. Admin clone bản 1 thành bản 2 `DRAFT`, sửa điều kiện, validate và publish.

```mermaid
sequenceDiagram
    actor Admin
    participant Service as WorkflowConfigService
    participant DB as PostgreSQL
    Admin->>Service: POST publish bản 2
    Service->>DB: Khóa definition, sau đó khóa version 2
    Service->>DB: Đọc lại schema, step và rule
    Note over Service: Kiểm tra lockVersion, DRAFT và validate
    Service->>DB: Bản 1 thành ARCHIVED rồi flush
    Service->>DB: Bản 2 thành PUBLISHED rồi flush
    Service->>DB: Ghi audit archive và publish
    alt Audit thành công
        Service->>DB: Commit
        Service-->>Admin: 200
    else Audit lỗi
        Service->>DB: Rollback cả hai trạng thái và audit
        Service-->>Admin: Lỗi kỹ thuật
    end
```

## Lần theo `publishVersion`

1. Controller lấy ID admin từ principal và chuyển `versionId` cùng `lockVersion` vào service. Khuyến nghị gửi `lockVersion` lấy từ GET version. API hiện cho phép bỏ body để giữ tương thích với frontend cũ. Backend vẫn giữ khóa và kiểm tra `DRAFT` trong trường hợp này.
2. `lockVersion` truy vấn ID definition trước khi lấy khóa ghi trên definition và version. Tất cả thao tác cấu hình ghi trên cùng definition đi qua khóa này. Hai admin publish cùng một draft phải chờ nhau. Với cùng token, lệnh thứ hai thấy token cũ và nhận `409`. Nếu bỏ token, lệnh sau vẫn bị từ chối vì version đã rời `DRAFT`.
3. `configuration` đọc lại cấu hình đang lưu dưới khóa, dùng JSON tree để giữ kiểu số khi đọc schema và rule. `validateConfig(..., true)` chạy lại trên dữ liệu này kể cả khi client đã gọi `/validate` trước đó.
4. Nếu đang có bản published, service đổi nó sang `ARCHIVED` và `flush()`. PostgreSQL kiểm tra unique index từng lệnh ghi. Flush bản cũ trước giải phóng vị trí `PUBLISHED` cho bản mới.
5. Service cập nhật version mới thành `PUBLISHED`, gắn `publishedBy`, `publishedAt`, rồi flush. Flush gửi SQL trong transaction hiện tại. Commit ở cuối method mới làm kết quả xuất hiện với transaction khác.
6. Hai audit action `WORKFLOW_VERSION_ARCHIVED` và `WORKFLOW_VERSION_PUBLISHED` được lưu vào `audit_logs` trong cùng transaction. Publish đầu tiên chỉ ghi action publish. Nếu insert audit thất bại, các SQL flush trước đó cùng rollback.

Archive thủ công chỉ nhận version `PUBLISHED`, kiểm tra token, chuyển `ARCHIVED` và ghi audit. Khi không còn version published, workflow biến mất khỏi danh sách nhận mới. [WorkflowConfigService](../../server/src/main/java/com/flowops/workflowconfig/application/WorkflowConfigService.java) · [Repository khóa definition](../../server/src/main/java/com/flowops/workflowconfig/infrastructure/persistence/SpringDataWorkflowDefinitionRepository.java)

## Vì sao A vẫn dùng bản 1?

- Hồ sơ có khóa ngoại `requests.workflow_version_id`. Sau khi publish, A vẫn trỏ bản 1. Đọc biểu mẫu, submit, resubmit và routing đều dùng `request.getWorkflowVersion()`.
- Lúc tạo hồ sơ mới, `RequestService.createDraft` lấy khóa đọc trên definition trước khi đọc lại trạng thái version. Khóa đọc có thể chạy cùng các request tạo hồ sơ khác nhưng phải chờ publish/archive đang giữ khóa ghi trên cùng definition. Nếu publish thắng trước, tạo hồ sơ bằng ID bản cũ trả `422 WORKFLOW_VERSION_CLOSED`. Nếu tạo hồ sơ thắng trước, hồ sơ được ghi hợp lệ với bản đang published tại thời điểm đó.
- Sau publish, `/workflows/available` trả bản 2. Nếu A vẫn có bước duyệt, A tiếp tục dùng graph và rule của bản 1 đã archive. Clone tạo bản ghi mới nên việc thay schema của bản 2 không sửa bản 1.

[RequestService](../../server/src/main/java/com/flowops/requests/application/RequestService.java) · [V3 — request runtime](../../server/src/main/resources/db/migration/V3__request_runtime.sql)

## PostgreSQL bảo vệ thêm ở đâu?

- **V5** có hai partial unique index, mỗi definition được tối đa một version `DRAFT` và một version `PUBLISHED`. Có thể có nhiều bản `ARCHIVED`.
- **V8** chặn sửa hoặc xóa row version sau publish. Bản published chỉ được đổi sang archived cùng metadata ghi nhận cập nhật như `updated_at` và `lock_version`. Schema, start step, người publish và thời điểm publish vẫn giữ nguyên.
- Trigger trên steps và transitions kiểm tra version trước khi insert, update hoặc delete. Nó lấy khóa chia sẻ trên các version liên quan để việc thay dữ liệu con phải phối hợp với việc publish. Áp dụng cho cả version nguồn và version đích nếu một câu SQL chuyển row sang version khác.
- Ràng buộc DB là lớp bảo vệ cuối khi thao tác đi thẳng vào SQL. Service kiểm tra trước để trả lỗi có ngữ cảnh qua API.

[V5 — ràng buộc/index](../../server/src/main/resources/db/migration/V5__constraints_indexes.sql) · [V8 — immutable guards](../../server/src/main/resources/db/migration/V8__workflow_immutability.sql)
