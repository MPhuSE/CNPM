# FlowOps - Ma trận Truy vết FR–AT và Dữ liệu Kiểm thử (Test Traceability Matrix & Test Data)

## 1. Tổng quan phạm vi và mục tiêu kiểm thử

Ma trận này bao phủ toàn bộ:
* **21 Yêu cầu chức năng (FR01 - FR21)** và **14 Tiêu chuẩn nghiệm thu (AT01 - AT14)**.
* **3 Vai trò người dùng:** `ROLE_EMPLOYEE` (Nhân viên), `ROLE_APPROVER` (Người duyệt), `ROLE_ADMIN` (Quản trị viên).
* **3 Quy trình mẫu:**
  1. `PROCUREMENT` - Mua sắm thiết bị
  2. `EXPENSE_REIMBURSEMENT` - Hoàn ứng chi phí
  3. `ACCESS_REQUEST` - Cấp quyền truy cập hệ thống

---

> [NOTE]
> * **Căn cứ truy vết Yêu cầu chức năng (FR01 – FR21):** Kế thừa đặc tả chức năng và các luồng nghiệp vụ chính (`WF01` – `WF10`) trong tài liệu thiết kế `docs/FlowOps_Team_Development_Design.md`.
> * **Căn cứ truy vết Tiêu chuẩn chấp nhận (AT01 – AT14):** Ánh xạ trực tiếp danh mục 14 tiêu chuẩn nghiệm thu kỹ thuật từ tài liệu thiết kế sang các kịch bản kiểm thử tự động (`client/e2e/smoke/`, `client/e2e/real-api/`, `scripts/load-test.js`, `scripts/smoke.sh`).

---

## 2. Đặc tả Bộ dữ liệu kiểm thử chuẩn (Test Data Specification)

### 2.1. Danh sách tài khoản kiểm thử (Actors — đồng bộ với `V7__dev_seed.sql`)
| Username | Vai trò | Phòng ban | Mục đích kiểm thử |
|---|---|---|---|
| `admin` | `ROLE_ADMIN`, `ROLE_EMPLOYEE` | Ban Giám đốc (`BOD`) | Điều phối, xem audit, xem dashboard FR21, cấu hình workflow, giải quyết sự cố |
| `approver` | `ROLE_APPROVER` | Phòng CNTT (`IT`) | Tài khoản người duyệt tổng quát dùng cho smoke/seed |
| `employee` | `ROLE_EMPLOYEE` | Phòng Kinh doanh (`SALES`) | Tạo nháp, nộp hồ sơ, sửa bổ sung, hủy đơn (quản lý trực tiếp là `manager_alice`) |
| `manager_alice` | `ROLE_EMPLOYEE`, `ROLE_APPROVER` | Phòng Kinh doanh (`SALES`) | Duyệt bước 1 (Quản lý trực tiếp của `employee`), test Anti-Self-Approval |
| `finance_bob` | `ROLE_APPROVER` | Phòng Tài chính - Kế toán (`FIN`) | Thành viên nhóm `FINANCE` & `ACCOUNTING`; claim & duyệt bước 2 (Tài chính >= 10M / Hoàn ứng) |
| `it_charlie` | `ROLE_APPROVER` | Phòng CNTT (`IT`) | Thành viên nhóm `IT_SUPPORT`; claim & duyệt cấp quyền truy cập |

> **Lưu ý về mật khẩu & môi trường chạy:** Môi trường dev seed sử dụng mật khẩu mẫu (`admin123` / `approver123` / `employee123`), còn khi chạy bộ `client/e2e/real-api/` hoặc `scripts/load-test.js` trên QA stack, thông tin đăng nhập được truyền qua biến môi trường (`FLOWOPS_E2E_*_USER`, `FLOWOPS_E2E_*_PASS`, `FLOWOPS_LOAD_USER`, `FLOWOPS_LOAD_PASS`). Mật khẩu tạo mới tuân thủ chính sách `NewPasswordPolicy` (15 ký tự Unicode, tối đa 72 byte UTF-8).

---

### 2.2. Bộ dữ liệu kiểm thử giá trị biên tiền tệ (Boundary Values)
Áp dụng cho quy trình **Mua sắm thiết bị (PROCUREMENT)**: Quy tắc rẽ nhánh: `Nếu amount >= 10.000.000 VND -> Bước 2 (Ban Tài chính), ngược lại -> END_APPROVED`.

