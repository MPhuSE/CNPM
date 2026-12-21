# Quy ước Bằng chứng Nghiệm thu Kiểm thử E2E (E2E Test Evidence Convention)

## 1. Mục đích và Quy chuẩn Evidence

Quy ước này định nghĩa cấu trúc lưu trữ, cách đặt tên và quy trình thu thập các bằng chứng kiểm thử tự động (Evidence Artifacts) cho toàn bộ bộ kiểm thử E2E của dự án **FlowOps** (cả tầng Smoke Test lẫn Real-API E2E).

### 1.1. Thư mục lưu trữ bằng chứng
* **Thư mục ảnh chụp màn hình nghiệm thu (Evidence Screenshots):** `client/e2e-evidence/` (có thể ghi đè đường dẫn qua biến môi trường `FLOWOPS_E2E_EVIDENCE_DIR`, ví dụ CI dùng `test-results/smoke-evidence`).
* **Thư mục Báo cáo kiểm thử HTML (HTML Report):** `client/playwright-report/`.
* **Thư mục Trace / Video / Kết quả chi tiết khi lỗi:** `client/test-results/` (`trace: 'retain-on-failure'`, `video: 'retain-on-failure'`).

---

### 1.2. Quy tắc đặt tên tệp ảnh Evidence
Ảnh chụp màn hình bằng chứng nghiệm thu được xuất tự động qua helper `captureEvidence()` (`client/e2e/helpers/auth.helper.ts`) và `captureRealEvidence()` (`client/e2e/helpers/real-auth.helper.ts`) theo chuẩn tên **tiếng Việt không dấu, dạng `snake_case` mô tả rõ hành vi được xác minh**:

```text
<mo_ta_hanh_vi_kiem_thu_tieng_viet_khong_dau>.png
```

* **Danh mục 27 ảnh bằng chứng hiện hành trong `client/e2e-evidence/`:**
  * **Hộp thư duyệt & An toàn quyết định (Smoke):**
    1. `hop_thu_duyet_hai_tab_ca_nhan_va_nhom.png` — Hộp thư hiển thị đủ 2 tab Cá nhân và Nhóm.
    2. `hop_thu_duyet_tab_nhom_cho_nhan.png` — Tab Nhiệm vụ nhóm ở trạng thái Chờ nhận việc (`GROUP_OPEN`).
    3. `chi_tiet_tac_vu_va_du_lieu_phien_ban.png` — Chi tiết Snapshot hồ sơ và bộ nút hành động.
    4. `canh_bao_tac_vu_can_phan_cong.png` — Cảnh báo tác vụ thiếu người xử lý (`NEEDS_ASSIGNMENT`).
    5. `nhan_viec_tu_nhom_thanh_cong.png` — Nhận việc (Claim) thành công, mở quyền Chấp thuận.
    6. `bat_buoc_nhap_ly_do_khi_tu_choi.png` — Modal bắt buộc nhập lý do khi Từ chối hồ sơ.
    7. `chan_yeu_cau_bo_sung_khi_khong_cho_phep.png` — Ẩn/chặn nút Yêu cầu bổ sung khi `allowRequestChanges = false`.
    8. `thu_lai_sau_timeout_giu_nguyen_idempotency_key.png` — Thử lại sau timeout giữ nguyên `Idempotency-Key`.
    9. `xu_ly_xung_dot_409_khong_tu_gui_lai.png` — Xử lý xung đột `409`, không tự gửi lại lệnh.
    10. `phan_biet_loi_403_khong_co_quyen.png` — Hiển thị đúng trạng thái lỗi `403` không có quyền.
  * **Phân quyền & Tranh chấp đồng thời (Smoke):**
    11. `chan_tu_duyet_giao_dien_va_api.png` — Chặn tự duyệt (Anti-Self-Approval) cả trên UI và API.
    12. `thu_hoi_quyen_nhom_giua_phien_403.png` — Thu hồi quyền nhóm duyệt giữa phiên trả về `403`.
    13. `chan_truy_cap_tac_vu_nguoi_khac_403.png` — Chặn truy cập tác vụ không thuộc thẩm quyền (`403`).
    14. `canh_bao_su_co_thieu_nguoi_duyet.png` — Cảnh báo sự cố thiếu người duyệt cho Admin điều phối.
  * **Luồng tích hợp API thật & Responsive (Real-API E2E):**
    15. `mua_sam_da_nop_va_lich_su_ho_so.png` — Nộp hồ sơ mua sắm và hiển thị lịch sử hồ sơ.
    16. `huy_ho_so_mua_sam_trang_thai_ket_thuc.png` — Hủy hồ sơ mua sắm chuyển sang trạng thái kết thúc `CANCELLED`.
    17. `hoan_ung_kiem_tra_bien_ngay_va_url.png` — Kiểm tra giá trị biên ngày và URL ở quy trình Hoàn ứng.
    18. `hoan_ung_nop_thanh_cong_voi_https.png` — Nộp hồ sơ Hoàn ứng thành công với URL `https`.
    19. `canh_bao_duyet_lai_tu_dau_khi_sua_truong_chinh.png` — Cảnh báo phải duyệt lại từ đầu khi sửa trường ảnh hưởng phê duyệt.
    20. `nop_lai_ho_so_phien_ban_2.png` — Nộp lại hồ sơ sinh Revision #2 sau khi bị yêu cầu bổ sung.
    21. `dong_bo_quyet_dinh_va_thong_bao_api_that.png` — Đồng bộ kết quả phê duyệt và thông báo trên API thật.
    22. `trung_tam_thong_bao.png` — Trung tâm thông báo in-app và đánh dấu đã đọc.
    23. `dashboard_admin_va_drilldown_api_that.png` — Admin Dashboard (FR21) và drill-down dữ liệu thật.
    24. `xu_ly_an_toan_khi_mat_quyen_truy_cap.png` — Xử lý an toàn khi mất quyền truy cập trên API thật.
    25. `xoa_cache_sau_khi_dang_xuat.png` — Xóa cache/phiên làm việc an toàn sau khi đăng xuất.
    26. `giao_dien_di_dong_360px_ho_so_cua_toi.png` — Kiểm tra hiển thị responsive di động `360px`.
    27. `giao_dien_may_tinh_1366px_va_ban_phim.png` — Kiểm tra hiển thị desktop `1366px` và điều hướng bàn phím.

