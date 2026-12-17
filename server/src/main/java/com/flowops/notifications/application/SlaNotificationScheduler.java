package com.flowops.notifications.application;

import com.flowops.approvals.infrastructure.persistence.SpringDataTaskRepository;
import com.flowops.identity.application.OrganizationPolicyLock;
import com.flowops.notifications.infrastructure.persistence.SlaReminderRepository;
import com.flowops.shared.application.ClockPort;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Component
@ConditionalOnProperty(name = "flowops.scheduler.sla-check-enabled", havingValue = "true", matchIfMissing = true)
public class SlaNotificationScheduler {
    private static final Logger log = LoggerFactory.getLogger(SlaNotificationScheduler.class);

    private final SpringDataTaskRepository tasks;
    private final SlaReminderRepository reminders;
    private final OverdueNotificationWriter writer;
    private final OrganizationPolicyLock policy;
    private final ClockPort clock;
    private final TransactionTemplate transaction;
    private final int maxAttempts;

    public SlaNotificationScheduler(SpringDataTaskRepository tasks, SlaReminderRepository reminders,
                                    OverdueNotificationWriter writer, OrganizationPolicyLock policy, ClockPort clock,
                                    PlatformTransactionManager transactionManager,
                                    @Value("${flowops.scheduler.sla-max-attempts-per-tick:100}") int maxAttempts) {
        if (maxAttempts < 1 || maxAttempts > 1000) {
            throw new IllegalArgumentException("flowops.scheduler.sla-max-attempts-per-tick must be between 1 and 1000");
        }
        this.tasks = tasks;
        this.reminders = reminders;
        this.writer = writer;
        this.policy = policy;
        this.clock = clock;
        this.transaction = new TransactionTemplate(transactionManager);
        this.transaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.maxAttempts = maxAttempts;
    }

    @Scheduled(cron = "${flowops.scheduler.cron:0 * * * * *}")
    public void checkOverdueTasks() {
        runTick();
    }

    public TickResult runTick() {
        Instant cutoff = clock.now();
        // IDs survive a rollback for this tick only. Database uniqueness is the durable checkpoint.
        var attempted = new ArrayList<>(List.of(0L));
        int successful = 0;
        int sent = 0;
        int deduplicated = 0;
        int errors = 0;
        for (int attempt = 0; attempt < maxAttempts; attempt++) {
            int before = attempted.size();
            try {
                var outcome = transaction.execute(status -> processNext(cutoff, attempted));
                if (outcome == null) break;
                successful++;
                sent += outcome.sent();
                deduplicated += outcome.deduplicated();
            } catch (RuntimeException failure) {
                errors++;
                if (before == attempted.size()) {
                    log.warn("SLA candidate selection failed ({})", failure.getClass().getSimpleName());
                    break;
                }
                log.warn("SLA reminder for task {} rolled back ({})", attempted.getLast(), failure.getClass().getSimpleName());
            }
        }
        int tried = attempted.size() - 1;
        if (tried > 0 || errors > 0) {
            log.info("SLA tick attempted={} successful={} notifications={} deduplicated={} errors={}",
                    tried, successful, sent, deduplicated, errors);
        }
        return new TickResult(tried, successful, sent, deduplicated, errors);
    }

    private Delivery processNext(Instant cutoff, List<Long> attempted) {
        policy.lockShared();
        var id = reminders.lockNextRequestAndFindTask(cutoff, attempted).orElse(null);
        if (id == null) return null;
        attempted.add(id);
        var task = tasks.lockById(id).orElseThrow();

        int sent = 0;
        int deduplicated = 0;
        for (long recipient : reminders.findCurrentRecipients(id, cutoff)) {
            if (writer.write(task, recipient)) sent++;
            else deduplicated++;
        }
        return new Delivery(sent, deduplicated);
    }

    private record Delivery(int sent, int deduplicated) {}
    public record TickResult(int attempted, int successful, int sent, int deduplicated, int errors) {}
}
