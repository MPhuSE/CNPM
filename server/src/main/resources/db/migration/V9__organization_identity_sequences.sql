-- V7 inserts explicit identity values. Advance only the identity sequences owned by M1.
-- GREATEST preserves any sequence value already consumed on an upgraded database.
--đồng bộ bộ sinh ID của PostgreSQL với dữ liệu đã được tạo từ seed V7
--Chọn giá trị lớn hơn, tránh làm lùi sequence.
SELECT setval(pg_get_serial_sequence('roles', 'id'), -- xác định sequence gắn với cột users.id
    GREATEST((SELECT COALESCE(MAX(id), 1) FROM roles), -- lấy id lớn nhất đang tồn tại, trả 1 nếu chưa tồn tại
             (SELECT last_value FROM roles_id_seq)
            ),
            true
       );
SELECT setval(pg_get_serial_sequence('departments', 'id'),
    GREATEST((SELECT COALESCE(MAX(id), 1) FROM departments), (SELECT last_value FROM departments_id_seq)), true);
SELECT setval(pg_get_serial_sequence('users', 'id'),
    GREATEST((SELECT COALESCE(MAX(id), 1) FROM users), (SELECT last_value FROM users_id_seq)), true);
SELECT setval(pg_get_serial_sequence('approval_groups', 'id'),
    GREATEST((SELECT COALESCE(MAX(id), 1) FROM approval_groups), (SELECT last_value FROM approval_groups_id_seq)), true);