---

### 1.3. Quy chuẩn đặt tên Test Step bằng tiếng Việt (Test Steps Standard)
Nhằm giúp Báo cáo HTML trực quan, dễ hiểu đối với thành viên nhóm và Giảng viên, các ca kiểm thử E2E sử dụng `test.step()` mô tả rõ từng bước bằng tiếng Việt:

```typescript
await test.step('Chuẩn bị: Đăng nhập hệ thống với quyền Người duyệt (Approver)', async () => { ... });
await test.step('Bước 1: Điều hướng vào trang Hộp thư duyệt (/inbox)', async () => { ... });
await test.step('Bước 2: Kiểm tra tiêu đề trang "Hộp thư duyệt"', async () => { ... });
await test.step('Bước 3: Chụp ảnh màn hình lưu bằng chứng nghiệm thu (Evidence)', async () => { ... });
```

---

## 2. Kiến trúc bộ kiểm thử E2E 2 tầng (Smoke & Real-API)

Thư mục `client/e2e/pending/` từ giai đoạn Sprint 1 đã được gỡ bỏ sau khi toàn bộ Backend API hoàn thiện. Bộ kiểm thử hiện tại được tổ chức thành 2 tầng rõ ràng:

1. **Tầng Smoke Test — Mock API (`client/e2e/smoke/` — 7 file, 21 test case):**
   * Dùng Playwright network interception để mô phỏng tất định các tình huống lỗi khó tái hiện (`400`/`422`, `403`, `409`, timeout retry giữ `Idempotency-Key`, thu hồi quyền giữa phiên, race condition UI).
   * Chạy độc lập không cần backend và được kích hoạt tự động trong **GitHub Actions CI** (`.github/workflows/ci.yml`).
   * Danh sách file: `inbox.smoke.spec.ts`, `dynamic-form.spec.ts`, `safe-draft-submit.spec.ts`, `requests-list-detail.spec.ts`, `task-decisions-safety.spec.ts`, `access-control-permissions.spec.ts`, `concurrency-race-harness.spec.ts`.

2. **Tầng Real-API E2E (`client/e2e/real-api/` — 8 file, 17 test case):**
   * Chạy trực tiếp trên stack backend + PostgreSQL thật (local hoặc Docker QA stack) thông qua biến môi trường `FLOWOPS_E2E_BASE_URL` và các biến tài khoản `FLOWOPS_E2E_*_USER` / `FLOWOPS_E2E_*_PASS`.
   * Danh sách file: `employee-regression.spec.ts`, `task-decisions-e2e.spec.ts`, `access-control-e2e.spec.ts`, `admin-audit-coordination-e2e.spec.ts`, `admin-dashboard-e2e.spec.ts`, `race-harness-e2e.spec.ts`, `workflow-v2.spec.ts`, `bpm-handoff.spec.ts`.

---

## 3. Hướng dẫn các lệnh chạy kiểm thử

Chạy các lệnh sau từ thư mục `client/`:

```powershell
# 1. Chạy bộ Smoke Test nhanh (Mock API — giống pipeline CI)
npm run test:smoke

# 2. Chạy bộ Real-API E2E trỏ vào QA stack (cần thiết lập biến môi trường tài khoản)
$env:FLOWOPS_E2E_BASE_URL = "http://localhost:8080"
npx playwright test e2e/real-api

# 3. Chạy toàn bộ Test Suites
npm run test:e2e

# 4. Mở giao diện xem Báo cáo HTML trực quan trên trình duyệt
npm run test:report
```
