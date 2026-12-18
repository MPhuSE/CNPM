# FlowOps — Hướng dẫn nhanh cho nhân viên

Dùng cho bản Request, Workflow và BPM trên `dev`. Mở [FlowOps](http://localhost:5173/login) và đăng nhập bằng tài khoản được cấp.

## Tạo và gửi đề xuất

1. Chọn **Request → Tạo hồ sơ mới**, chọn mẫu rồi nhập tiêu đề và biểu mẫu. Các mẫu gốc gồm **Mua sắm thiết bị**, **Hoàn ứng chi phí** và **Cấp quyền truy cập hệ thống**.
2. Bấm **Lưu nháp** để lưu tiến độ. Bấm **Gửi phê duyệt** khi đã điền đủ các trường bắt buộc.
3. Mở **Hồ sơ của tôi** để lọc theo trạng thái, quy trình và thời gian. Bấm hồ sơ để xem dữ liệu đã gửi, lịch sử phiên bản và dòng thời gian.

| Trạng thái | Việc có thể làm |
|---|---|
| Bản nháp | Sửa, lưu nháp, gửi duyệt hoặc hủy. |
| Đang chờ duyệt | Xem nội dung đã gửi và tiến độ. Hủy khi nút **Hủy hồ sơ** còn khả dụng. |
| Cần bổ sung | Đọc lý do trả về, sửa bản đang soạn, lưu tạm hoặc gửi lại. |
| Đã duyệt | Xem lịch sử và trạng thái bàn giao nếu mẫu có cấu hình BPM. |
| Từ chối hoặc đã hủy | Xem lý do và lịch sử. |

## Bổ sung, theo dõi và hủy

- **Gửi lại hồ sơ.** Đọc lý do cần bổ sung, sửa trong biểu mẫu bổ sung và đối chiếu thay đổi. Khi gửi lại, FlowOps tạo revision mới và bắt đầu duyệt lại từ bước đầu. Các revision cũ vẫn tra cứu được trong lịch sử.
- **Theo dõi và bình luận.** Mở mục **Trao đổi** trong chi tiết hồ sơ để bình luận hoặc thêm người theo dõi khi trang cho phép. Người được thêm có thể mở **Request → Hồ sơ theo dõi**. Các liên kết trong thông báo luôn áp dụng quyền hiện tại.
- **Hủy hồ sơ.** Chọn **Hủy hồ sơ**, nhập lý do và xác nhận. Thao tác khả dụng với bản nháp, hồ sơ đang chờ duyệt hoặc đang cần bổ sung nếu hệ thống cấp quyền.

## Xem nhiệm vụ bàn giao

Với mẫu **Mua thiết bị - Pilot**, quản lý và tài chính duyệt lần lượt. Sau lần duyệt cuối, BPM tạo nhiệm vụ Workflow cho IT. Mở đề xuất, xem mục **Bàn giao BPM** và bấm **Xem nhiệm vụ Workflow**. Khi IT hoàn tất, chi tiết nhiệm vụ hiển thị kết quả đã nhập. Trạng thái đề xuất vẫn là **Đã duyệt**, kể cả khi nhiệm vụ còn đang thực hiện.

Mẫu pilot được cấu hình theo từng môi trường. Nếu chưa thấy mẫu, xem [hướng dẫn pilot](Workflow_V2_Pilot.md).

## Khi gặp lỗi

- Nếu vừa có người khác thay đổi hồ sơ, tải lại phiên bản mới và xem lại nội dung trước khi xác nhận gửi tiếp.
- Nếu mất mạng, giữ trang đang nhập và dùng thao tác thử lại khi kết nối phục hồi.
- Dùng menu thu gọn trên điện thoại. Có thể nhấn `Tab` để di chuyển giữa các trường và `Escape` để đóng hộp thoại hoặc menu.
