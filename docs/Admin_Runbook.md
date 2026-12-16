# FlowOps V21 — Runbook quản trị

Dùng cho người triển khai và vận hành FlowOps. [Thiết kế hệ thống](FlowOps_System_Design.md) · [Kịch bản pilot](Workflow_V2_Pilot.md) · [Báo cáo nghiệm thu](release_acceptance_report.md)

## Triển khai và cấp tài khoản

1. Chuẩn bị PostgreSQL 16 trở lên, JDK 21 và frontend được build bằng Node.js 22. Dựng một cơ sở dữ liệu và một bucket chứng từ riêng cho mỗi môi trường. Dùng `server/target/flowops-server-1.0.0-SNAPSHOT.jar` và `client/dist/` từ cùng một bản mã.
2. Chạy backend với `SPRING_PROFILES_ACTIVE=prod` trên staging hoặc production, dùng URL JDBC, người dùng, mật khẩu và khóa JWT riêng do môi trường cấp. Phục vụ frontend qua HTTPS, chuyển tiếp `/api` đến backend và cấu hình fallback về `index.html` cho các route của ứng dụng. Đặt `FLOWOPS_CORS_ORIGINS` theo origin HTTPS chính xác. Profile `prod` bật cookie Secure.
3. Kiểm tra `/actuator/health` trả `UP` và migration cuối cùng đã áp dụng. Trên PostgreSQL, chạy `SELECT version, description, success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 1;`.
4. Cấp mật khẩu riêng cho tài khoản quản trị trước khi mở truy cập. V7 tạo dữ liệu mẫu ở vị trí Flyway chung. Với một môi trường mới, người vận hành cơ sở dữ liệu được ủy quyền cần cấp mật khẩu quản trị bằng hash BCrypt theo chính sách môi trường rồi đăng nhập để cấu hình người dùng. Vô hiệu hóa các tài khoản mẫu không dùng trước khi mở cho người dùng thật. Tránh dùng cơ sở dữ liệu nghiệp vụ làm đích của các lệnh cấp mật khẩu demo trong CI.
5. Kiểm tra đăng nhập, làm mới phiên, đăng xuất, đọc/gửi đề xuất, mở việc và tải chứng từ qua origin thật. Kiểm tra hành vi `429` và cách proxy chuyển địa chỉ khách khi cấu hình giới hạn đăng nhập. Bộ đếm hiện lưu theo từng tiến trình.

| Nhóm | Biến cấu hình |
|---|---|
| PostgreSQL | `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` |
| HTTP và phiên | `SERVER_PORT`, `FLOWOPS_JWT_SECRET`, `FLOWOPS_CORS_ORIGINS` |
| Chứng từ | `FLOWOPS_ATTACHMENTS_BUCKET`, `FLOWOPS_ATTACHMENTS_REGION`, `FLOWOPS_ATTACHMENTS_ENDPOINT` nếu dùng kho tương thích S3. AWS SDK dùng chuỗi credential mặc định. Quyền của dịch vụ gồm đọc, ghi và xóa ở prefix `request-attachments/`. |
| Email | `FLOWOPS_EMAIL_ENABLED`, `FLOWOPS_EMAIL_ENDPOINT`, `FLOWOPS_EMAIL_TOKEN`, `FLOWOPS_EMAIL_FROM` |
| Webhook | `FLOWOPS_WEBHOOK_ENABLED`, `FLOWOPS_WEBHOOK_ALLOWED_HOSTS` với danh sách tên miền chính xác, phân tách bằng dấu phẩy. |

## Quản trị người dùng và mẫu

- **Tài khoản & Nhóm** quản lý người dùng, phòng ban, quản lý trực tiếp và nhóm duyệt. Ba vai trò hệ thống là `ROLE_ADMIN`, `ROLE_EMPLOYEE` và `ROLE_APPROVER`. Một người có thể có nhiều vai trò. Khi cập nhật qua API, gửi `lockVersion` của người dùng và `memberVersions` của các thành viên bị thay đổi.
- Mật khẩu mới cần ít nhất 15 ký tự Unicode và tối đa 72 byte UTF-8. Hệ thống bảo vệ admin hoạt động cuối cùng. Admin xem hồ sơ đã gửi trong phạm vi được cấp. Quyết định vẫn cần quyền xử lý hiện tại và kiểm tra người gửi.
- **BPM → Thiết kế quy trình** quản lý mẫu Request và Workflow. Tạo bản nháp, đặt trường dữ liệu, bước, người nhận và điều kiện, rồi xác thực trước khi xuất bản. Nếu cập nhật mẫu đã xuất bản, tạo bản nháp từ phiên bản đang dùng. Hồ sơ đã mở giữ phiên bản đã ghim.
- Khi cấu hình bàn giao, xuất bản phiên bản đích trước rồi ánh xạ các trường bắt buộc ở bản nguồn. Cấp quyền quản trị cả quy trình bằng cách để trống mã bước, hoặc chọn mã bước để giới hạn ở giai đoạn. Dùng **Cấu hình V1** cho các mẫu cũ.
- Trong **Ủy quyền phê duyệt**, chọn phiên bản đã phát hành, bước duyệt, người chính, người thay thế và khoảng hiệu lực. Tác vụ giữ hạn hiện tại. Khi hết hiệu lực, quyền quyết định được tính lại theo người chính và ứng viên hiện còn hợp lệ.

