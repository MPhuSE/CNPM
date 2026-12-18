# FlowOps MVP V21 — Báo cáo nghiệm thu

Bản V21 đã đạt kiểm thử local cho demo và pilot nội bộ. Các phép đo bên dưới dùng dữ liệu thử, PostgreSQL 17 chạy riêng và bucket S3 mô phỏng. Nghiệm thu hạ tầng đích và quyết định mở production được thực hiện theo [runbook](Admin_Runbook.md) và [ma trận V21](Approved_Plan_Acceptance.md).

## Kết quả ngày 16/12/2026

| Hạng mục | Kết quả |
|---|---|
| Backend | **98/98 đạt**, gồm tích hợp PostgreSQL và nâng cấp từ V11 có revision, lịch sử giai đoạn và kết quả đã lưu. Maven `clean verify` đóng gói thành công trên Java 21. |
| Frontend | TypeScript và build Vite thành công. Vite báo bundle chính vượt ngưỡng cảnh báo kích thước mặc định. |
| Playwright | **39/39 đạt**, gồm 21 smoke và 18 ca API thật. Ca bàn giao qua Request → BPM → Workflow chạy với hai chứng từ thuộc các revision khác nhau. Dashboard đối soát số liệu và mở drill-down. |
| Chứng từ | Backend nhận PNG và JPEG, trả `422` cho tệp văn bản giả định dạng và `413` cho tệp trên 10 MiB. Worker xóa hai tệp thử đã quá hạn và chưa gắn, giữ nguyên hai chứng từ đã nộp. |
| Hợp đồng API | OpenAPI 3.0 hợp lệ, bao phủ đúng **87 thao tác** `/api/v1` của Swagger runtime trên V21. |
| Tải local | k6 1.8.3, tối đa **20 người dùng ảo**, khoảng **60 giây**, **4.782 HTTP request**, lỗi **0,00%**. p95 đọc **48 ms** so với ngưỡng **500 ms**. p95 ghi **67 ms** so với ngưỡng **800 ms**. |
| Sao lưu và khôi phục | Script bao gồm PostgreSQL và S3. Sao lưu **5,45 giây**, khôi phục **6,36 giây** tại cùng máy. So khớp số dòng và checksum của **39 bảng** gồm bảng Flyway, cùng SHA-256 của **2 chứng từ**. Backend profile `prod` khởi động từ dữ liệu khôi phục và trả health `UP`. |
| Gửi HTTPS | Ba loại webhook và một thông báo email được chuyển đến receiver local. Lần đầu nhận `503`, lần sau `204`. HMAC webhook, mã sự kiện và khóa idempotency email được đối chiếu qua cả hai lần thử. |

## Phạm vi cần nghiệm thu trên hạ tầng đích

1. Chạy pipeline trên PR của bản phát hành. [Workflow CI](../.github/workflows/flowops-pr.yml) có build, test PostgreSQL, E2E API thật với S3 mô phỏng và smoke frontend.
2. Chạy lại nâng cấp trên bản sao V11 của môi trường đích. Đối chiếu số hồ sơ, revision, tác vụ mở và quyền truy cập sau migration.
3. Xác minh HTTPS và phiên, kho chứng từ, credential, email gateway và receiver webhook ở staging. Chạy lại luồng demo bằng tài khoản do môi trường cấp.
4. Đo tải theo quy mô hạ tầng đích. Diễn tập khôi phục PostgreSQL/S3 và chốt lịch sao lưu, RPO/RTO cùng người vận hành. Thời gian local ở trên là số đo của lần kiểm thử, không phải cam kết vận hành.
5. Chốt bản mã dùng để triển khai và lưu bằng chứng với bản phát hành. [Quy ước bằng chứng](FlowOps_E2E_Evidence_Convention.md)

Kết quả V11 và các đợt Sprint trước được lưu trong lịch sử Git, [ma trận Sprint 4](sprint4_acceptance_test_matrix.md) và [báo cáo giao diện Sprint 4](TV2_Sprint4_UI_Bug_Closure_Report.md). Xem [nhật ký quyết định](decisions.md) cho các mục phụ thuộc môi trường.

[Lượt QA Docker ngày 17/12/2026](sprint4_acceptance_test_matrix.md) kiểm tra một baseline trước lần hợp nhất V21.
