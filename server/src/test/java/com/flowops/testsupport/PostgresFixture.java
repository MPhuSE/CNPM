package com.flowops.testsupport;

import org.junit.jupiter.api.extension.AfterAllCallback;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.testcontainers.containers.PostgreSQLContainer;

import java.net.URI;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.UUID;

/** Uses Testcontainers by default or creates an isolated database on an explicitly configured PostgreSQL server. */
public final class PostgresFixture implements AfterAllCallback, AutoCloseable {
    private PostgreSQLContainer<?> container;
    private String controlUrl;
    private String database;
    private String jdbcUrl;
    private String username;
    private String password;

    public void register(DynamicPropertyRegistry registry) {
        start();
        registry.add("spring.datasource.url", this::jdbcUrl);
        registry.add("spring.datasource.username", this::username);
        registry.add("spring.datasource.password", this::password);
    }

    public void start() {
        if (jdbcUrl != null) return;
        String testUrl = System.getenv("FLOWOPS_TEST_POSTGRES_URL");
        if (testUrl == null || testUrl.isBlank()) {
            container = new PostgreSQLContainer<>("postgres:16-alpine");
            container.start();
            jdbcUrl = container.getJdbcUrl();
            username = container.getUsername();
            password = container.getPassword();
            return;
        }
        if (!testUrl.startsWith("jdbc:postgresql://")) {
            throw new IllegalArgumentException("FLOWOPS_TEST_POSTGRES_URL must be a PostgreSQL JDBC URL");
        }
        var uri = URI.create(testUrl.substring("jdbc:".length()));
        if (uri.getHost() == null || uri.getRawUserInfo() != null
                || uri.getRawPath() == null || uri.getRawPath().length() < 2 || uri.getRawFragment() != null) {
            throw new IllegalArgumentException("Specify a PostgreSQL host and control database");
        }
        controlUrl = testUrl;
        username = System.getenv("FLOWOPS_TEST_POSTGRES_USER");
        password = System.getenv("FLOWOPS_TEST_POSTGRES_PASSWORD");
        if (username == null || username.isBlank() || password == null) {
            throw new IllegalArgumentException("Set FLOWOPS_TEST_POSTGRES_USER and FLOWOPS_TEST_POSTGRES_PASSWORD");
        }
        var candidate = "flowops_it_" + UUID.randomUUID().toString().replace("-", "");
        execute("CREATE DATABASE " + candidate);
        database = candidate;
        jdbcUrl = "jdbc:postgresql://" + uri.getRawAuthority() + "/" + candidate
                + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery());
    }

    public String jdbcUrl() { return jdbcUrl; }
    public String username() { return username; }
    public String password() { return password; }

    private void execute(String sql) {
        try (var connection = DriverManager.getConnection(controlUrl, username, password);
             var statement = connection.createStatement()) {
            statement.execute(sql);
        } catch (SQLException error) {
            throw new IllegalStateException("Could not manage an isolated FlowOps test database", error);
        }
    }

    @Override
    public void afterAll(ExtensionContext context) {
        // Close after Spring's after-class callback has stopped the context and its scheduled jobs.
        context.getStore(ExtensionContext.Namespace.create(PostgresFixture.class, context.getRequiredTestClass()))
                .put(PostgresFixture.class, (ExtensionContext.Store.CloseableResource) this::close);
    }

    @Override
    public void close() {
        if (container != null) {
            container.stop();
            container = null;
        }
        if (database != null) {
            execute("DROP DATABASE " + database + " WITH (FORCE)");
            database = null;
        }
        jdbcUrl = null;
    }
}
