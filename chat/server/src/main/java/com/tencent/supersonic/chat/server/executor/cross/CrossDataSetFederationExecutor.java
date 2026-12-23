package com.tencent.supersonic.chat.server.executor.cross;

import com.tencent.supersonic.chat.api.pojo.response.QueryResult;
import com.tencent.supersonic.chat.server.util.ResultFormatter;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.QueryColumn;
import com.tencent.supersonic.common.pojo.enums.EngineType;
import com.tencent.supersonic.common.trace.PipelineTrace;
import com.tencent.supersonic.headless.api.pojo.CrossDataSetSynthesisSpec;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SemanticParseInfo;
import com.tencent.supersonic.headless.api.pojo.SqlInfo;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.api.pojo.response.QueryState;
import com.tencent.supersonic.headless.api.pojo.response.SemanticQueryResp;
import com.tencent.supersonic.headless.chat.parser.ParserConfig;
import com.tencent.supersonic.headless.server.service.DatabaseService;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.collections.CollectionUtils;
import org.apache.commons.lang3.StringUtils;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Types;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Dual-path PostgreSQL-compatible cross-dataset federation executor:
 * <ul>
 *   <li>Path A ({@code PG_CTE_PUSHDOWN}): when all FETCH subqueries share one PostgreSQL
 *       {@code databaseId} and no dynamic value bridging is required, composes a single read-only
 *       PostgreSQL {@code WITH t_1 AS (...), t_2 AS (...) ...} query pushed directly to PG.</li>
 *   <li>Path B ({@code DUCKDB_MEMORY}): opens an isolated anonymous in-memory DuckDB connection
 *       (PostgreSQL {@code libpg_query} syntax kernel) locked down with
 *       {@code SET enable_external_access = false; SET memory_limit = '128MB'; SET threads = 2;},
 *       loads aligned tables with {@code "_join_key"}, EXPLAIN-validates with up to 1 retry, and
 *       executes the federated query. Zero H2 dependency.</li>
 * </ul>
 */
@Slf4j
public class CrossDataSetFederationExecutor {

    public static final String JOIN_KEY_COLUMN = "_join_key";
    public static final int DEFAULT_MAX_FETCH_ROWS = 5_000;
    private static final int SAMPLE_ROWS_FOR_PROMPT = 3;

    private static final Pattern TRAILING_UNORDERED_LIMIT_PATTERN =
            Pattern.compile("(?is)\\s+limit\\s+\\d+\\s*$");
    private static final Pattern ORDER_BY_PATTERN =
            Pattern.compile("(?is)\\border\\s+by\\b");
    private static final Pattern LEADING_WITH_PATTERN =
            Pattern.compile("(?is)^\\s*with\\s+");

    private final CrossDataSetEntityBridge entityBridge;
    private final CrossDataSetGrainValidator grainValidator;
    private final CrossDataSetSqlGenerator sqlGenerator;

    public CrossDataSetFederationExecutor() {
        this(new CrossDataSetEntityBridge(), new CrossDataSetGrainValidator(),
                new CrossDataSetSqlGenerator());
    }

