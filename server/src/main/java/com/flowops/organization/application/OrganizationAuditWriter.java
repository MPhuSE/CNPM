package com.flowops.organization.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.flowops.audit.infrastructure.persistence.AuditLogJpaEntity;
import com.flowops.audit.infrastructure.persistence.SpringDataAuditLogRepository;
import com.flowops.identity.infrastructure.persistence.UserJpaEntity;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.LinkedHashMap;
import java.util.UUID;

//Ghi audit trong transaction nghiệp vụ
@Component
public class OrganizationAuditWriter {
    public static Map<String, Object> change(Map<String, Object> before, Map<String, Object> after) {
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("before", before);
        details.put("after", after);
        return details;
    }
    private final SpringDataAuditLogRepository logs;
    private final ObjectMapper mapper;

    public OrganizationAuditWriter(SpringDataAuditLogRepository logs, ObjectMapper mapper) {
        this.logs = logs;
        this.mapper = mapper;
    }

    public void write(UserJpaEntity actor, String action, String type, Long id, Map<String, ?> details) {
        AuditLogJpaEntity log = new AuditLogJpaEntity();
        log.setEventKey(UUID.randomUUID());
        log.setActor(actor);
        log.setAction(action);
        log.setEntityType(type);
        log.setEntityId(String.valueOf(id));
        try { log.setDetails(mapper.writeValueAsString(details)); }
        catch (JsonProcessingException ex) { throw new IllegalStateException("Cannot serialize organization audit", ex); }
        logs.save(log);
    }
}