| Mã ca kiểm thử | Giá trị đầu vào (`amount`) | Nhánh rẽ kỳ vọng | Người duyệt kế tiếp | Trạng thái sau bước 1 |
|---|---|---|---|---|
| **BV-01 (Cận dưới)** | `9.999.999` (VND) | Không thỏa mãn GTE 10M | Không có bước 2 | Kết thúc luồng $\rightarrow$ `APPROVED` |
| **BV-02 (Tại biên)** | `10.000.000` (VND) | Thỏa mãn GTE 10M | Ban Tài chính (`FINANCE`) | Chuyển sang bước 2 $\rightarrow$ `PENDING` |
| **BV-03 (Cận trên)** | `10.000.001` (VND) | Thỏa mãn GTE 10M | Ban Tài chính (`FINANCE`) | Chuyển sang bước 2 $\rightarrow$ `PENDING` |

---

### 2.3. Dữ liệu kiểm thử ngoại lệ và vòng đời (Exceptions & Revisions)
1. **Ca thiếu Quản lý trực tiếp (Missing Manager):**
   * *Đầu vào:* Tài khoản tạo đơn có `manager_id = NULL`.
   * *Kỳ vọng:* Task sinh ra ở trạng thái `assignment_state = NEEDS_ASSIGNMENT`, `assignee_id = NULL`. SLA vẫn bắt đầu tính. Đơn hiển thị trong hàng đợi `/coordination` của Admin.
2. **Ca nhóm duyệt rỗng (Missing / Empty Group):**
   * *Đầu vào:* Bước yêu cầu gán cho Group nhưng group không có thành viên nào mang cờ `is_active = true`.
   * *Kỳ vọng:* Task sinh ra `assignment_state = NEEDS_ASSIGNMENT`. Admin phải Reassign thủ công.
3. **Ca sửa đổi bổ sung - Quay lại từ đầu (Revision Restart):**
   * *Đầu vào:* Yêu cầu bổ sung $\rightarrow$ Sửa trường `amount` từ 9.000.000 thành 12.000.000 (trường có `affectsApproval = true`).
   * *Kỳ vọng:* `restart_required = true`, đơn quay lại Bước 1 (Quản lý duyệt lại từ đầu).
4. **Ca sửa đổi bổ sung - Tiếp tục (Revision Continue):**
   * *Đầu vào:* Yêu cầu bổ sung $\rightarrow$ Chỉ thay đổi `receiptUrl` (trường có `affectsApproval = false`).
   * *Kỳ vọng:* `restart_required = false`, đơn tiếp tục tại bước yêu cầu bổ sung mà không bắt duyệt lại từ đầu.
5. **Ca xuất bản phiên bản mới (Publish v2 & Immutability):**
   * *Đầu vào:* Xuất bản Version 2 với cấu hình form/bước mới trong khi có 1 đơn đang chạy ở Version 1.
   * *Kỳ vọng:* Đơn cũ tiếp tục chạy theo đúng cấu trúc Version 1; đơn tạo mới sau thời điểm publish nhận Version 2.

---

## 3. Ma trận Truy vết chi tiết (FR–AT Traceability Matrix)