    public CrossDataSetFederationExecutor(CrossDataSetEntityBridge entityBridge,
            CrossDataSetGrainValidator grainValidator,
            CrossDataSetSqlGenerator sqlGenerator) {
        this.entityBridge = entityBridge;
        this.grainValidator = grainValidator;
        this.sqlGenerator = sqlGenerator;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class FetchTableBundle {
        private CrossDataSetSynthesisSpec.FetchTableSpec tableSpec;
        private QueryResult queryResult;
        private SchemaElement joinDimension;
        private DatabaseResp physicalDatabase;
        private String physicalSql;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SynthesisOutcome {
        private QueryResult queryResult;
        private String executionPath;
        private String synthesisSql;
        private String alignmentSummary;
        private String fanOutRiskWarning;
        private CrossDataSetEntityBridge.AlignmentResult alignmentResult;
        private CrossDataSetGrainValidator.GrainReport grainReport;
    }

    public SynthesisOutcome execute(Integer agentId, Long queryId,
            CrossDataSetSynthesisSpec spec,
            List<FetchTableBundle> bundles,
            ChatModelConfig chatModelConfig,
            DatabaseService databaseService,
            String executionMode,
            int maxFetchRows,
            int l2MaxCardinality) {
        if (spec == null || !spec.isEnabled() || CollectionUtils.isEmpty(bundles)
                || bundles.size() < 2) {
            throw new IllegalArgumentException("Cross-dataset synthesis requires at least 2 FETCH tables");
        }
        int effectiveMaxRows = maxFetchRows > 0 ? maxFetchRows : DEFAULT_MAX_FETCH_ROWS;

        // 1. Validate row limits & resolve each table's actual join-key column name in QueryResult
        List<String> resolvedJoinCols = new ArrayList<>(bundles.size());
        List<CrossDataSetEntityBridge.TableKeyInput> keyInputs = new ArrayList<>(bundles.size());
        for (FetchTableBundle bundle : bundles) {
            QueryResult qr = bundle.getQueryResult();
            if (qr == null || qr.getQueryState() != QueryState.SUCCESS) {
                throw new IllegalStateException("Upstream FETCH table "
                        + bundle.getTableSpec().getTableAlias() + " did not succeed");
            }
            List<Map<String, Object>> rows = qr.getQueryResults() == null
                    ? Collections.emptyList() : qr.getQueryResults();
            if (rows.size() > effectiveMaxRows) {
                throw new IllegalStateException("表 " + bundle.getTableSpec().getTableAlias()
                        + " 返回行数(" + rows.size() + ")超过跨库联算上限(" + effectiveMaxRows
                        + ")，请缩小筛选范围或提高聚合粒度");
            }
            String actualJoinCol = resolveActualJoinColumn(qr, bundle.getTableSpec().getJoinKey(),
                    bundle.getJoinDimension());
            if (StringUtils.isBlank(actualJoinCol)) {
                throw new IllegalStateException("无法在子查询结果 "
                        + bundle.getTableSpec().getTableAlias() + " 中定位对齐列: "
                        + bundle.getTableSpec().getJoinKey());
            }
            resolvedJoinCols.add(actualJoinCol);

            Set<String> distinctValues = new LinkedHashSet<>();
            for (Map<String, Object> row : rows) {
                Object val = row.get(actualJoinCol);
                if (val != null && StringUtils.isNotBlank(String.valueOf(val))) {
                    distinctValues.add(String.valueOf(val).trim());
                }
            }
            keyInputs.add(CrossDataSetEntityBridge.TableKeyInput.builder()
                    .tableAlias(bundle.getTableSpec().getTableAlias())
                    .dataSetId(bundle.getTableSpec().getDataSetId())
                    .joinKeyName(actualJoinCol)
                    .joinDimension(bundle.getJoinDimension())
                    .distinctValues(distinctValues)
                    .build());
        }

        // 2. Entity alignment (L1 deterministic -> L2 low-cardinality LLM confirmation)
        CrossDataSetEntityBridge.AlignmentResult alignment = PipelineTrace.span(
                "EXECUTING", "EntityBridge", "RULE",
                () -> entityBridge.align(agentId, spec.getEntityCategory(), keyInputs,
                        chatModelConfig, l2MaxCardinality));
        String alignmentSummary = alignment.buildSummaryText();

        // 3. Grain validation on normalized _join_key (0ms Chasm Trap guard)
        List<CrossDataSetGrainValidator.TableGrainStats> grainStats = new ArrayList<>();
        for (int i = 0; i < bundles.size(); i++) {
            FetchTableBundle bundle = bundles.get(i);
            String alias = bundle.getTableSpec().getTableAlias();
            String joinCol = resolvedJoinCols.get(i);
            Map<String, String> valueMap = alignment.getTableValueToCanonical()
                    .getOrDefault(alias, Collections.emptyMap());
            List<Map<String, Object>> rows = bundle.getQueryResult().getQueryResults() == null
                    ? Collections.emptyList() : bundle.getQueryResult().getQueryResults();
            Set<String> distinctKeys = new LinkedHashSet<>();
            for (Map<String, Object> row : rows) {
                String canon = resolveCanonicalKey(row.get(joinCol), valueMap);
                if (canon != null) {
                    distinctKeys.add(canon);
                }
            }
            grainStats.add(CrossDataSetGrainValidator.TableGrainStats.builder()
                    .tableAlias(alias)
                    .dataSetName(bundle.getTableSpec().getDataSetName())
                    .totalRows(rows.size())
                    .distinctJoinKeys(distinctKeys.size())
                    .build());
        }
        CrossDataSetGrainValidator.GrainReport grainReport = grainValidator.analyze(grainStats);

        // 4. Build table schemas + sample rows prompt block
        String tableSchemasPrompt = buildTableSchemasPrompt(bundles, resolvedJoinCols, alignment);
        Set<String> allowedAliases = new LinkedHashSet<>();
        for (FetchTableBundle b : bundles) {
            allowedAliases.add(b.getTableSpec().getTableAlias());
        }

        // 5. Choose execution path: PG native CTE pushdown vs sandboxed DuckDB (PG syntax)
        DatabaseResp sharedPgDb = resolveSharedPostgresDatabase(bundles);
        boolean hasNonExactBridge = alignment.getAlignedPairs().stream()
                .anyMatch(p -> !"EXACT".equals(p.getSource()));
        boolean preferPgCte = ParserConfig.CROSS_DATASET_MODE_PG_CTE_PUSHDOWN
                .equalsIgnoreCase(executionMode)
                && sharedPgDb != null && databaseService != null && !hasNonExactBridge;

        if (preferPgCte) {
            return executeViaPostgresCte(queryId, spec, bundles, resolvedJoinCols,
                    sharedPgDb, databaseService, tableSchemasPrompt, grainReport,
                    alignment, alignmentSummary, allowedAliases, chatModelConfig);
        }

        return executeViaSandboxedDuckDb(queryId, spec, bundles, resolvedJoinCols,
                tableSchemasPrompt, grainReport, alignment, alignmentSummary,
                allowedAliases, chatModelConfig);
    }

    private SynthesisOutcome executeViaPostgresCte(Long queryId,
            CrossDataSetSynthesisSpec spec,
            List<FetchTableBundle> bundles,
            List<String> resolvedJoinCols,
            DatabaseResp sharedPgDb,
            DatabaseService databaseService,
            String tableSchemasPrompt,
            CrossDataSetGrainValidator.GrainReport grainReport,
            CrossDataSetEntityBridge.AlignmentResult alignment,
            String alignmentSummary,
            Set<String> allowedAliases,
            ChatModelConfig chatModelConfig) {
        String synthesisSql = sqlGenerator.generateSql(spec.getSynthesisGoal(), tableSchemasPrompt,
                grainReport.getPromptHints(), alignmentSummary, null, chatModelConfig);
        CrossDataSetSqlGenerator.validateSynthesisSql(synthesisSql, allowedAliases);
        String fanOutWarning = grainValidator.detectUnsafeFanOutWarning(synthesisSql, grainReport);

        List<PgCteInput> cteInputs = new ArrayList<>();
        for (int i = 0; i < bundles.size(); i++) {
            cteInputs.add(new PgCteInput(
                    bundles.get(i).getTableSpec().getTableAlias(),
                    bundles.get(i).getPhysicalSql(),
                    resolvedJoinCols.get(i)));
        }
        String fullPgSql = buildPostgresCteSql(cteInputs, synthesisSql);
        com.tencent.supersonic.headless.core.utils.ReadOnlySqlValidator
                .validate(fullPgSql, "postgresql");

        SemanticQueryResp resp = databaseService.executeSql(fullPgSql, sharedPgDb);
        if (resp == null || StringUtils.isNotBlank(resp.getErrorMsg())) {
            throw new IllegalStateException("PostgreSQL CTE execution failed: "
                    + (resp == null ? "null response" : resp.getErrorMsg()));
        }
        QueryResult qr = buildQueryResult(queryId, fullPgSql, resp.getColumns(),
                resp.getResultList(), spec, alignmentSummary, fanOutWarning);
        return SynthesisOutcome.builder()
                .queryResult(qr)
                .executionPath("PG_CTE_PUSHDOWN")
                .synthesisSql(fullPgSql)
                .alignmentSummary(alignmentSummary)
                .fanOutRiskWarning(fanOutWarning)
                .alignmentResult(alignment)
                .grainReport(grainReport)
                .build();
    }

    private SynthesisOutcome executeViaSandboxedDuckDb(Long queryId,
            CrossDataSetSynthesisSpec spec,
            List<FetchTableBundle> bundles,
            List<String> resolvedJoinCols,
            String tableSchemasPrompt,
            CrossDataSetGrainValidator.GrainReport grainReport,
            CrossDataSetEntityBridge.AlignmentResult alignment,
            String alignmentSummary,
            Set<String> allowedAliases,
            ChatModelConfig chatModelConfig) {
        try (Connection conn = openSandboxedDuckDbConnection()) {
            // Load aligned tables into isolated in-memory DuckDB
            for (int i = 0; i < bundles.size(); i++) {
                FetchTableBundle bundle = bundles.get(i);
                String alias = bundle.getTableSpec().getTableAlias();
                String joinCol = resolvedJoinCols.get(i);
                Map<String, String> valueMap = alignment.getTableValueToCanonical()
                        .getOrDefault(alias, Collections.emptyMap());
                loadTableIntoDuckDb(conn, alias, bundle.getQueryResult(), joinCol, valueMap);
            }

            String synthesisSql = null;
            String lastError = null;
            for (int attempt = 1; attempt <= 2; attempt++) {
                synthesisSql = sqlGenerator.generateSql(spec.getSynthesisGoal(), tableSchemasPrompt,
                        grainReport.getPromptHints(), alignmentSummary, lastError, chatModelConfig);
                try {
                    CrossDataSetSqlGenerator.validateSynthesisSql(synthesisSql, allowedAliases);
                    explainInDuckDb(conn, synthesisSql);
                    lastError = null;
                    break;
                } catch (Exception ex) {
                    lastError = ex.getMessage();
                    log.warn("Cross-dataset synthesis SQL attempt #{} failed validation/EXPLAIN: {}",
                            attempt, lastError);
                    if (attempt == 2) {
                        throw new IllegalStateException(
                                "Cross-dataset synthesis SQL failed after retry: " + lastError, ex);
                    }
                }
            }

            String fanOutWarning = grainValidator.detectUnsafeFanOutWarning(synthesisSql, grainReport);
            List<QueryColumn> columns = new ArrayList<>();
            List<Map<String, Object>> resultRows = new ArrayList<>();
            try (Statement stmt = conn.createStatement();
                 ResultSet rs = stmt.executeQuery(synthesisSql)) {
                ResultSetMetaData meta = rs.getMetaData();
                int colCount = meta.getColumnCount();
                for (int c = 1; c <= colCount; c++) {
                    String label = meta.getColumnLabel(c);
                    int sqlType = meta.getColumnType(c);
                    QueryColumn qc = new QueryColumn();
                    qc.setName(label);
                    qc.setBizName(label);
                    qc.setType(meta.getColumnTypeName(c));
                    qc.setShowType(isNumericSqlType(sqlType) ? "NUMBER" : "CATEGORY");
                    columns.add(qc);
                }
                while (rs.next()) {
                    Map<String, Object> row = new LinkedHashMap<>();
                    for (int c = 1; c <= colCount; c++) {
                        Object val = rs.getObject(c);
                        if (val instanceof BigDecimal) {
                            val = ((BigDecimal) val).stripTrailingZeros();
                        }
                        row.put(columns.get(c - 1).getNameEn(), val);
                    }
                    resultRows.add(row);
                }
            }

            QueryResult qr = buildQueryResult(queryId, synthesisSql, columns, resultRows,
                    spec, alignmentSummary, fanOutWarning);
            return SynthesisOutcome.builder()
                    .queryResult(qr)
                    .executionPath("DUCKDB_MEMORY")
                    .synthesisSql(synthesisSql)
                    .alignmentSummary(alignmentSummary)
                    .fanOutRiskWarning(fanOutWarning)
                    .alignmentResult(alignment)
                    .grainReport(grainReport)
                    .build();
        } catch (SQLException e) {
            throw new IllegalStateException("Sandboxed DuckDB federation execution failed: "
                    + e.getMessage(), e);
        }
    }

    /**
     * Opens an anonymous in-memory DuckDB connection and immediately locks down external access
     * and resource bounds.
     */
    static Connection openSandboxedDuckDbConnection() throws SQLException {
        Connection conn = DriverManager.getConnection("jdbc:duckdb:");
        try (Statement stmt = conn.createStatement()) {
            stmt.execute("SET memory_limit = '128MB'");
            stmt.execute("SET threads = 2");
            stmt.execute("SET enable_external_access = false");
        } catch (SQLException e) {
            conn.close();
            throw e;
        }
        return conn;
    }

    private static void explainInDuckDb(Connection conn, String sql) throws SQLException {
        try (Statement stmt = conn.createStatement();
             ResultSet ignored = stmt.executeQuery("EXPLAIN " + sql)) {
            // Drain explain rows to guarantee full planning succeeds
            while (ignored.next()) {
                // no-op
            }
        }
    }

    private static void loadTableIntoDuckDb(Connection conn, String tableAlias,
            QueryResult queryResult, String actualJoinCol,
            Map<String, String> valueToCanonical) throws SQLException {
        List<QueryColumn> cols = queryResult.getQueryColumns();
        List<Map<String, Object>> rows = queryResult.getQueryResults() == null
                ? Collections.emptyList() : queryResult.getQueryResults();
        List<String> colNames = new ArrayList<>();
        List<String> colTypes = new ArrayList<>();

        if (CollectionUtils.isNotEmpty(cols)) {
            for (QueryColumn col : cols) {
                String key = StringUtils.firstNonBlank(col.getNameEn(), col.getBizName(), col.getName());
                if (StringUtils.isBlank(key) || JOIN_KEY_COLUMN.equals(key)) {
                    continue;
                }
                colNames.add(key);
                colTypes.add(inferDuckDbType(col, key, rows));
            }
        } else if (!rows.isEmpty()) {
            for (String key : rows.get(0).keySet()) {
                if (!JOIN_KEY_COLUMN.equals(key)) {
                    colNames.add(key);
                    colTypes.add(inferDuckDbType(null, key, rows));
                }
            }
        }

        StringBuilder ddl = new StringBuilder("CREATE TABLE ")
                .append(quoteIdent(tableAlias)).append(" (");
        ddl.append(quoteIdent(JOIN_KEY_COLUMN)).append(" VARCHAR");
        for (int i = 0; i < colNames.size(); i++) {
            ddl.append(", ").append(quoteIdent(colNames.get(i))).append(" ").append(colTypes.get(i));
        }
        ddl.append(")");
        try (Statement stmt = conn.createStatement()) {
            stmt.execute(ddl.toString());
        }

        if (rows.isEmpty()) {
            return;
        }

        StringBuilder insertSql = new StringBuilder("INSERT INTO ")
                .append(quoteIdent(tableAlias)).append(" VALUES (?");
        for (int i = 0; i < colNames.size(); i++) {
            insertSql.append(", ?");
        }
        insertSql.append(")");

        try (PreparedStatement ps = conn.prepareStatement(insertSql.toString())) {
            for (Map<String, Object> row : rows) {
                String canon = resolveCanonicalKey(row.get(actualJoinCol), valueToCanonical);
                ps.setString(1, canon);
                for (int i = 0; i < colNames.size(); i++) {
                    Object val = row.get(colNames.get(i));
                    bindParameter(ps, i + 2, val, colTypes.get(i));
                }
                ps.addBatch();
            }
            ps.executeBatch();
        }
    }

    private static void bindParameter(PreparedStatement ps, int idx, Object val, String duckType)
            throws SQLException {
        if (val == null) {
            ps.setNull(idx, "DOUBLE".equals(duckType) ? Types.DOUBLE
                    : "BIGINT".equals(duckType) ? Types.BIGINT : Types.VARCHAR);
            return;
        }
        if ("DOUBLE".equals(duckType)) {
            if (val instanceof Number) {
                ps.setDouble(idx, ((Number) val).doubleValue());
            } else {
                try {
                    ps.setDouble(idx, Double.parseDouble(String.valueOf(val).trim()));
                } catch (NumberFormatException e) {
                    ps.setNull(idx, Types.DOUBLE);
                }
            }
            return;
        }
        if ("BIGINT".equals(duckType)) {
            if (val instanceof Number) {
                ps.setLong(idx, ((Number) val).longValue());
            } else {
                try {
                    ps.setLong(idx, Long.parseLong(String.valueOf(val).trim()));
                } catch (NumberFormatException e) {
                    ps.setNull(idx, Types.BIGINT);
                }
            }
            return;
        }
        ps.setString(idx, String.valueOf(val));
    }

    private static String inferDuckDbType(QueryColumn col, String key,
            List<Map<String, Object>> rows) {
        // Inspect actual runtime values first (most reliable across H2/PG/MySQL JDBC drivers)
        boolean sawInteger = false;
        boolean sawDecimal = false;
        boolean sawString = false;
        for (Map<String, Object> row : rows) {
            Object val = row.get(key);
            if (val == null) {
                continue;
            }
            if (val instanceof Byte || val instanceof Short
                    || val instanceof Integer || val instanceof Long) {
                sawInteger = true;
            } else if (val instanceof Float || val instanceof Double || val instanceof BigDecimal) {
                sawDecimal = true;
            } else {
                String s = String.valueOf(val).trim();
                if (!s.isEmpty()) {
                    sawString = true;
                }
            }
        }
        if (sawString) {
            return "VARCHAR";
        }
        if (sawDecimal) {
            return "DOUBLE";
        }
        if (sawInteger) {
            return "BIGINT";
        }
        if (col != null && StringUtils.isNotBlank(col.getType())) {
            String t = col.getType().toUpperCase(Locale.ROOT);
            if (t.contains("DOUBLE") || t.contains("FLOAT") || t.contains("DECIMAL")
                    || t.contains("NUMERIC") || t.contains("REAL")) {
                return "DOUBLE";
            }
            if (t.contains("INT") || t.contains("LONG") || t.contains("BIGINT")) {
                return "BIGINT";
            }
        }
        return "VARCHAR";
    }

    private static QueryResult buildQueryResult(Long queryId, String sql,
            List<QueryColumn> columns, List<Map<String, Object>> rows,
            CrossDataSetSynthesisSpec spec, String alignmentSummary, String fanOutRiskWarning) {
        QueryResult qr = new QueryResult();
        qr.setQueryId(queryId);
        qr.setQueryMode("CROSS_DATASET_SYNTHESIS");
        qr.setQuerySql(sql);
        qr.setQueryColumns(columns);
        qr.setQueryResults(rows);
        qr.setQueryState(QueryState.SUCCESS);
        qr.setTextResult(ResultFormatter.transform2TextNew(columns, rows));

        SemanticParseInfo syntheticParse = new SemanticParseInfo();
        syntheticParse.setQueryMode("CROSS_DATASET_SYNTHESIS");
        SqlInfo sqlInfo = new SqlInfo();
        sqlInfo.setParsedS2SQL(sql);
        sqlInfo.setCorrectedS2SQL(sql);
        sqlInfo.setQuerySQL(sql);
        if (StringUtils.isNotBlank(fanOutRiskWarning)) {
            sqlInfo.setFanOutRiskWarning(fanOutRiskWarning);
        }
        syntheticParse.setSqlInfo(sqlInfo);
        Map<String, Object> props = new LinkedHashMap<>();
        if (StringUtils.isNotBlank(alignmentSummary)) {
            props.put("crossDataSetAlignmentSummary", alignmentSummary);
        }
        if (StringUtils.isNotBlank(fanOutRiskWarning)) {
            props.put("fanOutRiskWarning", fanOutRiskWarning);
        }
        props.put("originalQuestion", spec.getSynthesisGoal());
        syntheticParse.setProperties(props);
        qr.setChatContext(syntheticParse);
        return qr;
    }

    @Data
    @AllArgsConstructor
    static class PgCteInput {
        private String tableAlias;
        private String physicalSql;
        private String joinKeyColumn;
    }

    /**
     * Composes a single read-only PostgreSQL CTE query when all FETCH tables share one PG database.
     */
    static String buildPostgresCteSql(List<PgCteInput> cteInputs, String synthesisSql) {
        StringBuilder ctePrefix = new StringBuilder("WITH ");
        for (int i = 0; i < cteInputs.size(); i++) {
            PgCteInput input = cteInputs.get(i);
            String cleanedSubSql = stripUnorderedTrailingLimit(input.getPhysicalSql());
            if (i > 0) {
                ctePrefix.append(", ");
            }
            String rawAlias = input.getTableAlias() + "_raw";
            ctePrefix.append(quoteIdent(rawAlias)).append(" AS (")
                    .append(cleanedSubSql).append("), ")
                    .append(quoteIdent(input.getTableAlias())).append(" AS (SELECT CAST(")
                    .append(quoteIdent(input.getJoinKeyColumn())).append(" AS TEXT) AS ")
                    .append(quoteIdent(JOIN_KEY_COLUMN)).append(", * FROM ")
                    .append(quoteIdent(rawAlias)).append(")");
        }
        String trimmedSynth = synthesisSql.trim();
        Matcher withMatcher = LEADING_WITH_PATTERN.matcher(trimmedSynth);
        if (withMatcher.find()) {
            return ctePrefix.append(", ")
                    .append(trimmedSynth.substring(withMatcher.end())).toString();
        }
        return ctePrefix.append(" ").append(trimmedSynth).toString();
    }

    static String stripUnorderedTrailingLimit(String sql) {
        if (StringUtils.isBlank(sql)) {
            return "";
        }
        String trimmed = sql.trim();
        while (trimmed.endsWith(";")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1).trim();
        }
        if (ORDER_BY_PATTERN.matcher(trimmed).find()) {
            return trimmed;
        }
        return TRAILING_UNORDERED_LIMIT_PATTERN.matcher(trimmed).replaceFirst("").trim();
    }

    static DatabaseResp resolveSharedPostgresDatabase(List<FetchTableBundle> bundles) {
        DatabaseResp shared = null;
        for (FetchTableBundle b : bundles) {
            DatabaseResp db = b.getPhysicalDatabase();
            if (db == null || db.getId() == null || StringUtils.isBlank(b.getPhysicalSql())) {
                return null;
            }
            if (!EngineType.POSTGRESQL.getName().equalsIgnoreCase(db.getType())) {
                return null;
            }
            if (shared == null) {
                shared = db;
            } else if (!shared.getId().equals(db.getId())) {
                return null;
            }
        }
        return shared;
    }

    static String resolveActualJoinColumn(QueryResult qr, String joinKeyHint,
            SchemaElement joinDim) {
        List<QueryColumn> cols = qr.getQueryColumns();
        Set<String> candidates = new LinkedHashSet<>();
        if (StringUtils.isNotBlank(joinKeyHint)) {
            candidates.add(joinKeyHint.trim().toLowerCase(Locale.ROOT));
        }
        if (joinDim != null) {
            if (StringUtils.isNotBlank(joinDim.getName())) {
                candidates.add(joinDim.getName().trim().toLowerCase(Locale.ROOT));
            }
            if (StringUtils.isNotBlank(joinDim.getBizName())) {
                candidates.add(joinDim.getBizName().trim().toLowerCase(Locale.ROOT));
            }
            if (CollectionUtils.isNotEmpty(joinDim.getAlias())) {
                for (String a : joinDim.getAlias()) {
                    if (StringUtils.isNotBlank(a)) {
                        candidates.add(a.trim().toLowerCase(Locale.ROOT));
                    }
                }
            }
        }
        if (CollectionUtils.isNotEmpty(cols)) {
            for (QueryColumn col : cols) {
                String en = StringUtils.defaultString(col.getNameEn()).trim();
                String biz = StringUtils.defaultString(col.getBizName()).trim();
                String name = StringUtils.defaultString(col.getName()).trim();
                if (candidates.contains(en.toLowerCase(Locale.ROOT))
                        || candidates.contains(biz.toLowerCase(Locale.ROOT))
                        || candidates.contains(name.toLowerCase(Locale.ROOT))) {
                    return StringUtils.firstNonBlank(en, biz, name);
                }
            }
            // Fallback: first CATEGORY column
            for (QueryColumn col : cols) {
                if ("CATEGORY".equalsIgnoreCase(col.getShowType())) {
                    return StringUtils.firstNonBlank(col.getNameEn(), col.getBizName(), col.getName());
                }
            }
            QueryColumn first = cols.get(0);
            return StringUtils.firstNonBlank(first.getNameEn(), first.getBizName(), first.getName());
        }
        if (CollectionUtils.isNotEmpty(qr.getQueryResults())) {
            Map<String, Object> firstRow = qr.getQueryResults().get(0);
            for (String k : firstRow.keySet()) {
                if (candidates.contains(k.toLowerCase(Locale.ROOT))) {
                    return k;
                }
            }
            return firstRow.keySet().stream().findFirst().orElse(null);
        }
        return null;
    }

    private static String buildTableSchemasPrompt(List<FetchTableBundle> bundles,
            List<String> resolvedJoinCols,
            CrossDataSetEntityBridge.AlignmentResult alignment) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < bundles.size(); i++) {
            FetchTableBundle b = bundles.get(i);
            String alias = b.getTableSpec().getTableAlias();
            String joinCol = resolvedJoinCols.get(i);
            QueryResult qr = b.getQueryResult();
            List<QueryColumn> cols = qr.getQueryColumns();
            List<Map<String, Object>> rows = qr.getQueryResults() == null
                    ? Collections.emptyList() : qr.getQueryResults();
            Map<String, String> valueMap = alignment.getTableValueToCanonical()
                    .getOrDefault(alias, Collections.emptyMap());

            sb.append("表 ").append(alias).append("（来源数据集：")
                    .append(StringUtils.defaultString(b.getTableSpec().getDataSetName()))
                    .append("，子问题：").append(b.getTableSpec().getRewrittenQuestion())
                    .append("，共 ").append(rows.size()).append(" 行）：\n  列定义: \"_join_key\" VARCHAR");
            if (CollectionUtils.isNotEmpty(cols)) {
                for (QueryColumn c : cols) {
                    String colKey = StringUtils.firstNonBlank(c.getNameEn(), c.getBizName(), c.getName());
                    sb.append(", ").append(quoteIdent(colKey)).append(" ")
                            .append(inferDuckDbType(c, colKey, rows));
                    if (StringUtils.isNotBlank(c.getName()) && !c.getName().equals(colKey)) {
                        sb.append(" /* ").append(c.getName()).append(" */");
                    }
                    if (StringUtils.isNotBlank(c.getUnit())) {
                        sb.append(" [单位:").append(c.getUnit()).append("]");
                    }
                }
            }
            sb.append("\n  前 ").append(Math.min(SAMPLE_ROWS_FOR_PROMPT, rows.size())).append(" 行样本:\n");
            for (int r = 0; r < Math.min(SAMPLE_ROWS_FOR_PROMPT, rows.size()); r++) {
                Map<String, Object> sample = new LinkedHashMap<>();
                sample.put(JOIN_KEY_COLUMN, resolveCanonicalKey(rows.get(r).get(joinCol), valueMap));
                sample.putAll(rows.get(r));
                sb.append("    ").append(sample).append("\n");
            }
        }
        return sb.toString();
    }

    private static String resolveCanonicalKey(Object rawVal, Map<String, String> valueMap) {
        if (rawVal == null) {
            return null;
        }
        String str = String.valueOf(rawVal).trim();
        if (str.isEmpty()) {
            return null;
        }
        return valueMap.getOrDefault(str, str);
    }

    private static String quoteIdent(String ident) {
        return "\"" + ident.replace("\"", "\"\"") + "\"";
    }

    private static boolean isNumericSqlType(int sqlType) {
        switch (sqlType) {
            case Types.TINYINT:
            case Types.SMALLINT:
            case Types.INTEGER:
            case Types.BIGINT:
            case Types.FLOAT:
            case Types.REAL:
            case Types.DOUBLE:
            case Types.NUMERIC:
            case Types.DECIMAL:
                return true;
            default:
                return false;
        }
    }
}
