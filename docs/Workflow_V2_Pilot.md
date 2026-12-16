# Pilot V21 — Mua và bàn giao thiết bị

Kịch bản dùng năm tài khoản kiểm thử riêng có quyền admin, nhân viên, quản lý, tài chính và IT. Dựng FlowOps V21 theo [README](../README.md). Cấu hình kho chứng từ riêng nếu chạy ca có đính kèm. [Runbook](Admin_Runbook.md)

## Tạo hai mẫu bằng BPM

1. Vào **BPM → Thiết kế quy trình** và tạo mẫu Workflow **Bàn giao thiết bị - Pilot**. Khai báo `equipment` dạng văn bản và `quantity` dạng số, đều bắt buộc.
2. Tạo giai đoạn **Tiếp nhận** và **Thực hiện**, giao IT xử lý, nối đến bước kết thúc. Đặt SLA, thêm checklist kiểm tra, việc con **Giao thiết bị** và một trường kết quả văn bản bắt buộc `result` ở giai đoạn thực hiện. Lưu và xuất bản mẫu Workflow.
3. Tạo mẫu Request **Mua thiết bị - Pilot** với `item` dạng văn bản và `quantity` dạng số, đều bắt buộc. Cấu hình khối duyệt tuần tự gồm quản lý và tài chính. Cho phép yêu cầu bổ sung ở lượt duyệt tương ứng.
4. Chọn phiên bản Workflow đã xuất bản làm đích bàn giao. Ánh xạ `item` sang `equipment`, `quantity` sang `quantity`. Lưu, xác thực và xuất bản Request.

## Chạy luồng chính

| Vai trò | Thao tác | Kết quả mong đợi |
|---|---|---|
| Nhân viên | Tạo đề xuất theo mẫu mua thiết bị và gửi. | Hồ sơ **Đang chờ duyệt**. Quản lý có tác vụ. |
| Quản lý rồi tài chính | Mở **Hộp thư duyệt** và duyệt lần lượt. | Hồ sơ **Đã duyệt** sau lượt tài chính. BPM tạo một yêu cầu bàn giao. |
| Admin | Mở **BPM → Lịch sử bàn giao**. | Một hồ sơ Workflow đích được tạo đúng phiên bản mẫu và dữ liệu đã ánh xạ. |
| IT | Mở **Workflow → Bảng giai đoạn**, làm việc con, đánh dấu checklist, nhập kết quả rồi hoàn tất. | Nhiệm vụ kết thúc và có lịch sử giai đoạn. |
| Nhân viên | Mở phần **Bàn giao BPM** trong đề xuất. | Xem liên kết và kết quả thực hiện theo quyền hiện tại. Trạng thái đề xuất vẫn là **Đã duyệt**. |

## Kiểm tra các nhánh V21

- **Chứng từ và bổ sung.** Thêm trường tệp `receipt` không ảnh hưởng phê duyệt. Lưu nháp, tải một PDF rồi gửi. Quản lý duyệt, tài chính yêu cầu bổ sung. Thay tệp và gửi lại. Kiểm tra bước tài chính được mở lại, quyết định quản lý được kế thừa và mỗi revision tải đúng tệp. Dùng tài khoản ngoài quyền tải thử và kiểm tra API trả `404`. Chạy một ca riêng với trường ảnh hưởng phê duyệt để kiểm tra việc duyệt lại.
- **Trả về giai đoạn trước.** Hoàn thành tiếp nhận rồi mở thực hiện. Dùng quyền quản trị phù hợp để trả về kèm lý do. Hoàn tất lại các giai đoạn và kiểm tra lịch sử. So sánh khi giữ hạn cũ và khi tính lại từ lúc mở.
- **Quy trình con và nhánh song song.** Tạo hai nhánh duyệt hội tụ. Sau điểm gộp, thêm bước chờ và quy trình con. Xuất bản mẫu con trước và bảo đảm trường dữ liệu tương thích. Kiểm tra hồ sơ cha chỉ tiếp tục khi hồ sơ con được duyệt.
- **Lỗi bàn giao.** Chạy trên mẫu thử có đích bị tắt. Mở lịch sử BPM để kiểm tra mã lỗi. Bật lại đích và chạy lại. Đối chiếu rằng nguồn chỉ có một hồ sơ đích.
- **Bàn giao ngược.** Dùng một mẫu Workflow khác, ghim mẫu Request đích và cấu hình ánh xạ. Hoàn thành Workflow và kiểm tra Request được tạo đúng một lần.
- **Hồ sơ theo dõi.** Thêm người theo dõi trong **Trao đổi**, gửi bình luận rồi kiểm tra hồ sơ xuất hiện ở **Hồ sơ theo dõi** của người đó.

[Kịch bản Playwright bàn giao](../client/e2e/real-api/bpm-handoff.spec.ts) · [Kịch bản Playwright V2](../client/e2e/real-api/workflow-v2.spec.ts) · [Ma trận nghiệm thu V21](Approved_Plan_Acceptance.md)
