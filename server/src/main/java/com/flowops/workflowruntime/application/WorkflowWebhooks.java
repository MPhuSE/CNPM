package com.flowops.workflowruntime.application;

import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.shared.domain.BusinessRuleException;
import com.flowops.shared.domain.EntityNotFoundException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class WorkflowWebhooks {
    public enum EventType { REQUEST_APPROVAL_RECORDED, STAGE_COMPLETED, WORKFLOW_COMPLETED }
    public record Registration(@jakarta.validation.constraints.NotBlank @jakarta.validation.constraints.Size(max = 2048)
                               String endpoint, @jakarta.validation.constraints.NotEmpty Set<EventType> eventTypes) {}
    public record Created(String id, String secret) {}
    public record Endpoint(String id, String endpoint, List<String> eventTypes, boolean active) {}
    public record Attempt(UUID eventId, int number, String result, String status, Instant attemptedAt) {}
    private record Key(long webhook, UUID event) {}
    private record Message(String endpoint, String secret, String payload, int attempt) {}

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final OrganizationPolicyLock policy;
    private final com.flowops.organization.application.ContextualAuthorizationPolicy authorization;
    private final Set<String> allowedHosts;
    private final boolean enabled;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final SecureRandom random = new SecureRandom();

    public WorkflowWebhooks(JdbcTemplate jdbc, PlatformTransactionManager transactions, OrganizationPolicyLock policy,
            com.flowops.organization.application.ContextualAuthorizationPolicy authorization,
            @Value("${FLOWOPS_WEBHOOK_ENABLED:false}") boolean enabled,
            @Value("${FLOWOPS_WEBHOOK_ALLOWED_HOSTS:}") String hosts) {
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(transactions);
        this.policy = policy;
        this.authorization = authorization;
        this.enabled = enabled;
        this.allowedHosts = Arrays.stream(hosts.split(",")).map(String::strip)
                .filter(value -> !value.isBlank()).map(host -> host.toLowerCase(Locale.ROOT)).collect(Collectors.toSet());
    }

    @Transactional
    public Created register(Registration command, long actor) {
        policy.lockAndRequireAdmin(actor);
        URI endpoint = validate(command.endpoint());
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String secret = HexFormat.of().formatHex(bytes);
        String events = command.eventTypes().stream().map(Enum::name).sorted().collect(Collectors.joining(","));
        Long id = jdbc.queryForObject("""
                INSERT INTO workflow_webhooks(endpoint, signing_secret, event_types, created_by)
                VALUES (?, ?, string_to_array(?, ','), ?) RETURNING id
                """, Long.class, endpoint.toASCIIString(), secret, events, actor);
        return new Created(id.toString(), secret);
    }

    @Transactional(readOnly = true)
    public List<Endpoint> endpoints(long actor) {
        requireAdmin(actor);
        return jdbc.query("SELECT id, endpoint, event_types, active FROM workflow_webhooks ORDER BY id DESC",
                (rs, row) -> new Endpoint(rs.getString(1), rs.getString(2),
                        Arrays.asList((String[]) rs.getArray(3).getArray()), rs.getBoolean(4)));
    }

    @Transactional
    public void disable(long id, long actor) {
        policy.lockAndRequireAdmin(actor);
        if (jdbc.update("UPDATE workflow_webhooks SET active = false WHERE id = ?", id) == 0)
            throw new EntityNotFoundException("Webhook", id);
        jdbc.update("UPDATE workflow_webhook_deliveries SET status = 'CANCELLED' WHERE webhook_id = ? AND status = 'PENDING'", id);
    }

    @Transactional(readOnly = true)
    public List<Attempt> history(long id, long actor, int page) {
        requireAdmin(actor);
        return jdbc.query("""
                SELECT a.event_id, a.attempt_no, a.result, d.status, a.attempted_at FROM workflow_webhook_attempts a
                JOIN workflow_webhook_deliveries d USING (webhook_id, event_id)
                WHERE a.webhook_id = ? ORDER BY a.attempted_at DESC, a.event_id, a.attempt_no LIMIT 50 OFFSET ?
                """, (rs, row) -> new Attempt(rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3),
                rs.getString(4), rs.getTimestamp(5).toInstant()), id, Math.max(0, (long) page * 50));
    }

    @Scheduled(fixedDelayString = "${flowops.webhook.delay-ms:10000}")
    public void process() {
        if (!enabled) return;
        var ready = jdbc.query("""
                SELECT webhook_id, event_id FROM workflow_webhook_deliveries
                WHERE status = 'PENDING' AND next_attempt_at <= NOW() ORDER BY next_attempt_at LIMIT 25
                """, (rs, row) -> new Key(rs.getLong(1), rs.getObject(2, UUID.class)));
        ready.forEach(key -> tx.executeWithoutResult(status -> deliver(key)));
    }

    private void deliver(Key key) {
        var messages = jdbc.query("""
                SELECT w.endpoint, w.signing_secret, d.payload::text, d.attempts + 1
                FROM workflow_webhook_deliveries d JOIN workflow_webhooks w ON w.id = d.webhook_id
                WHERE d.webhook_id = ? AND d.event_id = ? AND d.status = 'PENDING'
                  AND d.next_attempt_at <= NOW() AND w.active
                FOR UPDATE OF d SKIP LOCKED
                """, (rs, row) -> new Message(rs.getString(1), rs.getString(2), rs.getString(3), rs.getInt(4)),
                key.webhook(), key.event());
        if (messages.isEmpty()) return;
        var message = messages.getFirst();
        String result = send(message, key.event());
        jdbc.update("INSERT INTO workflow_webhook_attempts(webhook_id, event_id, attempt_no, result) VALUES (?, ?, ?, ?)",
                key.webhook(), key.event(), message.attempt(), result);
        String status = "SENT".equals(result) ? "SENT" : message.attempt() >= 5 ? "FAILED" : "PENDING";
        jdbc.update("""
                UPDATE workflow_webhook_deliveries SET status = ?, attempts = ?, next_attempt_at = NOW() + ? * INTERVAL '1 minute'
                WHERE webhook_id = ? AND event_id = ?
                """, status, message.attempt(), 1 << (message.attempt() - 1), key.webhook(), key.event());
    }

    private String send(Message message, UUID eventId) {
        try {
            String timestamp = Long.toString(Instant.now().getEpochSecond());
            var request = HttpRequest.newBuilder(validate(message.endpoint())).timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/json")
                    .header("X-FlowOps-Event", eventId.toString()).header("X-FlowOps-Timestamp", timestamp)
                    .header("X-FlowOps-Signature", "sha256=" + signature(message.secret(), timestamp + "." + message.payload()))
                    .POST(HttpRequest.BodyPublishers.ofString(message.payload())).build();
            int result = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            return result >= 200 && result < 300 ? "SENT" : "HTTP_" + result;
        } catch (BusinessRuleException failure) {
            return failure.getCode();
        } catch (IOException failure) {
            return "ENDPOINT_UNAVAILABLE";
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return "INTERRUPTED";
        }
    }

    private URI validate(String value) {
        try {
            var endpoint = URI.create(value.strip());
            if ("https".equalsIgnoreCase(endpoint.getScheme()) && endpoint.getHost() != null
                    && endpoint.getUserInfo() == null && endpoint.getFragment() == null
                    && (endpoint.getPort() == -1 || endpoint.getPort() == 443)
                    && allowedHosts.contains(endpoint.getHost().toLowerCase(Locale.ROOT))) return endpoint;
        } catch (IllegalArgumentException ignored) {
            // Convert malformed URLs to the same validation response.
        }
        throw new BusinessRuleException("WEBHOOK_HOST_DENIED", "Chọn endpoint HTTPS thuộc danh sách cho phép");
    }

    static String signature(String secret, String payload) {
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(HexFormat.of().parseHex(secret), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Unable to sign webhook", e);
        }
    }

    private void requireAdmin(long actor) {
        if (!authorization.currentActor(actor).has(com.flowops.identity.domain.RoleCode.ROLE_ADMIN))
            throw new com.flowops.shared.domain.ForbiddenActionException("ACCESS_DENIED", "Admin access required");
    }
}
