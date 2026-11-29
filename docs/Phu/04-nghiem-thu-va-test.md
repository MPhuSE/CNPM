# Nghiệm thu và kiểm thử workflow

## Đối chiếu theo tiêu chí

| Tiêu chí FR04–07 | Test và điều cần quan sát |
|---|---|
| Unknown field và bad type | `WorkflowValidatorTest` chặn field lạ, VND sai representation, bool sai kiểu, type schema lạ và rule tham chiếu field không có. |
| DAG và reachability | `WorkflowValidatorTest` chặn vòng lặp, bước tách khỏi start và target không có trong draft. |
| Rule, priority, default | `RuleEvaluatorTest` kiểm tra AND/OR, `IN`, số VND lớn, operand sai kiểu và operator ngoài whitelist. `WorkflowEngineTest` kiểm tra ưu tiên, fallback, target khác version và lỗi routing có cờ riêng. |
| Publish validate lại | `WorkflowPublishIntegrationTest.publishRevalidatesTheStoredDraft` thử publish draft thiếu cấu hình và kiểm tra bản cũ vẫn nhận mới. |
| Publish đồng thời và pin | `concurrentPublishExposesExactlyOneVersionAndKeepsExistingRequestsPinned` gửi hai lệnh cùng token. Một lệnh thành công, một lệnh stale. Chỉ bản mới xuất hiện trong `available`, hồ sơ cũ vẫn giữ ID ban đầu. Gửi ID cũ khi tạo hồ sơ mới bị từ chối. |
| Immutable guards | Cùng integration test thử update trực tiếp version archived, update step và delete transition của version published. PostgreSQL từ chối cả ba. |
| Audit lỗi rollback | `auditInsertFailureRollsBackBothPreviouslyFlushedVersionChanges` tạo trigger thử nghiệm chỉ chặn insert audit publish của draft đang test. Trigger kiểm tra SQL đã thấy bản cũ `ARCHIVED` và bản mới `PUBLISHED` trong transaction rồi mới gây lỗi. Sau rollback, trạng thái, lock token và audit về mức ban đầu; bỏ trigger thì publish lại thành công. |
| Lỗi routing khác END | Smoke HTTP/PostgreSQL của commit routing chạy cả nhánh `STEP`, `END_APPROVED` và fixture revision có dữ liệu sai kiểu. Ca lỗi xác nhận request/task vẫn `PENDING`, revision chưa có approval, có một incident và lần thử lại trả `409`. |

[Test validator](../../server/src/test/java/com/flowops/workflowconfig/WorkflowValidatorTest.java) · [Test rule](../../server/src/test/java/com/flowops/workflowruntime/RuleEvaluatorTest.java) · [Test engine](../../server/src/test/java/com/flowops/workflowruntime/WorkflowEngineTest.java) · [Test tích hợp publish](../../server/src/test/java/com/flowops/workflowconfig/WorkflowPublishIntegrationTest.java)

## Chạy test tự động

Từ repo root, chạy test thuần Java trước:

```sh
cd server
sh mvnw -Dtest=WorkflowValidatorTest,RuleEvaluatorTest,WorkflowEngineTest test
```

Với Docker đang chạy, test tích hợp tự khởi tạo PostgreSQL 16 qua Testcontainers:

```sh
sh mvnw -Dtest=WorkflowPublishIntegrationTest test
```

Có thể dùng database PostgreSQL trống chỉ dành cho test khi không có Docker. Ví dụ dưới đây giả định PostgreSQL đang nghe ở cổng 5432, tài khoản `flowops` có quyền tạo DB và mật khẩu được cấp qua cấu hình kết nối:

```sh
createdb -h localhost -p 5432 -U flowops flowops_publish_test
FLOWOPS_TEST_JDBC_URL=jdbc:postgresql://localhost:5432/flowops_publish_test \
SPRING_DATASOURCE_USERNAME=flowops \
sh mvnw -Dtest=WorkflowPublishIntegrationTest test
```

Nếu PostgreSQL yêu cầu password, truyền `SPRING_DATASOURCE_PASSWORD` từ môi trường test. Test khởi chạy Flyway, thêm hai cột `lock_version` còn thiếu trong schema baseline của DB test và tạo trigger cố ý gây lỗi audit. Dùng DB dùng một lần. Cấu hình test này chưa sửa schema production. Seed đăng nhập V7 cũng đang có sai lệch hash so với tài khoản demo ghi trong README. [Baseline đã biết](../decisions.md)

Kết quả lần bàn giao publish là **3 test tích hợp PostgreSQL và 17 unit test** chạy thành công. Integration test chạy với PostgreSQL local 14 do Docker daemon không chạy trong môi trường kiểm tra. Unit test bao gồm validator, rule, engine và hai lớp regression auth. Đã chạy lại smoke HTTP cho cấu hình, publish và routing trên code đã chốt, đồng thời gửi payload mẫu bên dưới qua API để xác nhận lưu, validate và publish thành công.

