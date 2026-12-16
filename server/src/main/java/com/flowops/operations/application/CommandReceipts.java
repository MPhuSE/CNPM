package com.flowops.operations.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.approvals.infrastructure.persistence.TaskJpaEntity;
import com.flowops.operations.infrastructure.persistence.CommandReceiptJpaEntity;
import com.flowops.operations.infrastructure.persistence.SpringDataCommandReceiptRepository;
import com.flowops.requests.infrastructure.persistence.RequestJpaEntity;
import com.flowops.shared.domain.ConcurrencyConflictException;
import com.flowops.shared.domain.EntityNotFoundException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.UUID;

@Component
public class CommandReceipts {
    private final SpringDataCommandReceiptRepository repository;
    private final ObjectMapper mapper;

    public CommandReceipts(SpringDataCommandReceiptRepository repository, ObjectMapper mapper) {
        this.repository = repository;
        this.mapper = mapper;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public Reservation begin(long actor, String command, UUID key, Object... input) {
        return reserve(actor, command, key, mapper.valueToTree(input).toString());
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public Reservation beginSubmit(long actor, UUID key, long requestId, Long requestVersion, Long editVersion) {
        // Preserve the fingerprint of receipts committed by Sprint 2.
        return reserve(actor, "SUBMIT", key, requestId + ":" + requestVersion + ":" + editVersion);
    }

    private Reservation reserve(long actor, String command, UUID key, String canonical) {
        String hash = hash(canonical);
        boolean inserted = repository.reserve(actor, command, key, hash) == 1;
        var row = repository.findByActorIdAndCommandTypeAndClientKey(actor, command, key).orElseThrow();
        return new Reservation(row, inserted, hash);
    }

    private static String hash(String canonical) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(canonical.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    public record Reservation(CommandReceiptJpaEntity row, boolean inserted, String hash) {
        // Owners must check current authorization before replay.
        public boolean replay() {
            if (inserted) return false;
            if (!hash.equals(row.getPayloadHash())) {
                throw new ConcurrencyConflictException("IDEMPOTENCY_KEY_REUSED", "Khóa lệnh đã được dùng cho dữ liệu khác");
            }
            if (row.getCompletedAt() == null || row.getResponseCode() == null || row.getResponseBody() == null) {
                throw new IllegalStateException("Incomplete command receipt");
            }
            if (isDeletedDraft()) throw new EntityNotFoundException("nháp", "đã xóa");
            return true;
        }

        public boolean isDeletedDraft() {
            return !inserted && ("CREATE_DRAFT".equals(row.getCommandType()) || "MIGRATE_DRAFT".equals(row.getCommandType()))
                    && Integer.valueOf(404).equals(row.getResponseCode()) && row.getRequest() == null;
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void tombstoneDraftReceipts(long requestId) {
        repository.tombstoneDraftReceipts(requestId);
    }

    public <T> T response(Reservation receipt, Class<T> type) {
        try {
            return mapper.readValue(receipt.row().getResponseBody(), type);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Invalid command receipt response", ex);
        }
    }

    public void complete(Reservation receipt, RequestJpaEntity request, TaskJpaEntity task, int status, Object body) {
        var row = receipt.row();
        row.setRequest(request);
        row.setTask(task);
        row.setResponseCode(status);
        row.setResponseBody(mapper.valueToTree(body).toString());
        row.setCompletedAt(Instant.now());
    }
}
