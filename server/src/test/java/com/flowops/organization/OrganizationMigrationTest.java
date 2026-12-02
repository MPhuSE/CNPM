package com.flowops.organization;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;

import static org.junit.jupiter.api.Assertions.assertTrue;

class OrganizationMigrationTest {
    @Test
    void v7UpgradeAdvancesIdentitySequencesWithoutDecreasingExistingValue() {
        try (PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine")
                .withDatabaseName("flowops_upgrade").withUsername("flowops").withPassword("flowops")) {
            postgres.start();
            var source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
            Flyway.configure().dataSource(source).locations("classpath:db/migration").target("7").load().migrate();
            JdbcTemplate jdbc = new JdbcTemplate(source);
            jdbc.execute("SELECT setval('users_id_seq', 5000, true)");
            Flyway.configure().dataSource(source).locations("classpath:db/migration").load().migrate();
            for (String table : new String[]{"roles", "departments", "users", "approval_groups"}) {
                long max = jdbc.queryForObject("SELECT MAX(id) FROM " + table, Long.class);
                long next = jdbc.queryForObject("SELECT nextval('" + table + "_id_seq')", Long.class);
                assertTrue(next > max, table + " sequence must pass seeded IDs");
                if ("users".equals(table)) assertTrue(next > 5000, "upgrade must not decrease an advanced sequence");
            }
        }
    }
}
