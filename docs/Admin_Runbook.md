# FlowOps — Runbook quản trị

Áp dụng cho bản `dev` với Request, Workflow, BPM và Flyway V1–V11. Xem [README](../README.md) để dựng môi trường và [thiết kế hiện hành](FlowOps_System_Design.md) để đối chiếu hành vi.

## Tài khoản và quyền

- Dùng **Tài khoản & Nhóm** để quản lý người dùng, phòng ban, quản lý trực tiếp và nhóm duyệt. Ba vai trò hệ thống là `ROLE_ADMIN`, `ROLE_EMPLOYEE`, `ROLE_APPROVER`. Một người có thể có nhiều vai trò.
- Mật khẩu mới cần ít nhất 15 ký tự Unicode và tối đa 72 byte UTF-8. API cập nhật người dùng yêu cầu `lockVersion`. Khi thay đổi thành viên nhóm, gửi `memberVersions` của các thành viên thay đổi. Hệ thống bảo vệ Admin hoạt động cuối cùng.
- **Hồ sơ được xem** liệt kê hồ sơ đã gửi trong phạm vi quản trị. Hồ sơ nháp thuộc người tạo. Quyền Admin không thay thế điều kiện nhận hoặc duyệt tác vụ. Người gửi không tự nhận hoặc tự duyệt hồ sơ của mình.
- Tài khoản mẫu V7 cần mật khẩu demo được cấp riêng theo môi trường. Quản lý thông tin đăng nhập và khóa JWT bên ngoài Git. Môi trường production dùng profile `prod`, HTTPS, `FLOWOPS_COOKIE_SECURE=true` và origin frontend được cho phép cụ thể.

## Cấu hình và xuất bản

1. Mở **BPM → Thiết kế quy trình** để tạo mẫu **Request** hoặc **Workflow**, tạo bản nháp V2 và cấu hình biểu mẫu, bước xử lý, người nhận và điều kiện.
2. Với bàn giao tự động, xuất bản mẫu đích Workflow trước. Sau đó chọn mẫu đích ở bản nháp Request, ánh xạ các trường bắt buộc, lưu nháp và xuất bản mẫu nguồn. [Cấu hình pilot](Workflow_V2_Pilot.md)
3. Để cập nhật mẫu đã xuất bản, tạo bản nháp từ phiên bản đang dùng. Việc xuất bản áp dụng cho phiên bản mới của mẫu. Kiểm tra riêng các hồ sơ đang chạy vì chúng tiếp tục dùng phiên bản đã ghim.
4. Ở phần quyền quy trình, cấp quyền theo mã người dùng. Để trống mã bước cho phạm vi cả quy trình hoặc chọn mã bước để giới hạn theo giai đoạn. Chỉ người được giao hợp lệ thực hiện quyết định hoặc hoàn thành công việc.
5. Mở **Cấu hình V1** trong BPM khi cần thao tác trên mẫu V1. Các trang và hồ sơ V1 được giữ để vận hành theo dữ liệu đã có.

## Điều phối và xử lý lỗi

| Hiện tượng | Thao tác |
|---|---|
| **Chưa phân công** | Mở **Điều phối & Sự cố** hoặc bảng Workflow trong phạm vi được cấp. Xem ứng viên hợp lệ và phân công kèm lý do. Thao tác giữ SLA của tác vụ. |
| **Lỗi định tuyến hoặc quy trình con** | Xem sự cố, revision và phiên bản mẫu. Xử lý nguyên nhân rồi dùng chức năng khôi phục nếu trạng thái cho phép. Đối chiếu dòng thời gian và Audit Logs. |
| **Bàn giao BPM lỗi** | Vào **BPM → Lịch sử bàn giao**, xem mã lỗi. Nếu mẫu đích bị tắt, bật lại mẫu được ghim rồi chọn **Chạy lại**. Kiểm tra dữ liệu nguồn và kiểu trường nếu báo lỗi ánh xạ. Mỗi nguồn có một bản ghi bàn giao và tối đa một nhiệm vụ đích. |
| **Không đăng nhập được** | Kiểm tra tài khoản được cấp, trạng thái hoạt động và backend health. Nếu API báo `429`, chờ theo `Retry-After`. Nếu lỗi origin, dùng URL frontend trong `FLOWOPS_CORS_ORIGINS`. |

## Nâng cấp, sao lưu và nghiệm thu

- Kiểm tra [Backend health](http://localhost:8080/actuator/health) và các bản ghi thành công trong `flyway_schema_history`. V11 phân loại mẫu sẵn có là `REQUEST`. Nghiệm thu đã kiểm tra nâng cấp từ V10 với hồ sơ V1 và V2.
- Dùng `pg_dump -Fc` để tạo bản sao và `pg_restore --exit-on-error` để diễn tập trên **database khôi phục riêng**. Sau khôi phục, đối chiếu hồ sơ, revision, quyết định duyệt, bàn giao, audit, sự kiện và thông báo. Kiểm tra ứng dụng kết nối được với dữ liệu khôi phục trước khi xác nhận kết quả.
- Kết quả tải local và đối soát khôi phục nằm trong [báo cáo nghiệm thu](release_acceptance_report.md). Khi triển khai thật, chốt cấu hình hạ tầng, lịch sao lưu, RPO/RTO và ngưỡng tải theo `DEC03`–`DEC04`. Bộ đếm đăng nhập hiện theo tiến trình. Chính sách nhiều instance và các quyết định phân quyền, lưu giữ còn mở được theo dõi trong [nhật ký quyết định](decisions.md).
