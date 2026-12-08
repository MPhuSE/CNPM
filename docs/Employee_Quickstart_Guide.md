# Hướng dẫn nhanh cho Nhân viên (Employee Quickstart Guide) — FlowOps

**Phạm vi tài liệu:** Giao diện **ROLE_EMPLOYEE** (`Hồ sơ của tôi` & `Trung tâm thông báo`) trên bản build hiện tại của nhánh `Trâm`.  
**Truy vết:** `FR01`, `FR08–12`, `FR18–20`, `UI NFR` · **Baseline:** SRS 2.0.  
**Trạng thái nhân sự:** `[TV2-PENDING-MAP]` — Tài khoản thực tế cho vị trí `TV2` đang chờ Owner/Leader ánh xạ; tài liệu không gán tên hoặc tài khoản cá nhân cụ thể.  
**Liên kết work item:** `[TBD-MAPPING: SCRUM-25]` — Nếu có phụ thuộc `Blocks` với `SCRUM-25`, cần đối chiếu bảng Scrum trước khi chốt tích hợp cuối.

---

## 1. Phạm vi & Minh bạch trạng thái tích hợp

> [!IMPORTANT]
> Tài liệu chỉ mô tả đúng các chức năng **đã có trên UI build hiện tại**. Các phần phụ thuộc backend hoặc chính sách mở được đánh dấu rõ để tránh hiểu nhầm là đã hoàn tất nghiệm thu end-to-end:
> - **Đã có trên UI build hiện tại:** Tạo nháp (`/my-requests/new`), danh sách & lọc trạng thái (`/my-requests`), sửa nháp & gửi lần đầu (`/my-requests/:id`), giao diện bổ sung `Working copy` + bảng `Diff` + cảnh báo `material` + khôi phục xung đột `409`/mất mạng, trình xem `Revision` lịch sử chế độ `readonly`, modal xác nhận hủy kèm `reason`, component `Timeline theo Revision`, `Trung tâm thông báo` (`/notifications`) + badge chưa đọc + guard kiểm tra quyền cho `deep link`, điều hướng bàn phím & responsive `360px`/`1366px`.
> - **Phụ thuộc tích hợp Backend (`pending-request-owner` / TV1):** Một số endpoint trong [openapi.yaml](file:///c:/Users/dell/CNPM/CNPM/docs/openapi.yaml) và [RequestController.java](file:///c:/Users/dell/CNPM/CNPM/server/src/main/java/com/flowops/requests/api/RequestController.java) như `GET/PATCH /requests/{id}/edit`, `GET /requests/{id}/revisions`, `GET /requests/{id}/revisions/{revisionId}`, `GET /requests/{id}/timeline`, kiểm tra ownership trong `NotificationService.markAsRead` và lọc `?unread=true` trong `GET /notifications` cần hoàn thiện ở Backend để chạy nghiệm thu với API thật.
> - **Chính sách đang mở (`[TBD-OPEN]`):**
>   - `DEC01`: Danh sách trường `affectsApproval = false` cho phép `continue` và xử lý gửi lại khi diff rỗng.
>   - `TBD07`: Quyền đọc sau khi đã ra quyết định duyệt (mặc định chỉ áp dụng quyền hiện tại từ server).

---

## 2. Ba quy trình mẫu dành cho Nhân viên

1. **Mua sắm thiết bị (`PROCUREMENT`):** Nhập `Thiết bị yêu cầu`, `Số lượng`, `Tổng tiền (VNĐ)` (nhập số nguyên dương, hệ thống tự quy đổi hiển thị `₫`), `Link chứng từ tham khảo` (`https://...`). Rẽ nhánh mẫu: từ `10.000.000 VNĐ` trở lên chuyển thêm bước `Ban Tài chính duyệt`.
2. **Hoàn ứng chi phí (`EXPENSE_REIMBURSEMENT`):** Nhập `Ngày chi`, `Mục đích chi`, `Số tiền hoàn ứng (VNĐ)`, `Hóa đơn / Chứng từ điện tử` (`https://...`, lưu ý chặn ngày chi tương lai theo quy tắc backend).
3. **Cấp quyền truy cập hệ thống (`ACCESS_REQUEST`):** Nhập `Hệ thống cần truy cập`, `Mức quyền đề nghị`, `Lý do công việc`.

---

## 3. Hướng dẫn thao tác theo từng Trạng thái (`State`)

| Trạng thái (`status`) | Ý nghĩa | Quyền & Thao tác trên UI |
|---|---|---|
| **`DRAFT`** (Bản nháp) | Hồ sơ mới tạo, `requestCode` hiển thị `CHƯA_CẤP`. | Có thể sửa `Tiêu đề hồ sơ` và dữ liệu biểu mẫu; bấm **Lưu nháp** (cho phép lưu thiếu trường hợp lệ cú pháp), **Gửi phê duyệt** hoặc **Hủy hồ sơ** (tùy `allowedActions`). |
| **`PENDING`** (Đang chờ duyệt) | Đã gửi và có `Revision #N` bất biến; đang chờ người duyệt xử lý. | Biểu mẫu ở chế độ **chỉ đọc (`readonly`)**. Có thể xem **Lịch sử Revision**, **Timeline theo Revision**, hoặc bấm **Hủy hồ sơ** (nếu còn `allowedActions` chứa `CANCEL`). |
| **`RETURNED`** (Cần bổ sung) | Người duyệt đã yêu cầu bổ sung (`REQUEST_CHANGES`). | Mở khu vực **Biểu mẫu bổ sung (Working copy)**, xem lý do trả về, đối chiếu `Diff`, nhập `Lý do bổ sung` và bấm **Lưu bản sửa tạm**, **Gửi lại hồ sơ**, hoặc **Hủy hồ sơ**. |
| **`APPROVED`** (Đã duyệt) | Hồ sơ đã hoàn tất phê duyệt. | **Chỉ đọc hoàn toàn.** Nút **Hủy hồ sơ** bị ẩn; có thể xem các `Revision` lịch sử và `Timeline`. |
| **`REJECTED`** (Từ chối) | Người duyệt đã từ chối hồ sơ. | **Chỉ đọc hoàn toàn.** Nút **Hủy hồ sơ** bị ẩn; xem lý do từ chối trong `Timeline`. |
| **`CANCELLED`** (Đã hủy) | Chủ hồ sơ đã hủy (đóng task chờ và sự cố liên quan). | **Chỉ đọc hoàn toàn.** Hiển thị thẻ **Lý do hủy** trong khung thông tin quy trình; nút **Hủy hồ sơ** bị ẩn. |

---

## 4. Luồng Bổ sung hồ sơ (`RETURNED` → `RESUBMIT`)

1. Khi nhận thông báo hoặc thấy trạng thái **`Cần bổ sung (RETURNED)`**, mở chi tiết hồ sơ `/my-requests/:id`.
2. Đọc **Lý do người duyệt yêu cầu bổ sung** ở đầu trang.
3. Chỉnh sửa dữ liệu trong khung **Biểu mẫu bổ sung (Working copy)** — thao tác này không làm thay đổi `Revision` cũ.
4. Theo dõi khung **Đối chiếu thay đổi (`Diff`)**:
   - **Trường `Material` (trọng yếu, `affectsApproval = true` hoặc chưa phân loại):** Khi bạn thay đổi các trường này (VD: `Tổng tiền`, `Số lượng`, `Mức quyền`), UI hiện ngay **Cảnh báo duyệt lại (`Material change detected`)** báo hiệu quy trình dự kiến sẽ **`RESTART`** (duyệt lại từ bước đầu tiên và không kế thừa phê duyệt cũ).
   - **Trường `Non-material` (`affectsApproval = false`):** UI hiển thị giải thích dự kiến **`CONTINUE`** tại bước vừa trả và gắn nhãn `[TBD-OPEN] DEC01`.
   - **Lưu ý:** Quyết định chính thức `restart` hay `continue` luôn do **server tính toán theo policy** khi gửi lại.
5. Nhập **Lý do bổ sung / giải trình thay đổi** (khuyến nghị ghi rõ để lưu vào `request_events.reason` trên Timeline).
6. Bấm **Lưu bản sửa tạm** để lưu tiến độ trên `working copy`, hoặc bấm **Gửi lại hồ sơ (Tạo Revision mới)** để phát hành `Revision #(N+1)` và chuyển trạng thái về `PENDING`.
7. **Xem lại lịch sử:** Trong khung **Lịch sử Revision (Bất biến · Chỉ đọc)**, bấm từng `Revision #1`, `#2`, ... để xem snapshot cũ ở chế độ `readonly` và các phê duyệt có hiệu lực (`Duyệt trực tiếp` hoặc `Kế thừa`).

---

## 5. Luồng Hủy hồ sơ (`CANCEL`)

1. Chỉ khả dụng khi hồ sơ đang ở `DRAFT`, `PENDING` hoặc `RETURNED` và server trả `CANCEL` trong `allowedActions`. Các trạng thái kết thúc (`APPROVED`, `REJECTED`, `CANCELLED`) **không hiển thị nút hủy**.
2. Bấm nút **Hủy hồ sơ** để mở hộp thoại xác nhận.
3. Nhập **Lý do hủy hồ sơ** (bắt buộc, không để trống).
4. Bấm **Xác nhận hủy** (hệ thống đính kèm `requestVersion` và `Idempotency-Key`). Sau khi hủy thành công, danh sách `/my-requests`, chi tiết hồ sơ, timeline và thông báo được làm mới tự động.

---

## 6. Trung tâm thông báo & An toàn liên kết (`Notifications` & `Deep Link`)

1. Mở trang **Thông báo** từ biểu tượng chuông trên thanh trên cùng hoặc mục **Thông báo** trên thanh bên (có badge số chưa đọc theo đúng `principal` đang đăng nhập).
2. Lọc giữa tab **Tất cả** và **Chưa đọc**, bấm **Đã đọc** để đánh dấu từng thông báo.
3. Khi bấm nút mở liên kết (VD: `Mở hồ sơ #...`, `Mở nhiệm vụ #...`, `Mở hàng đợi điều phối`), hệ thống **kiểm tra trực tiếp quyền hiện tại trên server** (`GET /api/v1/me` và tài nguyên đích) trước khi chuyển trang:
   - Nếu quyền đã bị thu hồi hoặc liên kết đã cũ (`stale deep link` trả `403`/`404`), UI **chặn điều hướng**, đánh dấu liên kết `Hết quyền truy cập` và hiển thị cảnh báo rõ ràng (**lịch sử thông báo không tự cấp quyền**).
4. Khi bấm **Đăng xuất** hoặc đổi tài khoản, toàn bộ bộ nhớ đệm truy vấn (`TanStack Query cache`) và `sessionStorage` được xóa ngay lập tức để không rò rỉ dữ liệu giữa các tài khoản.

---

## 7. Phục hồi lỗi, Bàn phím & Giao diện Mobile (`360px` / `1366px`)

- **Xung đột phiên bản (`HTTP 409`):** Nếu có người/tab khác vừa cập nhật hồ sơ hoặc trạng thái thay đổi, hộp cảnh báo `409` xuất hiện nhưng **toàn bộ dữ liệu biểu mẫu và lý do (`amendmentReason` / `cancelReason`) bạn đã nhập vẫn được giữ nguyên**. Bạn cần đọc phiên bản mới nhất trên server, tick ô xác nhận và bấm **Xác nhận gửi lại trên phiên bản mới** (hoặc chọn **Dùng dữ liệu mới từ server** để bỏ thay đổi đang giữ).
- **Mất kết nối mạng (`Offline / NETWORK_ERROR`):** Thanh cảnh báo mất mạng xuất hiện ở đầu ứng dụng; dữ liệu đang nhập không bị xóa và có nút **Thử gửi lại / Thử tải lại** khi có mạng trở lại.
- **Điều hướng bằng bàn phím (`Keyboard`):**
  - Nhấn `Tab` ở đầu trang để dùng liên kết ẩn **Chuyển tới nội dung chính**.
  - Mọi ô nhập (`Input`, `Select`, `textarea`), nút bấm và thẻ chọn `Revision` đều có `label` rõ ràng và vòng focus (`focus-visible`).
  - Hộp thoại `Modal` và `Menu điều hướng` trên mobile giữ vòng `Tab` bên trong (`focus trap`), nhấn `Escape` để đóng và tự trả focus về nút mở trước đó.
- **Giao diện Responsive:**
  - Ở `360px` (Mobile): Thanh bên thu gọn thành **Menu điều hướng trượt (`drawer`)** mở từ nút hamburger góc trên trái; danh sách hồ sơ và bảng `Diff` tự chuyển sang dạng **thẻ dọc (`card`)** để không bị tràn ngang.
  - Ở `1366px` (Desktop): Hiển thị đầy đủ thanh bên cố định, bảng dữ liệu và bố cục 2 cột chi tiết + thông tin quy trình.