| Mã TC | Nguồn tài liệu gốc | Yêu cầu FR & AT | Vai trò | Tiền điều kiện (Precondition) | Dữ liệu đầu vào (Input) | Kết quả mong đợi (Expected Outcome) | Kịch bản tự động / Bằng chứng |
|---|---|---|---|---|---|---|---|
| **TC01** | SRS 2.0 §4.1, SAD §b.1 | FR01, FR03 (AT01) | All | User chưa đăng nhập | Username & password hợp lệ | Trả về JWT Access Token (15p), tạo UserSession trong CSDL, FE nhận thông tin user & roles | `scripts/smoke.sh`, `real-auth.helper.ts` |
| **TC02** | SRS 2.0 §4.1, SAD §b.1 | FR01, FR03 (AT01) | All | User đã đăng nhập | Gọi `/api/v1/auth/logout` | Session bị thu hồi, Access token bị hủy trên client, xóa cache, điều hướng về `/login` | `employee-regression.spec.ts`, `xoa_cache_sau_khi_dang_xuat.png` |
| **TC03** | SRS 2.0 §4.2, SAD §a (SoD) | FR02, FR13 (AT02) | Approver | `manager_alice` nộp hồ sơ mua sắm | `manager_alice` vào `/inbox` tìm task | **Anti-Self-Approval:** Alice không thấy nút Claim hoặc Approve trên hồ sơ của mình; API chặn tự duyệt | `access-control-permissions.spec.ts`, `access-control-e2e.spec.ts`, `chan_tu_duyet_giao_dien_va_api.png` |
| **TC04** | SRS 2.0 §4.4, DB §V6 | FR04, FR06 (AT08) | Admin | Có định nghĩa quy trình `DRAFT` | Bấm "Xuất bản" (Publish) | Quy trình chuyển `PUBLISHED`, sinh version bất biến (trigger V6/V8 chặn sửa đổi published) | `workflow-v2.spec.ts` |
| **TC05** | SRS 2.0 §4.5, SAD §WF01 | FR08, FR09 (AT03) | Employee | Workflow `PROCUREMENT` v1 active | Tạo đơn với số tiền `9.999.999 VND` | Đơn chuyển `PENDING` (Rev #1), tạo Task cho Quản lý trực tiếp (`manager_alice`) | `dynamic-form.spec.ts`, `employee-regression.spec.ts`, `mua_sam_da_nop_va_lich_su_ho_so.png` |
| **TC06** | SRS 2.0 §4.6, SAD §WF04 | FR13, FR14 (AT03) | Approver | Task bước 1 gán cho Alice, amount = 9.999.999 | Alice bấm "Chấp thuận" (Approve) | Đơn không rẽ nhánh Tài chính $\rightarrow$ Chuyển `APPROVED`, Request hoàn tất | `task-decisions-e2e.spec.ts`, `dong_bo_quyet_dinh_va_thong_bao_api_that.png` |
| **TC07** | SRS 2.0 §4.6, SAD §WF04 | FR13, FR14 (AT03) | Approver | Task bước 1 gán cho Alice, amount = 10.000.000 | Alice bấm "Chấp thuận" (Approve) | Đơn rẽ nhánh GTE 10M $\rightarrow$ Sinh Task cho nhóm `FINANCE` (`assignment_state=GROUP_OPEN`) | `inbox.smoke.spec.ts`, `task-decisions-e2e.spec.ts`, `hop_thu_duyet_tab_nhom_cho_nhan.png` |
| **TC08** | SRS 2.0 §4.6, SAD §WF04 | FR13, FR15 (AT06) | Approver | Task nhóm Finance đang ở `GROUP_OPEN` | `finance_bob` bấm "Nhận việc (Claim)" | Task chuyển sang `assignee_id = Bob`, `assignment_state = ASSIGNED` | `inbox.smoke.spec.ts`, `nhan_viec_tu_nhom_thanh_cong.png` |
| **TC09** | SRS 2.0 §4.7, SAD §WF04 | FR15 (AT06) | Approver | Hai/nhiều approver cùng gửi lệnh trên 1 snapshot | Gửi đồng thời 100 request `APPROVE` với `taskVersion` hiện tại | Đúng 1 request thành công (`200`); 99 request còn lại nhận lỗi `409 Concurrency Conflict` | `concurrency-race-harness.spec.ts`, `race-harness-e2e.spec.ts`, `xu_ly_xung_dot_409_khong_tu_gui_lai.png` |
| **TC10** | SRS 2.0 §4.6, SAD §WF04 | FR14, FR16 (AT04) | Approver | Task đã được claim | Bob bấm "Yêu cầu bổ sung", nhập lý do | Task hoàn tất, Request chuyển `RETURNED`, mở bản sao `request_edits` cho Employee | `task-decisions-safety.spec.ts`, `task-decisions-e2e.spec.ts`, `chan_yeu_cau_bo_sung_khi_khong_cho_phep.png` |
| **TC11** | SRS 2.0 §4.5, SAD §WF05 | FR11, FR12 (AT05) | Employee | Request ở trạng thái `RETURNED` | Employee chỉ sửa `receiptUrl` (không đổi tiền) $\rightarrow$ Nộp lại | Sinh Revision #2, `restart_required = false`, hồ sơ tiếp tục tại bước yêu cầu bổ sung | `employee-regression.spec.ts`, `nop_lai_ho_so_phien_ban_2.png` |
| **TC12** | SRS 2.0 §4.5, SAD §WF05 | FR11, FR12 (AT05) | Employee | Request ở trạng thái `RETURNED` | Employee đổi số tiền từ 10M lên 15M $\rightarrow$ Nộp lại | Sinh Revision #2, `restart_required = true`, hồ sơ quay lại bước 1 (duyệt lại từ đầu) | `employee-regression.spec.ts`, `canh_bao_duyet_lai_tu_dau_khi_sua_truong_chinh.png` |
| **TC13** | SRS 2.0 §4.5, SAD §WF03 | FR10 (AT09) | Employee | Request đang `PENDING` | Employee bấm "Hủy hồ sơ" kèm lý do | Request chuyển `CANCELLED`, các task PENDING bị hủy, không thể duyệt tiếp | `employee-regression.spec.ts`, `huy_ho_so_mua_sam_trang_thai_ket_thuc.png` |
| **TC14** | SRS 2.0 §4.6, SAD §WF04 | FR14 (AT07) | Approver | Task đã gán cho Bob | Bob bấm "Từ chối" (Reject) kèm lý do | Request chuyển `REJECTED`, toàn bộ luồng dừng lại, gửi thông báo in-app cho người gửi | `inbox.smoke.spec.ts`, `bat_buoc_nhap_ly_do_khi_tu_choi.png` |
| **TC15** | SRS 2.0 §4.6, SAD §WF07 | FR13, FR15 (AT10) | Admin | Employee không có quản lý trực tiếp | Nộp đơn mua sắm thiết bị | Sinh Task `NEEDS_ASSIGNMENT`, hiển thị tại `/coordination` để Admin gán người hợp lệ | `inbox.smoke.spec.ts`, `concurrency-race-harness.spec.ts`, `canh_bao_su_co_thieu_nguoi_duyet.png` |
| **TC16** | SRS 2.0 §4.6, SAD §WF07 | FR15 (AT11) | Admin | Task `NEEDS_ASSIGNMENT` trong `/coordination` | Admin chọn người duyệt mới hợp lệ và bấm Phân công lại | Task chuyển sang người mới, `due_at` giữ nguyên từ mốc khởi tạo, ghi log audit | `admin-audit-coordination-e2e.spec.ts`, `canh_bao_tac_vu_can_phan_cong.png` |
| **TC17** | SRS 2.0 §4.7, SAD §e | FR17 (AT04) | All | Mạng chập chờn / timeout | Client gửi lại command cùng `Idempotency-Key` | Backend trả về kết quả cũ đã commit (`200`), không sinh duplicate task/log/notification | `safe-draft-submit.spec.ts`, `task-decisions-safety.spec.ts`, `race-harness-e2e.spec.ts`, `thu_lai_sau_timeout_giu_nguyen_idempotency_key.png` |
| **TC18** | SRS 2.0 §4.8, SAD §WF08 | FR18, FR19 (AT12) | System | Task vượt mốc `due_at` (SLA quá hạn) | Scheduler quét hằng phút (`cron: 0 * * * * *`) | Task được đánh dấu overdue, tạo thông báo in-app nhắc nhở người duyệt | `task-decisions-e2e.spec.ts`, `trung_tam_thong_bao.png` |
| **TC19** | SRS 2.0 §4.9, DB §V4 | FR20 (AT13) | Admin | Mọi hành động duyệt/hủy/reassign diễn ra | Admin vào `/audit` tra cứu | Bảng audit logs ghi nhận bất biến (IP, timestamp, actor, command, payload) | `admin-audit-coordination-e2e.spec.ts` |
| **TC20** | SRS 2.0 §4.9, SAD §c | FR21 (AT13) | Admin | Đã có các hồ sơ ở nhiều trạng thái | Admin vào `/dashboard` xem báo cáo | Hiển thị chính xác metrics (Tổng đã nộp, Đang duyệt, Đã duyệt, Từ chối, Quá hạn, Cần gán) và drill-down | `admin-dashboard-e2e.spec.ts`, `dashboard_admin_va_drilldown_api_that.png` |
| **TC21** | SRS 2.0 §4.4, SAD §WF02 | FR06, FR07 (AT08) | Admin | Xuất bản Workflow v2 (thêm field mới) | Nộp đơn mới theo v2 và kiểm tra đơn cũ v1 | Đơn cũ vẫn hoàn thành theo schema v1; đơn mới áp dụng đúng quy tắc v2 | `workflow-v2.spec.ts` |
| **TC22** | SAD §k (Performance) | AT14 | Employee, Approver | Hệ thống QA đang chạy ổn định | Chạy `k6` song song `read_workload` (16 VUs) + `write_workload` (4 VUs) trong 60s | `http_req_failed < 1%`, `read p(95) < 500ms`, `write p(95) < 800ms`, tự dọn dữ liệu nháp | `scripts/load-test.js` |
