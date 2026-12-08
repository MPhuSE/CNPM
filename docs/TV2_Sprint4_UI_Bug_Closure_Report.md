# Báo cáo Đóng Lỗi Giao diện & Hồi quy Sprint 4 — TV2

- **Vị trí phụ trách:** `TV2` (`[TV2-PENDING-MAP]` — chưa ánh xạ tài khoản cá nhân cụ thể).
- **Nhánh Git:** `Trâm` (`https://github.com/MPhuSE/CNPM.git`)
- **Truy vết yêu cầu:** `FR01`, `FR08–12`, `FR18–20`, `UI NFR`
- **Liên kết Scrum / Blocks:** `[TBD-MAPPING: SCRUM-25]` — Chưa có mô tả chi tiết `SCRUM-25` trong repo/docs; các điểm phụ thuộc Backend (`RequestController`, `NotificationService`) và chính sách mở (`DEC01`, `TBD07`) được đánh dấu để khớp thứ tự tích hợp trước khi chốt nghiệm thu cuối.
- **Liên kết PR:** `[TBD-PR-LINK: Điền link PR vào nhánh dev sau khi push và tạo Pull Request]`
- **Thư mục bằng chứng thực tế (`Evidence`):** `client/e2e-evidence/TV2_S4_*.png` (chụp khi chạy [employee-regression.spec.ts](file:///c:/Users/dell/CNPM/CNPM/client/e2e/sprint4/employee-regression.spec.ts) với API thật — **KHÔNG nghiệm thu bằng mock**).

---

## 1. Danh sách Lỗi Giao diện (UI / Responsive / Keyboard / Error Recovery) đã sửa

| Mã lỗi | Mức độ | Mô tả vấn đề trước khi sửa | Hướng xử lý & File liên quan | Trạng thái retest trên build |
|---|---|---|---|---|
| **UI-S4-01** | **Blocker** | `Sidebar` rộng cố định `256px` luôn hiển thị bên trái khiến màn hình `360px` chỉ còn ~56px cho nội dung chính, làm vỡ hoàn toàn trang Nhân viên. | Ẩn sidebar cố định dưới `lg` (`hidden lg:flex`), bổ sung mobile drawer trượt + nút hamburger trong [Navbar.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/app/layout/Navbar.tsx), [Sidebar.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/app/layout/Sidebar.tsx), [MainLayout.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/app/layout/MainLayout.tsx). | **Đã fix & verify build (`tsc` + `vite build`); chờ chụp ảnh API thật `TV2_S4_10_responsive_360px_my_requests_PASS.png`** |
| **UI-S4-02** | **Blocker** | `MyRequestsPage` và bảng `Diff` trong `AmendmentWorkspace` gây tràn ngang ở `360px`, ô lọc trạng thái thiếu `<label>` liên kết `htmlFor`. | Thêm giao diện thẻ dọc trên mobile (`sm:hidden` / `md:hidden`), giữ bảng đầy đủ ở `1366px`, bổ sung `<label htmlFor="my-requests-status-filter">` trong [MyRequestsPage.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/features/my-requests/pages/MyRequestsPage.tsx) và [AmendmentWorkspace.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/features/my-requests/components/AmendmentWorkspace.tsx). | **Đã fix & verify build; chờ E2E `360px`/`1366px` với API thật** |
| **UI-S4-03** | **Blocker** | `Modal` thiếu `role="dialog"`, `aria-modal`, `aria-labelledby`, không trap phím `Tab`, không trả focus khi đóng; `Input`/`Select` sinh `id` theo chuỗi dễ trùng và thiếu `aria-invalid`/`aria-describedby`. | Dùng `useId()`, nối `aria-invalid` + `aria-describedby` trong [Input.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/shared/ui/Input.tsx), [Select.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/shared/ui/Select.tsx), và hoàn thiện focus trap + restore focus trong [Modal.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/shared/ui/Modal.tsx). | **Đã fix & verify build; chờ retest keyboard trên Playwright API thật** |
| **UI-S4-04** | **Blocker** | Khi `resubmitMutation` thực hiện `updateEdit` thành công rồi bước `resubmit` gặp `409` hoặc mất mạng, `onError` đọc nhầm `editVersion` cũ và không đồng bộ cache `saved` trước khi khôi phục. | Cập nhật `lastAttemptedVersions` và cache `RequestDetail` ngay sau khi `updateEdit`/`updateDraft` thành công, giữ nguyên `formData`, `draftTitle`, `amendmentReason`, `cancelReason` trong [RequestDetailPage.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/features/my-requests/pages/RequestDetailPage.tsx). | **Đã fix & verify build; chờ E2E `409` trên API thật** |
| **UI-S4-05** | **Major** | Mất mạng (`fetch` reject) trả `TypeError: Failed to fetch` thô, không có nút thử lại và không có banner offline; `deepLinkGuard` không phân biệt lỗi mạng với mất quyền. | Chuẩn hóa `ApiError` với `NETWORK_ERROR` (`isNetworkError = true`) trong [client.ts](file:///c:/Users/dell/CNPM/CNPM/client/src/shared/api/client.ts), thêm banner offline ở [MainLayout.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/app/layout/MainLayout.tsx) và nút thử lại giữ nguyên input ở [CreateRequestPage.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/features/my-requests/pages/CreateRequestPage.tsx), [RequestDetailPage.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/features/my-requests/pages/RequestDetailPage.tsx), [deepLinkGuard.ts](file:///c:/Users/dell/CNPM/CNPM/client/src/features/notifications/utils/deepLinkGuard.ts). | **Đã fix & verify build + logic tests** |
| **UI-S4-06** | **Blocker** | Khi refresh token thất bại (`401`) làm `tokenStorage.setToken(null)`, `AuthProvider` không nhận tín hiệu xóa `user` và hủy query đang bay, dễ lưu cache ngắn hạn trước khi chuyển trang. | Bổ sung `tokenStorage.subscribeSessionCleared` trong [client.ts](file:///c:/Users/dell/CNPM/CNPM/client/src/shared/api/client.ts) và `clearClientAuthCaches()` (`cancelQueries` + `queryClient.clear()` + `sessionStorage.clear()`) trong [AuthProvider.tsx](file:///c:/Users/dell/CNPM/CNPM/client/src/app/providers/AuthProvider.tsx). | **Đã fix & verify build** |

---

## 2. Điểm phụ thuộc & Phạm vi giữ trạng thái mở (`[TBD-OPEN]` / `[TBD-MAPPING: SCRUM-25]`)

1. **`[TBD-MAPPING: SCRUM-25]` / `Blocks`:** Chưa có nội dung `SCRUM-25` trong tài liệu repo; mọi tích hợp cuối (merge PR từ `Trâm` vào `dev`) cần kiểm tra thứ tự `Blocks` với `SCRUM-25` trên bảng Scrum.
2. **Backend Integration Dependencies (`pending-request-owner` / TV1):**
   - `RequestController` trên `origin/dev` cần hoàn thiện các endpoint `/api/v1/requests/{id}/edit`, `/revisions`, `/revisions/{revisionId}`, `/timeline` và đồng bộ `Idempotency-Key` / `requestVersion` cho `/resubmit` & `/cancel` để bộ test [employee-regression.spec.ts](file:///c:/Users/dell/CNPM/CNPM/client/e2e/sprint4/employee-regression.spec.ts) chạy 100% end-to-end với API thật.
   - `NotificationService.markAsRead` trên `origin/dev` cần kiểm tra `notif.getUser().getId().equals(userId)` và `GET /api/v1/notifications` cần hỗ trợ lọc `?unread=true`.
3. **Chính sách mở (`[TBD-OPEN]`):**
   - `DEC01`: Quy tắc trường `affectsApproval = false` và diff rỗng khi gửi lại.
   - `TBD07`: Quyền đọc sau khi đã ra quyết định duyệt.

---

## 3. Chỗ điền Bằng chứng Nghiệm thu thực tế (`Evidence Checklist`)

Khi chạy backend (`http://localhost:8080`) và PostgreSQL thực tế cùng biến môi trường `FLOWOPS_E2E_*`:

```powershell
cd client
npx playwright test e2e/sprint4/employee-regression.spec.ts
```

- [ ] `TV2_S4_01_procurement_submitted_history_PASS.png` — `PROCUREMENT` biên `9.999.999` + `Revision #1` readonly + Timeline
- [ ] `TV2_S4_02_procurement_cancelled_terminal_PASS.png` — Hủy hồ sơ có `reason`, trạng thái `CANCELLED` ẩn nút hủy
- [ ] `TV2_S4_03_expense_date_url_boundary_validation_PASS.png` — Chặn ngày tương lai & URL `http://` không hợp lệ, giữ nguyên input
- [ ] `TV2_S4_04_expense_submitted_valid_https_PASS.png` — Gửi thành công `EXPENSE_REIMBURSEMENT` với ngày & URL HTTPS hợp lệ
- [ ] `TV2_S4_05_returned_material_restart_warning_PASS.png` — `ACCESS_REQUEST` trạng thái `RETURNED`, sửa material hiện cảnh báo `restart`
- [ ] `TV2_S4_06_resubmitted_revision_2_PASS.png` — `resubmit` tạo `Revision #2`
- [ ] `TV2_S4_07_notifications_center_PASS.png` — Notification Center + badge chưa đọc theo `principal`
- [ ] `TV2_S4_08_lost_permission_safe_recovery_PASS.png` — Mất quyền / stale deep link (`403`/`404`) xử lý an toàn
- [ ] `TV2_S4_09_logout_cache_isolation_PASS.png` — Logout xóa sạch cache, không rò rỉ sang tài khoản sau
- [ ] `TV2_S4_10_responsive_360px_my_requests_PASS.png` — Mobile `360px` không tràn ngang + drawer hoạt động bằng bàn phím
- [ ] `TV2_S4_11_responsive_1366px_desktop_PASS.png` — Desktop `1366px` hiển thị chuẩn layout
