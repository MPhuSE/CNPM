package com.flowops.notifications.infrastructure.persistence;

import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Repository
public class SlaReminderRepository {
    private static final String OPEN_OVERDUE = """
            t.status = 'PENDING' AND r.status = 'PENDING' AND t.due_at < :cutoff
            AND t.revision_id = r.current_revision_id
            AND (t.activation_id IS NOT NULL OR t.workflow_step_id = r.current_step_id)
            """;

    // The three assignment states are mutually exclusive. Membership and role gates match task access.
    private static final String RECIPIENTS = """
            SELECT u.id FROM (
                SELECT t.assignee_id AS user_id
                WHERE t.assignment_state = 'ASSIGNED' AND (
                    t.candidate_group_id IS NULL OR EXISTS (
                        SELECT 1 FROM approval_group_members m JOIN approval_groups g ON g.id = m.group_id
                        WHERE m.group_id = t.candidate_group_id AND m.user_id = t.assignee_id AND g.is_active
                    )
                )
                UNION ALL
                SELECT m.user_id FROM approval_group_members m JOIN approval_groups g ON g.id = m.group_id
                WHERE t.assignment_state = 'GROUP_OPEN' AND t.assignee_id IS NULL
                  AND m.group_id = t.candidate_group_id AND g.is_active
                UNION ALL
                SELECT ur.user_id FROM user_roles ur JOIN roles role ON role.id = ur.role_id
                WHERE t.assignment_state = 'NEEDS_ASSIGNMENT' AND role.code = 'ROLE_ADMIN'
            ) candidate JOIN users u ON u.id = candidate.user_id
            WHERE u.is_active AND (
                t.assignment_state = 'NEEDS_ASSIGNMENT'
                OR (u.id <> r.requester_id AND EXISTS (
                    SELECT 1 FROM user_roles ur JOIN roles role ON role.id = ur.role_id
                    WHERE ur.user_id = u.id AND role.code = 'ROLE_APPROVER'
                ))
            )
            """;

    private static final String NEXT_TASK = """
            SELECT t.id FROM tasks t JOIN requests r ON r.id = t.request_id
            WHERE %s AND t.id NOT IN (:attempted)
            AND EXISTS (
                SELECT 1 FROM LATERAL (%s) AS recipient
                WHERE NOT EXISTS (
                    SELECT 1 FROM notifications n WHERE n.task_id = t.id
                      AND n.user_id = recipient.id AND n.notification_type = 'TASK_OVERDUE'
                )
            )
            ORDER BY t.due_at, t.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED
            """.formatted(OPEN_OVERDUE, RECIPIENTS);

    private static final String LOCKED_RECIPIENTS = """
            SELECT recipient.id FROM tasks t JOIN requests r ON r.id = t.request_id
            CROSS JOIN LATERAL (%s) AS recipient
            WHERE t.id = :taskId AND %s ORDER BY recipient.id
            """.formatted(RECIPIENTS, OPEN_OVERDUE);

    private final NamedParameterJdbcTemplate jdbc;

    public SlaReminderRepository(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Long> lockNextRequestAndFindTask(Instant cutoff, List<Long> attempted) {
        return jdbc.queryForList(NEXT_TASK, Map.of("cutoff", Timestamp.from(cutoff), "attempted", attempted), Long.class)
                .stream().findFirst();
    }

    public List<Long> findCurrentRecipients(long taskId, Instant cutoff) {
        return jdbc.queryForList(LOCKED_RECIPIENTS, Map.of("taskId", taskId, "cutoff", Timestamp.from(cutoff)), Long.class);
    }
}
