package com.flowops.workflowruntime;

import com.flowops.testsupport.PostgresFixture;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import static org.junit.jupiter.api.Assertions.assertEquals;

class WorkflowV11UpgradeTest {
    @Test
    void upgradesV11WithAnExistingRevisionAndCompletedStage() {
        try (var postgres = new PostgresFixture()) {
            postgres.start();
            var source = new DriverManagerDataSource(postgres.jdbcUrl(), postgres.username(), postgres.password());
            Flyway.configure().dataSource(source).target("11").load().migrate();
            var jdbc = new JdbcTemplate(source);
            long request = jdbc.queryForObject("""
                    INSERT INTO requests(workflow_version_id, requester_id, title, status)
                    VALUES (1, 3, 'V11 fixture', 'DRAFT') RETURNING id
                    """, Long.class);
            long revision = jdbc.queryForObject("""
                    INSERT INTO request_revisions(request_id, revision_no, form_data, restart_required, resume_step_id, submitted_by)
                    VALUES (?, 1, '{"amount":"1000"}', true, 1, 3) RETURNING id
                    """, Long.class, request);
            jdbc.update("""
                    INSERT INTO workflow_activations(request_id, revision_id, step_key, status, output)
                    VALUES (?, ?, 'MANAGER_APPROVAL', 'DONE', '{"output":{"status":"ok"}}')
                    """, request, revision);
            Flyway.configure().dataSource(source).load().migrate();
            assertEquals("1000", jdbc.queryForObject("SELECT form_data ->> 'amount' FROM request_revisions WHERE id = ?",
                    String.class, revision));
            assertEquals(1, jdbc.queryForObject("SELECT attempt_no FROM workflow_activations WHERE revision_id = ?",
                    Integer.class, revision));
            assertEquals("ok", jdbc.queryForObject("""
                    SELECT output -> 'output' ->> 'status' FROM workflow_activations WHERE revision_id = ?
                    """, String.class, revision));
        }
    }
}
