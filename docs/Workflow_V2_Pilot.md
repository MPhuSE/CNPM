# Vận hành thử FlowOps V2

Chạy backend trên PostgreSQL staging để Flyway áp dụng migration V10. Mở **Quy trình V2**, chọn quy trình, tạo bản nháp, lưu và xuất bản. Việc xuất bản áp dụng phiên bản mới cho hồ sơ tạo sau đó. Hồ sơ đã gửi tiếp tục theo phiên bản đã ghim.

## Kịch bản demo

1. **Request.** Tạo khối duyệt tuần tự qua quản lý, sau đó đến khối duyệt đồng thời qua hai người có quyền Approver. Nhân viên gửi hồ sơ, thêm người theo dõi trong mục **Trao đổi** và gửi bình luận. Người được thêm thấy hồ sơ ở **Hồ sơ theo dõi**.
2. **Workflow.** Nối bước duyệt tới bước **Thực hiện**, đặt SLA, checklist, công việc con và biểu mẫu đầu ra. Người thực thi hoàn tất từng công việc con, chọn checklist và nhập kết quả để chuyển tiếp. Xem số việc đang xử lý và quá hạn ở bảng giai đoạn.
3. **BPM.** Tạo hai nhánh duyệt tách từ một điểm, rồi nối cả hai về một điểm gộp. Sau điểm gộp, đặt bước chờ và bước gọi quy trình con. Chọn mã phiên bản con đã từng phát hành và dùng biểu mẫu có trường tương thích với hồ sơ cha. Kiểm tra hồ sơ cha chỉ tiếp tục sau khi hồ sơ con được chấp thuận.

Các đường chuyển tiếp dùng mã bước. Đặt điều kiện mặc định cuối cùng trong nút điều kiện. Các trường biểu mẫu và điều kiện nâng cao dùng JSON theo schema của FlowOps. Công việc con thuộc người thực thi tác vụ giai đoạn. Đầu vào được lấy từ biểu mẫu hồ sơ và có thể hoàn thiện khi đóng công việc.

## Phân quyền và khôi phục

- Admin cấp quyền quản trị cả quy trình bằng cách để trống mã bước, hoặc cấp quyền trong một giai đoạn cụ thể. Quyết định vẫn cần người xử lý hợp lệ và áp dụng quy tắc cấm tự duyệt.
- Worker đọc bước chờ và trạng thái hồ sơ con từ PostgreSQL. Khi gặp lỗi, kiểm tra **Điều phối & Sự cố**. Với trường hợp hồ sơ con bị từ chối hoặc hủy, thao tác khôi phục có thể tạo lại hồ sơ con.
- Đối chiếu lịch sử lần chạy và audit khi kiểm tra sự cố. Trên staging, thử khởi động lại dịch vụ giữa một bước chờ và kiểm tra tại điểm gộp chỉ có một công việc được tạo.

[Kịch bản Playwright V2](../client/e2e/real-api/workflow-v2.spec.ts) tạo dữ liệu demo riêng trên database kiểm thử cho mỗi lượt chạy.
