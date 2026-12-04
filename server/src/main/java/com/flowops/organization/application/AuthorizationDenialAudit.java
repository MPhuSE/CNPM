package com.flowops.organization.application;

import com.flowops.audit.infrastructure.persistence.AuditLogJpaEntity;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import jakarta.persistence.EntityManager;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;
// ghi audit độc lập khi bị từ chôi
/** Records contextual denials even when the caller's command transaction rolls back. */
@Component
public class AuthorizationDenialAudit {
    private final SpringDataAuditLogRepository logs;
    private final EntityManager entityManager;

    public AuthorizationDenialAudit(SpringDataAuditLogRepository logs, EntityManager entityManager) {
        this.logs = logs;
        this.entityManager = entityManager;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(long actorId, String entityType, String entityId,
                       ContextualAuthorizationPolicy.Operation operation, int responseStatus) {
        AuditLogJpaEntity log = new AuditLogJpaEntity();
        log.setEventKey(UUID.randomUUID());
        log.setActor(entityManager.getReference(UserJpaEntity.class, actorId));
        log.setAction("AUTHORIZATION_DENIED");
        log.setEntityType(entityType);
        log.setEntityId(entityId);
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes request)
            log.setIpAddress(request.getRequest().getRemoteAddr());
        log.setDetails("{\"operation\":\"" + operation.name() + "\",\"status\":" + responseStatus + "}");
        logs.saveAndFlush(log);
    }
}
