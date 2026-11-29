# Cấu hình workflow và kiểm tra draft

## Endpoint và điểm đọc code

Các đường dẫn dưới đây tính từ `/api/v1`. Tác vụ cấu hình thuộc admin. Endpoint `/workflows/available` mở cho employee và admin, chỉ trả workflow đang active và có bản published.

| API | Phương thức service | Kết quả |
|---|---|---|
| `GET /workflows/available` | `getAvailableWorkflows` | Workflow đang nhận mới cùng `activeVersionId` |
| `GET /workflows` | `getAllWorkflows` | Danh mục phân trang cho admin |
| `POST /workflows` | `createDefinition` | `201`, definition mới theo mã đã nhập |
| `PATCH /workflows/{definitionId}` | `updateDefinition` | `200`, cập nhật tên, mô tả, active, kiểm tra `lockVersion` |
| `POST /workflows/{definitionId}/versions` | `createDraft` | `201`, một draft mới hoặc clone. Đã có draft thì `409 DRAFT_EXISTS` |
| `GET /workflow-versions/{versionId}` | `getVersionDetail` | Schema, steps, transitions và `lockVersion` |
| `PATCH /workflow-versions/{versionId}` | `updateDraft` | `200`, thay toàn bộ cấu hình draft |
| `POST /workflow-versions/{versionId}/validate` | `validateDraft` | `200`, danh sách `{path, message}`. Mảng rỗng nghĩa là draft sẵn sàng ở thời điểm kiểm tra |
| `POST /workflow-versions/{versionId}/publish` | `publishVersion` | `200` khi commit publish thành công |
| `POST /workflow-versions/{versionId}/archive` | `archiveVersion` | `204`, ngừng nhận hồ sơ mới qua version này |
| `DELETE /workflow-versions/{versionId}?lockVersion=...` | `deleteDraft` | `204`, xóa draft và cấu hình con |

[WorkflowController](../../server/src/main/java/com/flowops/workflowconfig/api/WorkflowController.java) · [WorkflowVersionController](../../server/src/main/java/com/flowops/workflowconfig/api/WorkflowVersionController.java) · [WorkflowCommands](../../server/src/main/java/com/flowops/workflowconfig/api/dto/WorkflowCommands.java) · [WorkflowConfigService](../../server/src/main/java/com/flowops/workflowconfig/application/WorkflowConfigService.java)

## Tạo, clone và sửa

1. `createDefinition` lưu `workflow_definitions`. Mã workflow có unique constraint trong DB. `updateDefinition` giữ khóa definition và kiểm tra `lockVersion` rồi mới sửa metadata.
2. `createDraft` khóa definition trước khi kiểm tra draft đang có và cấp `versionNo`. Với draft trống, schema ban đầu là `{"fields":[]}`. Nếu có `cloneFromVersionId`, service yêu cầu version nguồn thuộc cùng definition.
3. Khi clone, `configuration` đọc schema, step và transition từ nguồn. `writeConfig` tạo từng step với ID DB mới, rồi tra `stepKey` để gắn lại start step, cạnh đi và cạnh đến. Cấu hình mới ghi `affectsApproval=true` cho các field khi DEC01 còn OPEN, kể cả khi bản seed cũ chứa giá trị `false`.
4. Khi lưu draft, `updateDraft` khóa definition rồi version, kiểm tra trạng thái `DRAFT` và token chống ghi đè. `clearConfig` bỏ tham chiếu tới start step, xóa transitions trước khi xóa steps để giữ đúng khóa ngoại. `writeConfig` tạo lại graph và gắn start step cuối cùng. Chuỗi thao tác nằm cùng transaction nên lỗi giữa chừng rollback cấu hình cũ.
5. `deleteDraft` dùng cùng thứ tự khóa và xóa cấu hình con trước khi xóa version. `@Version` là token phát hiện snapshot cũ. `versionNo` là số thứ tự phát hành. Client dùng `lockVersion` trong response gần nhất cho lần ghi tiếp theo.

## Validator làm gì?

| Thời điểm | Kiểm tra |
|---|---|
| Sửa draft | `validateConfig(..., false)` kiểm tra kiểu JSON, schema, field, step, khóa tham chiếu, rule và cạnh. Admin có thể lưu draft còn thiếu start hoặc chưa có đủ default. |
| Validate riêng và publish | `validateConfig(..., true)` thêm điều kiện sẵn sàng. Cần start hợp lệ, mọi step tới được, không có vòng lặp và mỗi step có đúng một default ở cuối. |
| Sửa working copy của hồ sơ | `validateFormData(..., false)` kiểm tra field đã khai báo và giá trị nào đang có. |
| Submit và resubmit | `validateFormData(..., true)` bổ sung kiểm tra field bắt buộc theo schema của version hồ sơ đã gắn. |

- Bảy kiểu gồm `text`, `number`, `vnd`, `date`, `select`, `bool`, `url`. `number` dùng số JSON. `vnd` dùng chuỗi chữ số nguyên dương để giữ chính xác số lớn. Ngày dùng `yyyy-MM-dd`, select dùng `value` trong options, bool dùng boolean JSON và URL yêu cầu HTTPS kèm host, không có credentials.
- Validator chặn tên field trùng, type lạ, thuộc tính schema ngoài whitelist, giá trị sai kiểu, assignee ID không đúng và rule tham chiếu field không tồn tại. Violation chỉ tới đường dẫn như `transitions[0].conditionExpression` hoặc `formData.amount`.
- `validateGraph` đếm cạnh đi vào từng node và lấy lần lượt các node có bậc vào bằng 0. Nếu xử lý ít hơn số bước thì còn chu trình. Sau đó nó duyệt từ start để đếm bước tới được. Hai phép kiểm tra bắt cả vòng lặp nằm trong một cụm bị tách khỏi start.
- Một target `STEP` phải có `toStepKey` nằm trong danh sách steps của draft. `END_APPROVED` không có `toStepKey`. Khóa ngoại tổ hợp trong DB buộc bước đi và bước đến thuộc `workflow_version_id` của transition.
- Priority nhỏ chạy trước và duy nhất theo từng bước. Default dùng điều kiện rỗng, đứng cuối. Condition dùng `{field, op, value}`, nhóm `all` hoặc nhóm `any`. Các toán tử so sánh thứ tự `GT/GTE/LT/LTE` áp dụng cho số, VND và ngày.

Lưu cấu hình hoặc publish sai trả `422 WORKFLOW_VALIDATION_FAILED` với `details`. JSON không đọc được hoặc sai kiểu DTO trả `400 INVALID_INPUT`. `lockVersion` cũ trả `409 STALE_WORKFLOW_VERSION`. [WorkflowValidator](../../server/src/main/java/com/flowops/workflowconfig/application/WorkflowValidator.java) · [RuleOperator](../../server/src/main/java/com/flowops/workflowconfig/domain/RuleOperator.java) · [GlobalExceptionHandler](../../server/src/main/java/com/flowops/shared/infrastructure/GlobalExceptionHandler.java)
