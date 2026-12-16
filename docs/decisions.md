# FlowOps V21 — Nhật ký quyết định

Trang này ghi các quyết định hiện hành. [Đặc tả SRS 2.0](FlowOps_Team_Development_Design.md) lưu bối cảnh ban đầu và lịch sử thay đổi.

## Hành vi đã triển khai

| Quyết định | Hành vi |
|---|---|
| AD08 · Phiên đăng nhập | JWT truy cập có hạn 15 phút và gắn với phiên database có hạn tuyệt đối 7 ngày. Làm mới thay khóa refresh và chỉ lưu hash. Đăng xuất thu hồi phiên hiện tại. Đổi mật khẩu thu hồi mọi phiên của tài khoản. |
| SCRUM-75 · Origin, cookie và giới hạn | Auth POST kiểm tra origin và `X-FlowOps-CSRF: 1`. Cookie refresh dùng HttpOnly, SameSite=Lax và Secure ở profile production. Mặc định giới hạn 5 lần sai theo tài khoản và 30 lần được nhận theo IP trong 15 phút. Bộ đếm nằm trong từng tiến trình. |
| SCRUM-76 · Tổ chức | Ba vai trò hệ thống. Khóa phiên bản người dùng được kiểm tra khi sửa cùng thay đổi thành viên nhóm. Quyền tổ chức được cập nhật đồng thời với điều phối tác vụ bị ảnh hưởng. Admin hoạt động cuối cùng được bảo vệ. |
| SCRUM-77 · Quyền theo ngữ cảnh | Quyền xem, nhận việc và duyệt lấy từ vai trò và thành viên nhóm hiện tại. Admin xem hồ sơ đã gửi, bản nháp làm việc thuộc chủ hồ sơ. Cấm tự duyệt. V2 cấp thêm quyền theo dõi, quản trị quy trình và quản trị giai đoạn. |
| DEC01 · Gửi lại sau bổ sung | V21 dùng cấu hình đã ghim để xác định duyệt lại hay nối tiếp. Nếu giữ hiệu lực phê duyệt, hệ thống có thể khôi phục bước, nhánh và các quyết định còn hợp lệ. Hồ sơ cũ thiếu ngữ cảnh có lý do duyệt lại. |
| DEC02 · Phân công và SLA | Phân công lại và ủy quyền giữ hạn tác vụ. Trả giai đoạn dùng chính sách `KEEP` hoặc `RECALCULATE` của bước. Lịch SLA nằm trong phiên bản mẫu. |
| V21 · Bàn giao và gửi sự kiện | Bàn giao ghim phiên bản mẫu đích, đối chiếu trường và ngăn lặp. Email và webhook dùng mã ổn định khi thử lại. Bucket chứng từ giữ tệp, database giữ metadata theo hồ sơ và revision. |

## Mục do môi trường triển khai quyết định

| Mục | Trạng thái và dữ liệu cần ghi |
|---|---|
| DEC03 · Ngưỡng tải | Ngưỡng hiện dùng trong k6 là p95 đọc dưới 500 ms, ghi dưới 800 ms và lỗi dưới 1%. Cần chốt quy mô tải và ngưỡng trên hạ tầng đích. |
| DEC04 · Sao lưu và khôi phục | Cần chốt tần suất sao lưu đồng bộ PostgreSQL/S3, thời gian dữ liệu có thể mất tối đa (RPO), thời gian khôi phục mục tiêu (RTO) và người chịu trách nhiệm. Lần thử local chỉ cung cấp thời gian đo của môi trường thử. |
| TBD09 · Tài khoản và proxy | Cấu hình bí mật và origin theo môi trường, cấp tài khoản quản trị và vô hiệu hóa tài khoản mẫu không dùng. Kiểm tra proxy trước khi chốt giới hạn IP. Với nhiều instance, xác nhận cơ chế giới hạn dùng chung trước khi mở tải thật. |
| Receiver và dịch vụ liên kết | Kiểm tra riêng kho chứng từ, email gateway, webhook HTTPS, quyền credential và nhật ký thử lại trên staging. |

[Runbook V21](Admin_Runbook.md) · [Báo cáo nghiệm thu](release_acceptance_report.md)
