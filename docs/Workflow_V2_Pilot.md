# Pilot FlowOps — Mua và bàn giao thiết bị

Chạy bản FlowOps đã áp dụng Flyway V11. Dùng các tài khoản có vai trò nhân viên, người duyệt và quản trị đã được cấp trên môi trường demo. Xem [cách khởi chạy](../README.md) và [thiết kế hiện hành](FlowOps_System_Design.md).

## Cấu hình mẫu trên môi trường mới

1. Trong **BPM → Thiết kế quy trình**, tạo mẫu **Workflow** “Bàn giao thiết bị - Pilot”. Thêm `equipment` kiểu văn bản và `quantity` kiểu số, cả hai bắt buộc. Giao bước thực hiện cho người dùng IT có quyền Approver. Đặt SLA 24 giờ, checklist kiểm tra, việc con “Giao thiết bị” và trường kết quả văn bản bắt buộc `result`. Nối đến bước kết thúc rồi lưu và xuất bản.
2. Tạo mẫu **Request** “Mua thiết bị - Pilot”. Thêm `item` kiểu văn bản và `quantity` kiểu số, cả hai bắt buộc. Cấu hình khối duyệt tuần tự qua quản lý rồi tài chính.
3. Tại **Bàn giao sau khi đề xuất được duyệt**, chọn phiên bản Workflow vừa phát hành. Ánh xạ `equipment` từ `item` và `quantity` từ `quantity`. Lưu bản nháp rồi xuất bản.

## Chạy demo

1. Nhân viên chọn **Mua thiết bị - Pilot**, nhập thiết bị và số lượng rồi gửi duyệt.
2. Quản lý mở **Hộp thư duyệt** và chấp thuận. Tài chính chấp thuận ở lượt kế tiếp.
3. Admin mở **BPM → Lịch sử bàn giao** để xem hai hồ sơ liên kết. Nhân viên cũng có thể mở nhiệm vụ từ mục **Bàn giao BPM** trong đề xuất.
4. IT mở nhiệm vụ từ **Workflow → Bảng giai đoạn**, hoàn thành công việc con, đánh dấu checklist, nhập kết quả và chọn **Hoàn thành giai đoạn**. Nhân viên mở nhiệm vụ được liên kết để xem kết quả.

Nếu mẫu nhận bị tắt hoặc dữ liệu bàn giao không đạt kiểm tra, lịch sử BPM hiển thị lỗi. Sau khi xử lý nguyên nhân, quản trị viên chọn **Chạy lại**. Một đề xuất chỉ tạo tối đa một nhiệm vụ bàn giao. Có thể bắt đầu công việc trực tiếp từ **Workflow → Tạo nhiệm vụ**.

## Kịch bản kiểm tra bổ sung

1. **Request.** Tạo khối duyệt tuần tự qua quản lý, sau đó đến khối duyệt đồng thời qua hai người có quyền Approver. Nhân viên gửi hồ sơ, thêm người theo dõi trong mục **Trao đổi** và gửi bình luận. Người được thêm thấy hồ sơ ở **Hồ sơ theo dõi**.
2. **Workflow.** Nối bước duyệt tới bước **Thực hiện**, đặt SLA, checklist, công việc con và biểu mẫu đầu ra. Người thực thi hoàn tất từng công việc con, chọn checklist và nhập kết quả để chuyển tiếp. Xem số việc đang xử lý và quá hạn ở bảng giai đoạn.
3. **BPM.** Tạo hai nhánh duyệt tách từ một điểm, rồi nối cả hai về một điểm gộp. Sau điểm gộp, đặt bước chờ và bước gọi quy trình con. Chọn mã phiên bản con đã từng phát hành và dùng biểu mẫu có trường tương thích với hồ sơ cha. Kiểm tra hồ sơ cha chỉ tiếp tục sau khi hồ sơ con được chấp thuận.

Các đường chuyển tiếp dùng mã bước. Đặt điều kiện mặc định cuối cùng trong nút điều kiện. BPM có bộ chọn trường và toán tử cho các điều kiện đơn; điều kiện tổ hợp cũ vẫn chỉnh được ở ô JSON nâng cao. Công việc con thuộc người thực thi tác vụ giai đoạn. Đầu vào được lấy từ biểu mẫu hồ sơ và có thể hoàn thiện khi đóng công việc.

## Phân quyền và khôi phục

- Admin cấp quyền quản trị cả quy trình bằng cách để trống mã bước, hoặc cấp quyền trong một giai đoạn cụ thể. Quyết định vẫn cần người xử lý hợp lệ và áp dụng quy tắc cấm tự duyệt.
- Worker đọc bước chờ và trạng thái hồ sơ con từ PostgreSQL. Khi gặp lỗi, kiểm tra **Điều phối & Sự cố**. Với trường hợp hồ sơ con bị từ chối hoặc hủy, thao tác khôi phục có thể tạo lại hồ sơ con.
- Đối chiếu lịch sử lần chạy và audit khi kiểm tra sự cố. Trên staging, thử khởi động lại dịch vụ giữa một bước chờ và kiểm tra tại điểm gộp chỉ có một công việc được tạo.

[Kịch bản Playwright V2](../client/e2e/real-api/workflow-v2.spec.ts) tạo dữ liệu demo riêng trên database kiểm thử cho mỗi lượt chạy.
[Kịch bản Playwright bàn giao BPM](../client/e2e/real-api/bpm-handoff.spec.ts) đi qua Request, BPM và bảng Workflow với API thật.
