package com.tencent.supersonic.headless.core.adaptor.db;

import com.tencent.supersonic.headless.api.pojo.DBColumn;
import com.tencent.supersonic.headless.core.pojo.ConnectInfo;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

class H2AdaptorTest {

    private static final String URL =
            "jdbc:h2:mem:semantic_h2_adaptor_test;DATABASE_TO_UPPER=false;DB_CLOSE_DELAY=-1";
    private static final String USER = "sa";
    private static final String PASSWORD = "";

    private ConnectInfo connectInfo;
    private H2Adaptor adaptor;

    @BeforeEach
    void setUp() throws Exception {
        adaptor = new H2Adaptor();
        connectInfo = new ConnectInfo();
        connectInfo.setUrl(URL);
        connectInfo.setUserName(USER);
        connectInfo.setPassword(PASSWORD);
        try (Connection conn = DriverManager.getConnection(URL, USER, PASSWORD);
                Statement stmt = conn.createStatement()) {
            stmt.execute("DROP ALL OBJECTS");
            stmt.execute("CREATE TABLE `singer` ("
                    + "`imp_date` varchar(100), "
                    + "`singer_name` varchar(200), "
                    + "`downloads` bigint)");
            stmt.execute("COMMENT ON COLUMN `singer`.`singer_name` IS '歌手名称'");
            stmt.execute("INSERT INTO `singer` VALUES ('2025-01-01', '周杰伦', 100)");
            stmt.execute("CREATE SCHEMA IF NOT EXISTS custom_biz");
            stmt.execute("CREATE TABLE custom_biz.album (id bigint)");
        }
    }

    @AfterEach
    void tearDown() throws Exception {
        try (Connection conn = DriverManager.getConnection(URL, USER, PASSWORD);
                Statement stmt = conn.createStatement()) {
            stmt.execute("DROP ALL OBJECTS");
        }
    }

    @Test
    void getDBsReturnsSchemasWithoutCatalogOrInformationSchema() throws Exception {
        List<String> dbs = adaptor.getDBs(connectInfo, null);
        Assertions.assertTrue(dbs.contains("PUBLIC"), "Expected PUBLIC schema in " + dbs);
        Assertions.assertTrue(dbs.contains("custom_biz"), "Expected custom_biz schema in " + dbs);
        Assertions.assertFalse(dbs.contains("INFORMATION_SCHEMA"),
                "INFORMATION_SCHEMA should be filtered out: " + dbs);
        Assertions.assertFalse(dbs.contains("semantic_h2_adaptor_test"),
                "H2 catalog name must not be mixed into dbName list: " + dbs);
    }

    @Test
    void getTablesAndColumnsWorkForSchemaAndSupportExecutableTableQuery() throws Exception {
        List<String> publicTables = adaptor.getTables(connectInfo, null, "PUBLIC");
        Assertions.assertTrue(publicTables.contains("singer"),
                "Expected singer in PUBLIC tables: " + publicTables);
        Assertions.assertFalse(publicTables.contains("album"),
                "custom_biz.album should not appear under PUBLIC");

        // DatabaseServiceImpl passes catalog = db when catalog is empty
        List<DBColumn> columns = adaptor.getColumns(connectInfo, "PUBLIC", "PUBLIC", "singer");
        Map<String, DBColumn> byName = columns.stream()
                .collect(Collectors.toMap(DBColumn::getColumnName, c -> c));
        Assertions.assertEquals(3, byName.size());
        Assertions.assertEquals("歌手名称", byName.get("singer_name").getComment());

        // Verify the resulting tableQuery "PUBLIC.singer" is valid executable H2 SQL
        try (Connection conn = DriverManager.getConnection(URL, USER, PASSWORD);
                Statement stmt = conn.createStatement();
                ResultSet rs = stmt.executeQuery("SELECT * FROM PUBLIC.singer LIMIT 5")) {
            Assertions.assertTrue(rs.next());
            Assertions.assertEquals("周杰伦", rs.getString("singer_name"));
        }
    }

    @Test
    void legacyCatalogNameStillFallsBackInGetTablesAndGetColumns() throws Exception {
        List<String> legacyTables =
                adaptor.getTables(connectInfo, null, "semantic_h2_adaptor_test");
        Assertions.assertTrue(legacyTables.contains("singer"),
                "Legacy catalog fallback should still find singer: " + legacyTables);

        List<DBColumn> legacyColumns = adaptor.getColumns(
                connectInfo, "semantic_h2_adaptor_test", "semantic_h2_adaptor_test", "singer");
        Assertions.assertEquals(3, legacyColumns.size());
    }

    @Test
    void blankSchemaStillResolvesColumnsAndFiltersInformationSchema() throws Exception {
        try (Connection conn = DriverManager.getConnection(URL, USER, PASSWORD);
                Statement stmt = conn.createStatement()) {
            // Table colliding with INFORMATION_SCHEMA.USERS
            stmt.execute("CREATE TABLE USERS (user_id bigint, nick_name varchar(50))");
        }

        // Single-table sql_query passes catalog="" and db=""
        List<DBColumn> singerCols = adaptor.getColumns(connectInfo, "", "", "singer");
        Assertions.assertEquals(3, singerCols.size());

        List<String> allUserTables = adaptor.getTables(connectInfo, null, "");
        Assertions.assertTrue(allUserTables.contains("singer"));
        Assertions.assertTrue(allUserTables.contains("USERS"));
        Assertions.assertFalse(allUserTables.contains("TABLES"),
                "INFORMATION_SCHEMA tables should be excluded: " + allUserTables);

        // Columns for USERS via blank schema or legacy catalog must not mix in INFORMATION_SCHEMA.USERS
        List<DBColumn> userColsByBlankSchema = adaptor.getColumns(connectInfo, "", "", "USERS");
        Assertions.assertEquals(2, userColsByBlankSchema.size(),
                "Expected only PUBLIC.USERS columns, got: " + userColsByBlankSchema);

        List<DBColumn> userColsByCatalog = adaptor.getColumns(
                connectInfo, "semantic_h2_adaptor_test", "semantic_h2_adaptor_test", "USERS");
        Assertions.assertEquals(2, userColsByCatalog.size(),
                "Expected only PUBLIC.USERS columns on catalog fallback, got: "
                        + userColsByCatalog);
    }
}
