# Hồ sơ, tác vụ và routing

## Từ hồ sơ nháp tới task đầu tiên

| Bước | Code thực hiện | Kết quả lưu |
|---|---|---|
| Chọn quy trình | `GET /api/v1/workflows/available` | Frontend lấy `activeVersionId` để gửi khi tạo hồ sơ |
| Tạo hồ sơ | `POST /api/v1/requests` → `RequestService.createDraft` | `requests` có `workflow_version_id` cố định; `request_edits` bắt đầu bằng `{}` |
| Điền và lưu form | `PATCH /api/v1/requests/{id}/draft` → `updateDraft` | Chủ hồ sơ sửa working copy ở `DRAFT` hoặc `RETURNED`. Backend kiểm tra kiểu và field. |
| Gửi lần đầu | `POST /api/v1/requests/{id}/submit` → `submitRequest` | Kiểm tra field bắt buộc, chụp ngữ cảnh tổ chức, tạo revision số 1, chuyển hồ sơ sang `PENDING` và tạo task ở start step. |
| Trả bổ sung | `POST /api/v1/tasks/{id}/decisions` với `REQUEST_CHANGES` | Đóng task, đưa hồ sơ sang `RETURNED` và đưa dữ liệu revision về working copy để chỉnh sửa. |
| Gửi lại | `POST /api/v1/requests/{id}/resubmit` → `resubmitRequest` | Kiểm tra dữ liệu, tạo revision kế tiếp và bắt đầu lại từ start step của version đã gắn. |

`DynamicFormRenderer` tạo input theo schema. Number được gửi dưới dạng số, VND giữ dạng chuỗi, bool giữ giá trị `true` hoặc `false`. Trang chi tiết bỏ giá trị trống trước khi lưu. Khi submit, backend lấy bản working copy đã lưu, vì vậy cần bấm lưu nội dung chỉnh sửa trước.

Bản ghi `request_revisions` chỉ thêm mới ở DB. Approver xử lý dữ liệu của revision gắn với task, kể cả khi sau đó workflow đã có phiên bản mới. Khi resubmit, code hiện đặt `restartRequired=true` và `changedFields=[]`. Việc chỉ chạy lại một phần quy trình dựa trên `affectsApproval=false` chưa nằm trong luồng này.

[RequestController](../../server/src/main/java/com/flowops/requests/api/RequestController.java) · [RequestService](../../server/src/main/java/com/flowops/requests/application/RequestService.java) · [DynamicFormRenderer](../../client/src/features/my-requests/components/DynamicFormRenderer.tsx) · [RequestDetailPage](../../client/src/features/my-requests/pages/RequestDetailPage.tsx)

## Gán người xử lý

`AssignmentResolver.resolveAssignment` nhận step và hồ sơ rồi trả thông tin gán. `USER`, `REQUESTER_MANAGER` và `DEPARTMENT_MANAGER` đi tới `ASSIGNED` nếu có người đang active và khác người tạo hồ sơ. Khi không tìm được người phù hợp, kết quả là `NEEDS_ASSIGNMENT`. `GROUP` tạo `GROUP_OPEN` với nhóm ứng viên để luồng claim nhận task. SLA của step được chuyển thành `dueAt` khi tạo task.

Submit ghi incident `ASSIGNMENT_REQUIRED` nếu task đầu thiếu người. Lỗi này khác với `ROUTING_ERROR`, vốn xuất hiện khi không chọn được cạnh hợp lệ hoặc dữ liệu rule lỗi. Hai loại dùng chung bảng `workflow_incidents`. [AssignmentResolver](../../server/src/main/java/com/flowops/workflowruntime/application/AssignmentResolver.java) · [Schema operations](../../server/src/main/resources/db/migration/V4__operations.sql)

## Khi approver bấm duyệt

1. `TaskService.decideTask` mở transaction quyết định, khóa request rồi task, kiểm tra task còn pending và người thao tác được giao. Nếu đang có `ROUTING_ERROR OPEN`, quyết định và claim trả `409 ROUTING_ERROR_OPEN`.
2. Với `APPROVE`, service ghi thông tin task hoàn thành và liên kết approval với revision. `WorkflowEngine.evaluateNext` đọc cạnh từ step hiện tại theo priority tăng dần.
3. Engine kiểm tra version của step, transition và target. Điều kiện default phải rỗng và đặt cuối. `RuleEvaluator` đọc JSON bằng Jackson, chạy whitelist toán tử và dùng schema của version đã gắn để so sánh. `all` là AND, `any` là OR. Field optional chưa có giá trị cho kết quả false. Nếu operand sai kiểu, engine trả lỗi kể cả khi default có thể khớp. VND được so sánh chính xác theo số; mã select như `001` giữ ngữ nghĩa chuỗi.
4. Cạnh khớp đầu tiên có target `STEP` trả step tiếp theo và thông tin gán. Service cập nhật `currentStep`, flush task cũ đã hoàn thành rồi chèn task mới. Flush tránh va vào unique index chỉ cho một task `PENDING` mỗi hồ sơ.
5. Target `END_APPROVED` kết thúc hồ sơ và gửi thông báo. Theo thiết kế runtime hiện hành, bước đã lưu không có cạnh đi cũng được coi là bước cuối. Validator publish cấu hình mới yêu cầu default rõ ràng ở mỗi bước.
6. Với `REJECT`, service yêu cầu lý do rồi kết thúc hồ sơ ở `REJECTED`. Với `REQUEST_CHANGES`, service yêu cầu lý do rồi trả hồ sơ về luồng bổ sung.

Ví dụ bước quản lý có rule `{"field":"amount","op":"GTE","value":"10000000"}` ở priority 1, đích `STEP FINANCE`. Priority 2 là default `END_APPROVED`. Amount `"12000000"` đi tài chính. Amount `"9000000"` kết thúc ở quản lý. Nếu revision cũ bị lỗi và lưu amount dưới dạng số JSON `12000000`, engine trả `ROUTING_ERROR`.

[TaskService](../../server/src/main/java/com/flowops/approvals/application/TaskService.java) · [WorkflowEngine](../../server/src/main/java/com/flowops/workflowruntime/application/WorkflowEngine.java) · [RuleEvaluator](../../server/src/main/java/com/flowops/workflowruntime/application/RuleEvaluator.java)

## Lỗi routing và rollback

Khi engine báo lỗi, `TaskService` ném `RoutingFailure`. Transaction quyết định rollback nên task vẫn `PENDING`, hồ sơ vẫn `PENDING` và không có approval mới. Sau đó `recordRoutingFailure` mở transaction riêng, khóa lại request/task và kiểm tra revision, version, step và assignee hiện tại. Nếu ngữ cảnh vẫn khớp, nó ghi một incident `ROUTING_ERROR OPEN`, request event, audit và thông báo. API trả `422 ROUTING_ERROR` cho lần thao tác này. Gửi lại khi incident còn mở trả `409` và giữ một incident.

Recovery của admin là luồng riêng theo WF09. Việc ghi incident ở đây dừng quyết định; nó không tự sửa rule của bản đã publish hay chuyển hồ sơ sang bản mới. [WF09 trong thiết kế team](../FlowOps_Team_Development_Design.md)
