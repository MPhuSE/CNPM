# Runbook Quản Trị Viên (Admin) & Bàn Giao Cấu Hình — FlowOps

- **Phạm vi**: Tổ chức, 3 roles, Workflow, Publish/Version pin, Incidents/Điều phối (`NEEDS_ASSIGNMENT`), Audit Logs, Dữ liệu demo & Giới hạn hệ thống.
- **Truy vết**: `SCRUM-136` (Parent `SCRUM-31`), `FR02–07`, `FR15`, `AT03`, `AT10–11`.
- **Phiên bản khớp build**: FlowOps `v2.0 MVP` (Spring Boot `3.3.5`, PostgreSQL `16`, Flyway `V1–V9`).

---

## 1. Khởi chạy & Cấu hình Môi trường
1. Copy `infra/.env.example` thành `infra/.env` và cấu hình:
   - `SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:5432/flowops`
   - `SPRING_DATASOURCE_USERNAME=flowops`
   - `SPRING_DATASOURCE_PASSWORD=flowopspassword`
   - `FLOWOPS_JWT_SECRET` (tối thiểu 32 bytes)
2. Bật PostgreSQL:
   ```powershell
   docker compose -f infra/compose.yaml up -d postgres
   ```
3. Chạy Backend (`server/`):
   ```powershell
   .\mvnw.cmd spring-boot:run
   ```
4. Chạy Frontend (`client/`):
   ```powershell
   npm run dev
   ```

---

## 2. Quản lý Tổ chức & 3 Roles (`ADMIN`, `EMPLOYEE`, `APPROVER`)
- **3 roles hệ thống cố định**: `ROLE_ADMIN`, `ROLE_EMPLOYEE`, `ROLE_APPROVER`.
- **LastAdmin Guard**: Hệ thống chặn việc vô hiệu hóa hoặc gỡ `ROLE_ADMIN` của Admin hoạt động cuối cùng.
- **Quy tắc cập nhật (`PATCH`)**:
  - `username` và `code` của nhóm duyệt là bất biến.
  - Bắt buộc gửi `lockVersion` của user khi cập nhật thông tin hoặc thành viên nhóm.
  - Mật khẩu mới phải đạt tối thiểu 15 Unicode code points (tối đa 72 UTF-8 bytes, mã hóa BCrypt).
- **Giới hạn quyền Admin**: Admin có thể đọc mọi hồ sơ đã gửi (kể cả đã trả về/hoàn tất) và xem Audit Logs, nhưng **không được tự duyệt hoặc duyệt thay** tác vụ không thuộc quyền của mình.

---

## 3. Cấu hình Workflow, Publish & Version Pin
- **Trạng thái**:
  - `DRAFT`: Có thể chỉnh sửa schema biểu mẫu và các bước duyệt.
  - `PUBLISHED`: **Bất biến (Read-only)**. Mọi hồ sơ đã gửi được ghim (pin) vào đúng `workflowVersion` tại thời điểm gửi; việc publish bản `v2` mới không làm ảnh hưởng các hồ sơ `v1` đang chạy.
- **Kiểm tra hợp lệ khi Publish**:
  - Hệ thống từ chối publish nếu phát hiện vòng lặp (`cycle`), bước không thể tới (`unreachable`), thiếu nhánh mặc định (`default`), hoặc sai kiểu đích (`typed targets`).
- **Chỉnh sửa quy trình đã Publish**: Dùng chức năng **Clone** để tạo bản nháp mới rồi mới chỉnh sửa và publish.

---

## 4. Xử lý Incident & Điều phối (`NEEDS_ASSIGNMENT`)
- Khi một user bị vô hiệu hóa, bị gỡ `ROLE_APPROVER`, hoặc bị rút khỏi nhóm duyệt, các tác vụ đang chờ của họ sẽ tự động chuyển sang trạng thái **`NEEDS_ASSIGNMENT`** (bảo toàn lịch sử, revision và deadline).
- **Thao tác của Admin**:
  1. Vào màn hình **Điều phối / Hàng đợi `NEEDS_ASSIGNMENT`**.
  2. Chọn người duyệt thay thế đủ điều kiện (`ROLE_APPROVER` đang active, thuộc nhóm duyệt hợp lệ và **không phải người tạo hồ sơ** để tránh tự duyệt).
  3. Thực hiện **Reassign**. Admin không được bấm Approve/Reject thay.

---

## 5. Audit Logs
- Mọi thao tác quản trị (tạo/sửa user, department, approval group, publish workflow, reassign, và các lệnh bị từ chối `403`) đều được ghi vào `audit_logs`.
- Bản ghi Audit Log là **bất biến (append-only)**, không có API chỉnh sửa hoặc xóa; dữ liệu nhạy cảm (mật khẩu, token) được lọc bỏ trước khi lưu.

---

## 6. Dữ liệu Demo & Phần Giới hạn
- **Dữ liệu seed (`V7__dev_seed.sql`)**: Tạo sẵn cơ cấu phòng ban, nhóm duyệt và tài khoản mẫu. *(Lưu ý: Theo `docs/decisions.md`, hash BCrypt trong `V7__dev_seed.sql` cần được Owner/Leader đồng bộ lại nếu dùng cho môi trường demo/E2E thật qua biến `FLOWOPS_E2E_*`).*
- **Giới hạn hiện tại**:
  - Bộ đếm rate-limit đăng nhập lưu trong bộ nhớ tiến trình (process-local), cần thay bằng store dùng chung nếu deploy nhiều instance.

---

## 7. Danh sách Quyết định DEC / TBD đang `OPEN`
Các mục sau **chưa chốt**, giữ nguyên trạng thái `OPEN` (không dùng giả định để đóng acceptance):
- **`DEC02` (OPEN)**: Chính sách người thay thế khi thiếu người duyệt / điều phối (giữ hạn chế Admin không approve thay).
- **`TBD07` (OPEN)**: Phạm vi hiển thị lịch sử sau khi mất quyền / thu hồi nhóm.
- **`TBD09` (OPEN)**: Chính sách mật khẩu & rate-limit chính thức cho môi trường production.
