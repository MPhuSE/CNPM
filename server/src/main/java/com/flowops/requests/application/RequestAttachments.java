package com.flowops.requests.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.flowops.requests.infrastructure.storage.AttachmentStorage;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.EntityNotFoundException;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.UUID;

@Service
public class RequestAttachments {
    public static final int MAX_BYTES = 10 * 1024 * 1024;
    public static final int MAX_FILES = 5;
    public record Reference(UUID id, String name) {}
    public record Download(String name, String mediaType, byte[] bytes) {}
    private record Orphan(UUID id, Long requestId) {}
    private static final byte[] PNG_HEADER = {(byte) 137, 80, 78, 71, 13, 10, 26, 10};
    private static final org.slf4j.Logger log = LoggerFactory.getLogger(RequestAttachments.class);
    private final JdbcTemplate jdbc;
    private final AttachmentStorage storage;
    private final TransactionTemplate transaction;

    public RequestAttachments(JdbcTemplate jdbc, AttachmentStorage storage, PlatformTransactionManager manager) {
        this.jdbc = jdbc;
        this.storage = storage;
        this.transaction = new TransactionTemplate(manager);
    }

    public Reference upload(long request, String field, String fileName, byte[] bytes) {
        if (bytes.length < 1 || bytes.length > MAX_BYTES)
            throw new BusinessRuleException("INVALID_ATTACHMENT_SIZE", "Tệp phải có kích thước từ 1 byte đến 10 MB");
        String media = mediaType(bytes);
        String name = fileName == null ? "" : fileName.replaceAll("[\\\\/\\p{Cntrl}]", "_").strip();
        if (name.isEmpty() || name.length() > 250)
            throw new BusinessRuleException("INVALID_ATTACHMENT_NAME", "Tên tệp phải có từ 1 đến 250 ký tự");
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO request_attachments(id, request_id, field_key, file_name, media_type, size_bytes)
                VALUES (?, ?, ?, ?, ?, ?)
                """, id, request, field, name, media, bytes.length);
        if (storage.enabled()) TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_ROLLED_BACK) {
                    try { storage.delete(id); }
                    catch (RuntimeException failure) { log.warn("Failed to delete rolled-back attachment {}", id, failure); }
                }
            }
        });
        storage.put(id, media, bytes);
        return new Reference(id, name);
    }

    public void validateReferences(long request, JsonNode schema, JsonNode data, boolean retain) {
        schema.path("fields").forEach(field -> {
            if (!"attachment".equals(field.path("type").asText())) return;
            String key = field.path("key").asText();
            for (var reference : data.path(key)) {
                var id = UUID.fromString(reference.path("id").asText());
                String name = reference.path("name").textValue();
                int found = retain
                        ? jdbc.update("""
                            UPDATE request_attachments SET retained_at = COALESCE(retained_at, NOW())
                            WHERE id = ? AND request_id = ? AND field_key = ? AND file_name = ?
                            """, id, request, key, name)
                        : jdbc.queryForObject("""
                            SELECT count(*) FROM request_attachments
                            WHERE id = ? AND request_id = ? AND field_key = ? AND file_name = ?
                            """, Integer.class, id, request, key, name);
                if (found != 1) throw new BusinessRuleException("INVALID_ATTACHMENT", "Tệp không thuộc trường của hồ sơ");
            }
        });
    }

    public Download download(long request, UUID id, JsonNode form) {
        var files = jdbc.query("""
                SELECT field_key, file_name, media_type FROM request_attachments WHERE id = ? AND request_id = ?
                """, (rs, row) -> new String[]{rs.getString(1), rs.getString(2), rs.getString(3)}, id, request);
        if (files.isEmpty()) throw new EntityNotFoundException("Tệp đính kèm", id);
        var file = files.getFirst();
        for (var reference : form.path(file[0])) {
            if (id.toString().equals(reference.path("id").asText())) {
                return new Download(file[1], file[2], storage.read(id));
            }
        }
        throw new EntityNotFoundException("Tệp đính kèm", id);
    }

    @Scheduled(fixedDelayString = "${flowops.attachments.cleanup-delay-ms:3600000}")
    public void cleanUnattached() {
        if (!storage.enabled()) return;
        var candidates = jdbc.query("""
                SELECT a.id, a.request_id FROM request_attachments a
                WHERE a.retained_at IS NULL AND a.uploaded_at < NOW() - INTERVAL '24 hours'
                  AND NOT EXISTS (SELECT 1 FROM request_edits e WHERE e.request_id = a.request_id
                    AND (e.form_data -> a.field_key) @> jsonb_build_array(jsonb_build_object('id', a.id::text)))
                ORDER BY a.uploaded_at LIMIT 100
                """, (rs, row) -> new Orphan(rs.getObject(1, UUID.class), rs.getObject(2, Long.class)));
        for (var orphan : candidates) {
            try {
                transaction.executeWithoutResult(status -> {
                    if (orphan.requestId() != null) jdbc.queryForList("SELECT id FROM requests WHERE id = ? FOR UPDATE",
                            Long.class, orphan.requestId());
                    int deleted = jdbc.update("""
                            DELETE FROM request_attachments a WHERE a.id = ? AND a.retained_at IS NULL
                              AND NOT EXISTS (SELECT 1 FROM request_edits e WHERE e.request_id = a.request_id
                                AND (e.form_data -> a.field_key) @> jsonb_build_array(jsonb_build_object('id', a.id::text)))
                            """, orphan.id());
                    if (deleted == 1) storage.delete(orphan.id());
                });
            } catch (RuntimeException failure) {
                log.warn("Could not clean up attachment {}", orphan.id(), failure);
            }
        }
    }

    static String mediaType(byte[] bytes) {
        if (bytes.length >= 33 && Arrays.equals(bytes, 0, 8, PNG_HEADER, 0, 8)
                && ascii(bytes, 12, 4).equals("IHDR") && ascii(bytes, bytes.length - 8, 4).equals("IEND"))
            return "image/png";
        if (bytes.length >= 5 && bytes[0] == (byte) 255 && bytes[1] == (byte) 216 && bytes[2] == (byte) 255
                && bytes[bytes.length - 2] == (byte) 255 && bytes[bytes.length - 1] == (byte) 217)
            return "image/jpeg";
        if (bytes.length >= 12 && ascii(bytes, 0, 5).equals("%PDF-")
                && ascii(bytes, bytes.length - Math.min(bytes.length, 1024), Math.min(bytes.length, 1024))
                        .stripTrailing().endsWith("%%EOF"))
            return "application/pdf";
        throw new BusinessRuleException("ATTACHMENT_TYPE_UNSUPPORTED", "Chỉ hỗ trợ tệp PDF, PNG và JPEG hợp lệ");
    }

    private static String ascii(byte[] bytes, int offset, int length) {
        return new String(bytes, offset, length, StandardCharsets.US_ASCII);
    }
}