## Chạy tay qua API

Dùng token admin, employee và approver hợp lệ cho DB test. Prefix các endpoint với `/api/v1` và gửi `Authorization: Bearer <token>`. Nếu đăng nhập qua API auth, dùng `Origin` được cấu hình và `X-FlowOps-CSRF: 1`. [OpenAPI chung](../openapi.yaml)

1. Admin gọi `POST /workflows` với `{"code":"PHU_REVIEW_01","name":"Workflow nghiệm thu"}`. Giữ ID definition. Dùng mã mới khi chạy lại.
2. Gọi `POST /workflows/{definitionId}/versions` với `{}`. Giữ ID draft và `lockVersion` từ response.
3. Gọi `PATCH /workflow-versions/{versionId}` với cấu hình bên dưới. Thay token và ID người duyệt theo dữ liệu DB test. Demo seed dùng user ID `2` và `5` làm approver.
4. Lấy `lockVersion` mới từ PATCH. Gọi `POST /workflow-versions/{versionId}/validate` với `{"lockVersion":"<mới>"}` và kiểm tra response `[]`. Gọi `POST /workflow-versions/{versionId}/publish` với cùng token. Kiểm tra GET version trả `PUBLISHED`.
5. Employee tạo hồ sơ bằng version vừa publish để kiểm tra pin. Gọi `POST /requests` với `workflowVersionId` và `title`, rồi `PATCH /requests/{id}/draft` với `{"formData":{"amount":"12000000"}}`. Gọi `POST /requests/{id}/submit` với `{}`. Approver bước đầu gọi `POST /tasks/{id}/decisions` với `{"action":"APPROVE"}`. Kiểm tra hồ sơ còn pending và xuất hiện task FINANCE. Dùng amount `"9000000"` cho hồ sơ khác và kiểm tra duyệt tại REVIEW dẫn tới `APPROVED`.
6. Admin clone từ version vừa publish qua `POST /workflows/{definitionId}/versions` với `{"cloneFromVersionId":"<version 1>"}`. Gửi hai lệnh publish đồng thời với cùng ID và token của version 2. Kỳ vọng một `200` và một `409`. GET version 1 trả `ARCHIVED`; `/workflows/available` chỉ trả version 2 cho definition này.
7. Đọc hồ sơ đã tạo ở bước 5. `workflowVersionId` của hồ sơ vẫn là ID version 1. Tạo hồ sơ mới bằng version 1 trả `422 WORKFLOW_VERSION_CLOSED`; dùng version 2 tạo được. Thử PATCH cấu hình version 1 hoặc 2 bằng token hiện tại, kỳ vọng `422 VERSION_NOT_DRAFT`.

### Payload PATCH draft mẫu

```json
{
  "lockVersion": "<lockVersion hiện tại>",
  "formSchema": {
    "fields": [
      {
        "key": "amount",
        "label": "Số tiền",
        "type": "vnd",
        "required": true,
        "affectsApproval": true
      }
    ]
  },
  "startStepKey": "REVIEW",
  "steps": [
    {
      "stepKey": "REVIEW",
      "stepName": "Quản lý duyệt",
      "displayOrder": 1,
      "assigneeType": "USER",
      "assigneeUserId": "2",
      "slaHours": 24
    },
    {
      "stepKey": "FINANCE",
      "stepName": "Tài chính duyệt",
      "displayOrder": 2,
      "assigneeType": "USER",
      "assigneeUserId": "5",
      "slaHours": 24
    }
  ],
  "transitions": [
    {
      "fromStepKey": "REVIEW",
      "targetType": "STEP",
      "toStepKey": "FINANCE",
      "conditionExpression": {"field": "amount", "op": "GTE", "value": "10000000"},
      "isDefault": false,
      "priority": 1
    },
    {
      "fromStepKey": "REVIEW",
      "targetType": "END_APPROVED",
      "conditionExpression": {},
      "isDefault": true,
      "priority": 2
    },
    {
      "fromStepKey": "FINANCE",
      "targetType": "END_APPROVED",
      "conditionExpression": {},
      "isDefault": true,
      "priority": 1
    }
  ]
}
```

Để thử validate âm, đổi target cuối của FINANCE về `STEP REVIEW` để sinh cycle, hoặc bỏ cạnh từ REVIEW tới FINANCE để sinh bước unreachable. Lưu vào một draft riêng rồi gọi validate. Để thử lỗi ngay khi lưu, đổi rule sử dụng field `unknown` hoặc gửi VND operand dạng số `10000000`. PATCH phải trả `422` và chỉ ra vị trí điều kiện.
