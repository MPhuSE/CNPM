package com.flowops.notifications.application;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

@Component
@ConditionalOnProperty(name = "flowops.email.enabled", havingValue = "true")
public class EmailNotificationWorker {
    private record Delivery(String address, String subject, String content, int priorAttempts, boolean expired) {}
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;
    private final ObjectMapper mapper;
    private final URI endpoint;
    private final String token;
    private final String sender;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    public EmailNotificationWorker(JdbcTemplate jdbc, PlatformTransactionManager transactions, ObjectMapper mapper,
            @Value("${flowops.email.endpoint}") URI endpoint, @Value("${flowops.email.token}") String token,
            @Value("${flowops.email.from}") String sender) {
        if (endpoint == null || !"https".equalsIgnoreCase(endpoint.getScheme()) || endpoint.getHost() == null
                || token.isBlank() || sender.isBlank()) throw new IllegalArgumentException("Configure an HTTPS email gateway");
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(transactions);
        this.mapper = mapper;
        this.endpoint = endpoint;
        this.token = token;
        this.sender = sender;
    }

    @Scheduled(fixedDelayString = "${flowops.email.delay-ms:60000}")
    public void process() {
        var ready = jdbc.queryForList("""
                SELECT notification_id FROM email_notification_outbox WHERE status = 'PENDING' AND next_attempt_at <= NOW()
                ORDER BY next_attempt_at, notification_id LIMIT 25
                """, Long.class);
        for (long id : ready) transaction.executeWithoutResult(status -> deliver(id));
    }

    private void deliver(long id) {
        var found = jdbc.query("""
                SELECT CASE WHEN u.is_active THEN u.email END, n.title, COALESCE(n.message, ''), o.attempts,
                       o.created_at < NOW() - INTERVAL '23 hours'
                FROM email_notification_outbox o JOIN notifications n ON n.id = o.notification_id
                JOIN users u ON u.id = n.user_id
                WHERE o.notification_id = ? AND o.status = 'PENDING' AND o.next_attempt_at <= NOW()
                FOR UPDATE OF o SKIP LOCKED
                """, (rs, row) -> new Delivery(rs.getString(1), rs.getString(2), rs.getString(3), rs.getInt(4),
                rs.getBoolean(5)), id);
        if (found.isEmpty()) return;
        var delivery = found.getFirst();
        String result = delivery.expired() ? "EXPIRED" : delivery.address() == null ? "INACTIVE_RECIPIENT" : send(id, delivery);
        if ("SENT".equals(result) || delivery.expired() || delivery.address() == null || delivery.priorAttempts() >= 4) {
            jdbc.update("""
                    UPDATE email_notification_outbox SET status = ?, attempts = attempts + 1, last_error = ?
                    WHERE notification_id = ?
                    """, "SENT".equals(result) ? "SENT" : "FAILED", "SENT".equals(result) ? null : result, id);
        } else {
            jdbc.update("""
                    UPDATE email_notification_outbox SET attempts = attempts + 1, last_error = ?,
                    next_attempt_at = NOW() + ? * INTERVAL '1 minute' WHERE notification_id = ?
                    """, result, 1 << delivery.priorAttempts(), id);
        }
    }

    private String send(long id, Delivery delivery) {
        try {
            String body = mapper.writeValueAsString(Map.of("from", sender, "to", List.of(delivery.address()),
                    "subject", delivery.subject(), "text", delivery.content()));
            var request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(10))
                    .header("Authorization", "Bearer " + token)
                    .header("Content-Type", "application/json")
                    .header("Idempotency-Key", "flowops-notification-" + id)
                    .POST(HttpRequest.BodyPublishers.ofString(body)).build();
            int status = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            return status >= 200 && status < 300 ? "SENT" : "HTTP_" + status;
        } catch (IOException failure) {
            return "GATEWAY_UNAVAILABLE";
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return "INTERRUPTED";
        }
    }
}
