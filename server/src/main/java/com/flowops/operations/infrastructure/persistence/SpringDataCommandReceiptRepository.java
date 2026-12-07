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
            INSERT INTO command_receipts (actor_id, command_type, client_key, payload_hash, request_id)
            VALUES (:actorId, :commandType, :clientKey, :payloadHash, :requestId)
            ON CONFLICT (actor_id, command_type, client_key) DO NOTHING
            """, nativeQuery = true)
    int reserve(Long actorId, String commandType, UUID clientKey, String payloadHash, Long requestId);
}
