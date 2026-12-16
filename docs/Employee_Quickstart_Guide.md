# FlowOps V21 — Hướng dẫn người dùng

Mở địa chỉ do quản trị viên cấp và đăng nhập. Trên môi trường phát triển, giao diện mặc định tại [localhost:5173](http://localhost:5173/login). Các mục trong menu phụ thuộc vai trò và quyền của bạn.

## Gửi đề xuất

1. Chọn **Request → Tạo hồ sơ mới**, chọn mẫu và điền tiêu đề. Một số mẫu có sẵn gồm mua sắm thiết bị, hoàn ứng chi phí và cấp quyền truy cập.
2. Chọn **Lưu nháp** nếu cần điền tiếp sau. Với trường chứng từ, lưu nháp trước khi tải PDF, PNG hoặc JPEG. Mỗi trường nhận tối đa 5 tệp, mỗi tệp tối đa 10 MB.
3. Chọn **Gửi phê duyệt** khi đã điền đủ. Mở **Request → Hồ sơ của tôi** để tra trạng thái, người xử lý, lịch sử và bản đã gửi.

| Trạng thái | Việc bạn có thể làm |
|---|---|
| Bản nháp | Sửa, lưu, gửi hoặc hủy. |
| Đang chờ duyệt | Xem bản đã gửi và theo dõi tiến độ. Nếu có nút **Hủy hồ sơ**, nhập lý do rồi xác nhận để hủy. |
| Cần bổ sung | Đọc lý do trả về, sửa bản đang soạn và gửi lại. |
| Đã duyệt | Xem lịch sử và liên kết tới nhiệm vụ nếu có bàn giao BPM. |
| Từ chối hoặc đã hủy | Xem lý do và lịch sử. |

## Bổ sung và theo dõi

- Đối chiếu các trường đã sửa trước khi gửi lại. Thay đổi ảnh hưởng phê duyệt hoặc định tuyến có thể yêu cầu duyệt lại từ đầu. Với thay đổi khác, hệ thống tiếp tục từ bước yêu cầu bổ sung khi dữ liệu đã lưu cho phép. Xem kết quả gửi lại trong chi tiết hồ sơ.
- Để thay chứng từ, chọn **Gỡ tệp**, tải tệp mới rồi lưu hoặc gửi. Mở phiên bản tương ứng trong lịch sử để tải lại chứng từ của lần nộp đó nếu bạn còn quyền xem.
- Dùng **Trao đổi** để bình luận hoặc thêm người theo dõi khi được cấp quyền. Hồ sơ được chia sẻ xuất hiện ở **Request → Hồ sơ theo dõi**. Bạn có thể mở **Thông báo** để xem cập nhật liên quan.
- Nếu hệ thống báo phiên bản đã thay đổi, tải lại chi tiết và xem lại dữ liệu trước khi xác nhận. Nếu mất mạng lúc đang nhập, giữ trang và dùng nút thử lại khi kết nối phục hồi.

## Xử lý tác vụ được giao

- Người duyệt mở **Request → Hộp thư duyệt**. Nhận việc trước nếu tác vụ thuộc nhóm đang mở. Đọc bản đã nộp rồi chọn phê duyệt, từ chối hoặc yêu cầu bổ sung theo các nút khả dụng. Nhập lý do khi từ chối hoặc yêu cầu bổ sung.
- Người thực thi mở **Workflow → Bảng giai đoạn**. Trong chi tiết nhiệm vụ, xử lý công việc con được giao, đánh dấu checklist và nhập kết quả theo mẫu. Người phụ trách chọn **Hoàn thành giai đoạn** sau khi đáp ứng đủ điều kiện.
- Khi đề xuất được bàn giao, mở **Bàn giao BPM** trong chi tiết để đi đến nhiệm vụ liên kết nếu có quyền. Đề xuất đã duyệt và nhiệm vụ thực hiện có trạng thái riêng.

[Thực hành với mẫu mua thiết bị](Workflow_V2_Pilot.md) · [Hướng dẫn cho quản trị viên](Admin_Runbook.md)
