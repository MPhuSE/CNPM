# Báo cáo nghiệm thu và bàn giao release FlowOps

- Baseline `0f6582d7a3c4b711ac0c4d76b84c77357fef8fa9` từ `dev`. Phiên chạy 2026-12-17 trên working tree Phase B `chore/flowops-deployment-qa`.
- Môi trường macOS arm64, Docker Desktop 29.8.2 (VM 8 CPU, 10,68 GiB), PostgreSQL 16.16, Temurin JRE 21.0.13.1 và Nginx. Project `flowops-qa-86ddd17f` dùng volume riêng. Maven dùng PostgreSQL Testcontainers riêng. Frontend chạy kiểm tra local với Node 24.22.2 và Playwright 1.65.1, CI cấu hình Node 22.
- [Ma trận AT01–14](sprint4_acceptance_test_matrix.md) ghi lệnh, từng AC, kết quả và artifact của phiên chạy.

## 1. Đóng gói và chạy hệ thống

- Backend build bằng Maven Wrapper 3.9.14 với checksum đã pin. Builder cài `unzip` để Wrapper tải đúng archive ZIP. Image runtime chạy UID/GID 10001, profile `prod`, và chờ PostgreSQL trả lời trước khi Spring Boot áp dụng Flyway V1–V11. JAR deploy loại cấu hình dev. Runtime nhận JWT secret và DB password từ môi trường.
- Docker Compose ghi nhận cả ba container healthy, cổng Nginx QA `15173`, API `18080` và PostgreSQL `15432` trên loopback. Qua Nginx, cả năm tài khoản đăng nhập và gọi `/me` thành công. Endpoint refresh quay cookie `Secure`/`HttpOnly` và Origin ngoài allowlist trả `403`.
- Hai lần build cùng context cho cùng application manifest `sha256:bdac353933fe635e5be7d9ea95bda1829e4979e887d39d71aa075aa3eca2cfdb` và cùng image config. BuildKit tạo provenance attestation riêng cho từng lần. Xem `image-verification.log`, `compose-ps.log` và `nginx-preflight.log`.

## 2. Kiểm thử và tích hợp liên tục

| Bộ kiểm thử | Pass / fail / skip | Ghi nhận |
|---|---|---|
| Maven verify | **119 / 0 / 0** | 26 unit và 93 integration, gồm 10 ca SLA/Notification trên PostgreSQL. |
| Frontend | **3 / 0 / 0** lệnh | `npm ci`, lint, production build. |
| Playwright Smoke | **21 / 0 / 0** | API fixture, 14 ảnh. |
| API Smoke | **5 / 0 / 0** | Health, login, `/me`, danh mục workflow và requests trên API QA. |
| Playwright Real-API | **17 / 0 / 0** | Chromium qua Nginx, 33,7 giây, 13 ảnh. Bao gồm UI 360px/1366px và thao tác bàn phím Tab, Enter, Escape. |
| Validation CI | **1 / 0 / 0** | `actionlint` pass. Workflow GitHub-hosted chờ chạy sau khi đưa nhánh lên remote. |

Lượt Real-API đầu ghi nhận HTTP 429 khi nhiều tài khoản dùng chung IP của proxy. Lượt cuối dùng giới hạn 120 lần trong 15 phút trên project QA. Mặc định server vẫn 30. Hai ca thao tác work item chờ PUT trả `204` và trạng thái đã lưu trước bước kế tiếp.

## 3. Backup/restore và tải

- Backup custom format **134.711 byte**, mode `0600`, mất **0,70 giây**. Restore vào DB mới `flowops_qa_restore_drill` mất **0,57 giây**, gồm kiểm archive và tạo DB. Dừng API QA trước khi dump. Số dòng và fingerprint khớp **8/8 bảng**, gồm 11 Flyway records, 13 requests, 14 revisions, 2 approvals, 83 audit entries, 31 notifications, 63 events và 19 tasks. Kiểm chứng đã chặn archive sai, ghi đè output, project ngoài QA, đích là DB nguồn và DB đích đã tồn tại.
- k6 **1.0.0**, 60 giây ramp với tối đa 16 VU đọc và 4 VU ghi, tổng đỉnh **20 VU**. Employee và Approver chạy trên QA, với chu trình ghi Create → Patch → Submit → Cancel. **5/5 ngưỡng pass**, p95 đọc **12,04 ms**, p95 ghi **25,64 ms**, **0/5.429** HTTP lỗi, **88,23 req/s**, **5.430/5.430** checks. Sau tải có **115 hồ sơ và 115 task đều CANCELLED**. Các bản ghi lịch sử vẫn ở DB QA.
- Restore chạy trên cùng máy, cùng phiên bản PostgreSQL và một fixture nhỏ. `pg_dump` theo từng DB và không bao gồm role cấp cluster. Các số liệu tải là của QA local. **DEC03** còn môi trường tham chiếu. **DEC04** còn retention, lịch backup, RPO và RTO production.

## 4. Điều kiện còn mở

| Nội dung | Trạng thái |
|---|---|
| AT12 trên deployment nhiều instance và toàn chu kỳ cron | **PARTIAL**, đã kiểm worker cạnh tranh trong integration và stack Compose một instance. |
| AT14 trên môi trường tham chiếu và kiểm accessibility diện rộng | **PARTIAL**, có load, restore drill và kiểm responsive/bàn phím trên fixture đã nêu. |
| DEC01, DEC02 và các TBD nghiệp vụ | Giữ trạng thái theo [decision log](decisions.md). |
| CI trên GitHub Actions | **NOT RUN**, phần local xác minh các lệnh và cú pháp workflow. |

Cách tái lập môi trường và vận hành nằm trong [README](../README.md#3-khởi-chạy-hệ-thống). Đường dẫn log và ảnh của lượt chạy ở [ma trận nghiệm thu](sprint4_acceptance_test_matrix.md#1-lệnh-và-kết-quả).

## Kết quả nghiệm thu trên `dev` ngày 16/12/2026

- **Backend và frontend:** Maven đạt **85/85** test, gồm kiểm thử tích hợp với PostgreSQL 17.6 trên database riêng theo lớp. TypeScript và build frontend thành công.
- **Giao diện:** Playwright đạt **39/39** ca smoke và API thật. Ca bổ sung xác nhận Admin xem hồ sơ đã gửi, người duyệt chỉ thấy hồ sơ khi còn tác vụ hợp lệ, hồ sơ nháp thuộc về chủ hồ sơ và tổng số bản ghi tuân theo cùng bộ lọc quyền.
- **AT14 — tải:** k6 1.8.3 chạy `scripts/load-test.js` trên môi trường local riêng, tối đa 20 người dùng ảo trong khoảng 60 giây. Có 4.370 HTTP request, tỷ lệ lỗi 0%. P95 đọc **85 ms** dưới ngưỡng **500 ms** và p95 ghi **101,75 ms** dưới ngưỡng **800 ms**.
- **AT14 — sao lưu và khôi phục:** `pg_dump` và `pg_restore` trên dữ liệu kiểm thử hoàn tất trong **0,88 giây**. Đối chiếu số hàng khớp ở hồ sơ, phiên bản hồ sơ, quyết định duyệt, bàn giao, audit, sự kiện và thông báo.
- **Phạm vi:** SRS 2.0 và MVP nội bộ Request → BPM → Workflow, với migration đến V11. Số đo tải và khôi phục thuộc môi trường local, dùng cho nghiệm thu chức năng và hồi quy. Ngưỡng trên hạ tầng triển khai, lịch sao lưu và RPO/RTO vận hành vẫn theo DEC03–DEC04.
