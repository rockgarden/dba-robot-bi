package com.tencent.supersonic.chat.server.persistence;

import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;

import static org.junit.jupiter.api.Assertions.assertThrows;

public class VersionSchemaH2Test {

    @Test
    public void h2SchemaEnforcesSingleActiveAgentVersionAndUniqueVersions() throws Exception {
        String schema = Files.readString(
                Path.of("../../launchers/standalone/src/main/resources/db/schema-h2.sql"));
        try (Connection connection =
                DriverManager.getConnection("jdbc:h2:mem:agent_version_schema;DB_CLOSE_DELAY=-1");
                Statement statement = connection.createStatement()) {
            statement.execute(tableDdl(schema, "s2_agent_version"));
            statement.execute(tableDdl(schema, "s2_chat_app_config"));

            statement.executeUpdate("INSERT INTO s2_agent_version "
                    + "(agent_id, version, status, snapshot, remark, content_hash) "
                    + "VALUES (7, 1, 'snapshot', '{}', 'v1', 'hash1')");
            statement.executeUpdate("INSERT INTO s2_agent_version "
                    + "(agent_id, version, status, snapshot, remark, content_hash) "
                    + "VALUES (7, 2, 'snapshot', '{}', 'v2', 'hash2')");
            statement.executeUpdate("INSERT INTO s2_agent_version "
                    + "(agent_id, version, status, snapshot, remark, content_hash) "
                    + "VALUES (7, 3, 'active', '{}', 'v3', 'hash3')");

            // Duplicate (agent_id, version) rejected
            assertThrows(SQLException.class, () -> statement.executeUpdate(
                    "INSERT INTO s2_agent_version "
                            + "(agent_id, version, status, snapshot) VALUES (7, 3, 'snapshot', '{}')"));

            // Second active version for same agent rejected
            assertThrows(SQLException.class, () -> statement.executeUpdate(
                    "INSERT INTO s2_agent_version "
                            + "(agent_id, version, status, snapshot) VALUES (7, 4, 'active', '{}')"));
        }
    }

    private String tableDdl(String schema, String tableName) {
        int start = schema.indexOf("CREATE TABLE IF NOT EXISTS " + tableName);
        if (start < 0) {
            throw new IllegalStateException("Missing DDL for " + tableName);
        }
        int end = schema.indexOf("\n);", start);
        if (end < 0) {
            throw new IllegalStateException("Incomplete DDL for " + tableName);
        }
        return schema.substring(start, end + 3);
    }
}