## Xử lý sự cố

| Dấu hiệu | Việc cần kiểm tra |
|---|---|
| Chưa phân công | Mở **Điều phối & Sự cố** hoặc bảng Workflow trong phạm vi được cấp. Kiểm tra ứng viên, phân công kèm lý do và đối chiếu SLA. |
| Định tuyến hoặc quy trình con lỗi | Kiểm tra revision, phiên bản mẫu đã ghim và lỗi trong lịch sử. Sau khi xử lý nguyên nhân, dùng **Khôi phục** nếu trạng thái cho phép. |
| Bàn giao BPM lỗi | Mở **Lịch sử bàn giao**. Kiểm tra hoạt động của mẫu đích, trường bắt buộc và kiểu dữ liệu. Chọn **Chạy lại** sau khi khắc phục. Mỗi nguồn có tối đa một hồ sơ đích. |
| Không đăng nhập hoặc tải tệp được | Kiểm tra health, quyền hiện tại, origin, cấu hình bucket và phiên bản hồ sơ. Với `429`, dùng thời gian trong `Retry-After`. |
| Email hoặc webhook chưa gửi | Kiểm tra cờ bật, lỗi lần gửi, endpoint và trạng thái hàng đợi. Kiểm tra receiver xử lý lại theo cùng mã sự kiện hoặc khóa idempotency. |

## Nâng cấp V11 lên V21

1. Tạo bản sao V11 trên staging. Ghi số hồ sơ, revision, tác vụ đang mở, hồ sơ bàn giao và các bản mẫu đã xuất bản trước khi nâng cấp.
2. Chạy backend V21 trên bản sao để Flyway áp dụng V12–V21. Kiểm tra health, lịch sử Flyway, hồ sơ cũ, quyền xem và các tác vụ chưa xử lý. Chạy [ma trận nghiệm thu V21](Approved_Plan_Acceptance.md).
3. Trước cửa sổ production, chốt bản mã, thời gian dừng ghi, điểm sao lưu, thời gian khôi phục mục tiêu và người ra quyết định. Ghi kết quả vào [báo cáo nghiệm thu](release_acceptance_report.md).
4. Nếu cần quay lại V11, chuyển sang cơ sở dữ liệu và kho chứng từ đã khôi phục từ trước khi nâng cấp rồi chạy lại bản ứng dụng tương ứng. Đối chiếu dữ liệu phát sinh sau thời điểm sao lưu trước khi mở ghi trở lại.

## Sao lưu và khôi phục

Cần Bash, `pg_dump`, `pg_restore`, `psql` và AWS CLI. Thiết lập `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, cơ chế cấp mật khẩu PostgreSQL, quyền lấy đối tượng S3, `FLOWOPS_ATTACHMENTS_BUCKET` và `FLOWOPS_BACKUP_BUCKET`. Với dịch vụ tương thích S3, đặt `FLOWOPS_ATTACHMENTS_ENDPOINT` cho cả hai bucket.

```bash
bash scripts/flowops-backup.sh backup
bash scripts/flowops-backup.sh restore 20261216T090000Z
```

Lệnh sao lưu dùng database và bucket nguồn. Tạm dừng ghi ứng dụng và các worker ghi dữ liệu hoặc dọn tệp để bản sao PostgreSQL và S3 cùng mốc. Dùng timestamp thực tế của bản sao khi khôi phục. Dấu `complete` được ghi khi dump và bản sao tệp đã có trong kho sao lưu.

Khi khôi phục, trỏ `PGDATABASE` và `FLOWOPS_ATTACHMENTS_BUCKET` sang đích riêng, với database trống và prefix `request-attachments/` trống. Nếu khôi phục dở dang, dùng đích trống khác cho lần thử tiếp theo. Đối chiếu hồ sơ, revision, quyết định, bàn giao, nhật ký kiểm toán, số lượng tệp và nội dung tệp từ hai revision. Ghi thời điểm dữ liệu có thể phục hồi và thời gian thực tế đến khi dịch vụ hoạt động.

## Email, webhook và theo dõi tải

- Gateway email nhận POST HTTPS, Bearer token và JSON với `from`, `to` dạng mảng, `subject`, `text`. Gateway phải lưu kết quả theo `Idempotency-Key` trong tối thiểu 24 giờ.
- Webhook gửi HTTPS đến host được cho phép. Ba sự kiện là `REQUEST_APPROVAL_RECORDED`, `STAGE_COMPLETED` và `WORKFLOW_COMPLETED`. Xác thực `X-FlowOps-Signature` bằng HMAC-SHA256 trên `<X-FlowOps-Timestamp>.<JSON gốc>`, với khóa là các byte giải từ chuỗi hex. Dùng `X-FlowOps-Event` để khử trùng. Lưu khóa ký lúc tạo endpoint.
- Chạy [kịch bản k6](../scripts/load-test.js) với tài khoản Employee đã cấp trên staging và dữ liệu có thể tạo hồ sơ kiểm thử. Ghi số request, tỷ lệ lỗi, p95 đọc/ghi và backlog worker. Dùng ngưỡng đã thống nhất với người vận hành cho quyết định mở production. [Nhật ký quyết định](decisions.md)
