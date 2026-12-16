package com.flowops.operations.infrastructure.persistence;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface SpringDataCommandReceiptRepository extends JpaRepository<CommandReceiptJpaEntity, Long> {
    Optional<CommandReceiptJpaEntity> findByActorIdAndCommandTypeAndClientKey(Long actorId, String commandType, UUID clientKey);

    @Modifying
    @Query(value = """
            INSERT INTO command_receipts (actor_id, command_type, client_key, payload_hash)
            VALUES (:actorId, :commandType, :clientKey, :payloadHash)
            ON CONFLICT (actor_id, command_type, client_key) DO NOTHING
            """, nativeQuery = true)
    int reserve(Long actorId, String commandType, UUID clientKey, String payloadHash);

    @Modifying
    @Query(value = """
            UPDATE command_receipts
            SET request_id = NULL, response_code = 404, response_body = '{"draftDeleted":true}'
            WHERE request_id = :requestId AND command_type IN ('CREATE_DRAFT', 'MIGRATE_DRAFT')
              AND completed_at IS NOT NULL
            """, nativeQuery = true)
    void tombstoneDraftReceipts(long requestId);
}
