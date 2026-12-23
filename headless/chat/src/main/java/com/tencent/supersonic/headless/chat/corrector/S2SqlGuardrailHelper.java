package com.tencent.supersonic.headless.chat.corrector;

import com.fasterxml.jackson.databind.JsonNode;
import com.tencent.supersonic.common.jsqlparser.SqlSelectHelper;
import com.tencent.supersonic.common.pojo.Constants;
import com.tencent.supersonic.common.pojo.enums.DataFormatTypeEnum;
import com.tencent.supersonic.common.util.JsonUtil;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaElementMatch;
import com.tencent.supersonic.headless.api.pojo.SchemaElementType;
import com.tencent.supersonic.headless.api.pojo.SchemaItem;
import com.tencent.supersonic.headless.api.pojo.SemanticParseInfo;
import dev.ai4j.openai4j.OpenAiHttpException;
import net.sf.jsqlparser.expression.AnalyticExpression;
import net.sf.jsqlparser.expression.Expression;
import net.sf.jsqlparser.expression.ExpressionVisitorAdapter;
import net.sf.jsqlparser.expression.Function;
import net.sf.jsqlparser.parser.CCJSqlParserUtil;
import net.sf.jsqlparser.schema.Column;
import net.sf.jsqlparser.schema.Table;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.select.FromItem;
import net.sf.jsqlparser.statement.select.Join;
import net.sf.jsqlparser.statement.select.OrderByElement;
import net.sf.jsqlparser.statement.select.ParenthesedSelect;
import net.sf.jsqlparser.statement.select.PlainSelect;
import net.sf.jsqlparser.statement.select.Select;
import net.sf.jsqlparser.statement.select.SelectItem;
import net.sf.jsqlparser.statement.select.SetOperationList;
import net.sf.jsqlparser.statement.select.WithItem;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

import java.io.InterruptedIOException;
import java.net.ConnectException;
import java.net.NoRouteToHostException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Shared stateless S2SQL cleaning, guardrail validation, and schema formatting helpers reused by
 * both parse-phase {@link LLMSqlCorrector} and execute-phase feedback correction.
 */
public final class S2SqlGuardrailHelper {

    public static final Pattern THINK_BLOCK_PATTERN =
            Pattern.compile("(?is)<think>.*?</think>");
    public static final Pattern CODE_FENCE_PATTERN =
            Pattern.compile("(?is)```(?:json|sql)?\\s*(.*?)\\s*```");
    private static final Pattern TOLERANT_SQL_FIELD_PATTERN =
            Pattern.compile("(?is)\"sql\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");
    private static final Set<String> AGGREGATE_FUNCTIONS = Set.of(
            "sum", "count", "avg", "min", "max", "count_distinct",
            "stddev", "stddev_pop", "stddev_samp", "variance", "var_pop", "var_samp",
            "group_concat", "string_agg", "array_agg", "listagg");

    private S2SqlGuardrailHelper() {
    }

    public static String cleanCandidateSql(String rawSql) {
        if (StringUtils.isBlank(rawSql)) {
            return "";
        }
        String withoutThink = THINK_BLOCK_PATTERN.matcher(rawSql).replaceAll("").trim();
        if (StringUtils.isBlank(withoutThink)) {
            return "";
        }
        Matcher fenceMatcher = CODE_FENCE_PATTERN.matcher(withoutThink);
        while (fenceMatcher.find()) {
            String block = fenceMatcher.group(1).trim();
            String upper = block.toUpperCase();
            if (upper.startsWith("SELECT") || upper.startsWith("WITH")) {
                return stripTrailingSemicolon(block);
            }
        }
        return stripTrailingSemicolon(stripSqlCodeFence(withoutThink));
    }

    public static String extractCandidateSqlFromRawText(String text) {
        if (StringUtils.isBlank(text)) {
            return null;
        }
        String cleaned = THINK_BLOCK_PATTERN.matcher(text).replaceAll("").trim();
        if (StringUtils.isBlank(cleaned)) {
            return null;
        }
        Matcher fenceMatcher = CODE_FENCE_PATTERN.matcher(cleaned);
        while (fenceMatcher.find()) {
            String block = fenceMatcher.group(1).trim();
            String upper = block.toUpperCase();
            if (upper.startsWith("SELECT") || upper.startsWith("WITH")) {
                return stripTrailingSemicolon(block);
            }
        }
        String trimmed = stripSqlCodeFence(cleaned);
        String upper = trimmed.toUpperCase();
        if (upper.startsWith("SELECT") || upper.startsWith("WITH")) {
            return stripTrailingSemicolon(trimmed);
        }
        return null;
    }

    public static boolean isAbstentionResponse(String rawText) {
        if (StringUtils.isBlank(rawText)) {
            return true;
        }
        String cleaned = THINK_BLOCK_PATTERN.matcher(rawText).replaceAll("").trim();
        cleaned = stripSqlCodeFence(cleaned).replaceAll("^[\"'`*]+|[\"'`*]+$", "").trim();
        return StringUtils.isBlank(cleaned)
                || "NONE".equalsIgnoreCase(cleaned)
                || "N/A".equalsIgnoreCase(cleaned)
                || "NULL".equalsIgnoreCase(cleaned)
                || "NO_CHANGE".equalsIgnoreCase(cleaned)
                || "NO CHANGE".equalsIgnoreCase(cleaned)
                || "无".equals(cleaned);
    }

    public static boolean isNonRetryableLlmFailure(Throwable throwable) {
        Set<Throwable> visited = Collections.newSetFromMap(new IdentityHashMap<>());
        Throwable current = throwable;
        while (current != null && visited.add(current)) {
            if (current instanceof SocketTimeoutException
                    || current instanceof InterruptedIOException
                    || current instanceof ConnectException
                    || current instanceof UnknownHostException
                    || current instanceof NoRouteToHostException) {
                return true;
            }
            if (current instanceof OpenAiHttpException httpEx) {
                int code = httpEx.code();
                if (code == 401 || code == 403 || code == 404) {
                    return true;
                }
            }
            current = current.getCause();
        }
        return false;
    }

    public static String extractSqlFromTolerantJsonOrText(String rawText) {
        if (StringUtils.isBlank(rawText) || isAbstentionResponse(rawText)) {
            return null;
        }
        String cleaned = THINK_BLOCK_PATTERN.matcher(rawText).replaceAll("").trim();
        if (StringUtils.isBlank(cleaned)) {
            return null;
        }
        String working = cleaned;
        Matcher fenceMatcher = CODE_FENCE_PATTERN.matcher(cleaned);
        while (fenceMatcher.find()) {
            String block = fenceMatcher.group(1).trim();
            String upperBlock = block.toUpperCase(Locale.ROOT);
            if (block.startsWith("{") || block.startsWith("[")
                    || upperBlock.startsWith("SELECT") || upperBlock.startsWith("WITH")) {
                working = block;
                break;
            }
        }
        if (working.startsWith("```")) {
            working = stripSqlCodeFence(working);
        }

        // 1. Standard JSON object or JSON array first element [{...}]
        String extracted = extractSqlFromJsonNode(working);
        if (extracted != null) {
            return extracted;
        }

        // 2. Balanced brace scanning for JSON substrings containing "sql"
        List<String> balancedObjects = extractBalancedJsonObjects(working);
        if (balancedObjects.isEmpty() && !working.equals(cleaned)) {
            balancedObjects = extractBalancedJsonObjects(cleaned);
        }
        for (int i = balancedObjects.size() - 1; i >= 0; i--) {
            String obj = balancedObjects.get(i);
            if (obj.toLowerCase(Locale.ROOT).contains("\"sql\"")) {
                extracted = extractSqlFromJsonNode(obj);
                if (extracted != null) {
                    return extracted;
                }
            }
        }

        // 3. Tolerant regex extraction for dirty/truncated JSON (e.g. unescaped quotes/newlines in thought)
        extracted = extractSqlByTolerantRegex(working);
        if (extracted != null) {
            return extracted;
        }
        if (!working.equals(cleaned)) {
            extracted = extractSqlByTolerantRegex(cleaned);
            if (extracted != null) {
                return extracted;
            }
        }

        // 4. Fallback to bare SQL extraction
        String bareCandidate = extractCandidateSqlFromRawText(working);
        extracted = validateAndCleanExtractedSql(bareCandidate);
        if (extracted != null) {
            return extracted;
        }
        return validateAndCleanExtractedSql(extractCandidateSqlFromRawText(rawText));
    }

    /**
     * Validate that the SQL parses cleanly and is strictly a read-only SELECT statement.
     */
    public static boolean isReadOnlySelect(String sql) {
        if (StringUtils.isBlank(sql)) {
            return false;
        }
        try {
            Statement statement = CCJSqlParserUtil.parse(sql);
            return statement instanceof Select;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Whitespace-normalized case-insensitive SQL equivalence check.
     * Preferred over SqlValidHelper.equals because SqlValidHelper.equals ignores LIMIT, GROUP BY,
     * ORDER BY direction, and CTE structure.
     */
    public static boolean isEquivalentSql(String sqlA, String sqlB) {
        if (StringUtils.isBlank(sqlA) && StringUtils.isBlank(sqlB)) {
            return true;
        }
        if (StringUtils.isBlank(sqlA) || StringUtils.isBlank(sqlB)) {
            return false;
        }
        String normA = StringUtils.normalizeSpace(stripTrailingSemicolon(sqlA));
        String normB = StringUtils.normalizeSpace(stripTrailingSemicolon(sqlB));
        return normA.equalsIgnoreCase(normB);
    }

    public static Set<String> collectValidTables(SemanticParseInfo semanticParseInfo,
            String originalSql) {
        Set<String> validTables = new HashSet<>();
        if (semanticParseInfo != null) {
            if (semanticParseInfo.getDataSet() != null) {
                if (StringUtils.isNotBlank(semanticParseInfo.getDataSet().getName())) {
                    validTables.add(cleanTableName(semanticParseInfo.getDataSet().getName()));
                }
                if (StringUtils.isNotBlank(semanticParseInfo.getDataSet().getBizName())) {
                    validTables.add(cleanTableName(semanticParseInfo.getDataSet().getBizName()));
                }
            }
            if (semanticParseInfo.getDataSetId() != null) {
                validTables.add(
                        cleanTableName(Constants.TABLE_PREFIX + semanticParseInfo.getDataSetId()));
                validTables.add(cleanTableName("tb_" + semanticParseInfo.getDataSetId()));
                validTables.add(cleanTableName("t_" + semanticParseInfo.getDataSetId()));
            }
        }
        if (StringUtils.isNotBlank(originalSql)) {
            try {
                Set<String> origTables = SqlSelectHelper.getAllTableNames(originalSql);
                for (String origTable : origTables) {
                    if (StringUtils.isNotBlank(origTable)) {
                        validTables.add(cleanTableName(origTable));
                    }
                }
            } catch (Exception ignored) {
                try {
                    String origTable = SqlSelectHelper.getTableName(originalSql);
                    if (StringUtils.isNotBlank(origTable)) {
                        validTables.add(cleanTableName(origTable));
                    }
                } catch (Exception ignoredAgain) {
                    // original SQL could not be parsed for table extraction
                }
            }
        }
        return validTables;
    }

    public static String buildFallbackSchema(SemanticParseInfo semanticParseInfo,
            DataSetSchema dsSchema) {
        if (dsSchema == null) {
            if (semanticParseInfo != null && semanticParseInfo.getDataSet() != null
                    && StringUtils.isNotBlank(semanticParseInfo.getDataSet().getName())) {
                return "Table=[" + semanticParseInfo.getDataSet().getName() + "]";
            }
            return "";
        }
        String tableName = semanticParseInfo != null && semanticParseInfo.getDataSet() != null
                && StringUtils.isNotBlank(semanticParseInfo.getDataSet().getName())
                ? semanticParseInfo.getDataSet().getName()
                : (dsSchema.getDataSet() != null
                        && StringUtils.isNotBlank(dsSchema.getDataSet().getName())
                        ? dsSchema.getDataSet().getName()
                        : String.valueOf(dsSchema.getDataSetId()));

        StringBuilder sb = new StringBuilder();
        sb.append("Table=[").append(tableName).append("]");
        if (dsSchema.getDataSet() != null
                && StringUtils.isNotBlank(dsSchema.getDataSet().getDescription())) {
            sb.append(", TableDescription=[")
                    .append(dsSchema.getDataSet().getDescription().trim()).append("]");
        }
        if (dsSchema.getPartitionDimension() != null
                && StringUtils.isNotBlank(dsSchema.getPartitionDimension().getName())) {
            sb.append(", PartitionTimeField=[").append(dsSchema.getPartitionDimension().getName());
            if (StringUtils.isNotBlank(dsSchema.getPartitionTimeFormat())) {
                sb.append(" FORMAT '").append(dsSchema.getPartitionTimeFormat()).append("'");
            }
            sb.append("]");
        }

        List<String> metrics = new ArrayList<>();
        if (dsSchema.getMetrics() != null) {
            for (SchemaElement metric : dsSchema.getMetrics()) {
                if (metric == null || StringUtils.isBlank(metric.getName())) {
                    continue;
                }
                StringBuilder m = new StringBuilder("<").append(metric.getName());
                if (!CollectionUtils.isEmpty(metric.getAlias())) {
                    m.append(" ALIAS '").append(String.join(",", metric.getAlias())).append("'");
                }
                if (StringUtils.isNotBlank(metric.getDataFormatType())
                        && (DataFormatTypeEnum.DECIMAL.getName()
                                .equalsIgnoreCase(metric.getDataFormatType())
                                || DataFormatTypeEnum.PERCENT.getName()
                                        .equalsIgnoreCase(metric.getDataFormatType()))) {
                    m.append(" FORMAT '").append(metric.getDataFormatType()).append("'");
                }
                if (StringUtils.isNotBlank(metric.getDescription())) {
                    m.append(" COMMENT '").append(metric.getDescription()).append("'");
                }
                if (StringUtils.isNotBlank(metric.getDefaultAgg())) {
                    m.append(" AGGREGATE '").append(metric.getDefaultAgg().toUpperCase())
                            .append("'");
                }
                m.append(">");
                metrics.add(m.toString());
            }
        }
        sb.append(", Metrics=[").append(String.join(",", metrics)).append("]");

        List<String> dimensions = new ArrayList<>();
        if (dsSchema.getDimensions() != null) {
            for (SchemaElement dim : dsSchema.getDimensions()) {
                if (dim == null || StringUtils.isBlank(dim.getName())) {
                    continue;
                }
                StringBuilder d = new StringBuilder("<").append(dim.getName());
                if (!CollectionUtils.isEmpty(dim.getAlias())) {
                    d.append(" ALIAS '").append(String.join(";", dim.getAlias())).append("'");
                }
                if (StringUtils.isNotBlank(dim.getTimeFormat())) {
                    d.append(" FORMAT '").append(dim.getTimeFormat()).append("'");
                }
                if (StringUtils.isNotBlank(dim.getDescription())) {
                    d.append(" COMMENT '").append(dim.getDescription()).append("'");
                }
                d.append(">");
                dimensions.add(d.toString());
            }
        }
        sb.append(", Dimensions=[").append(String.join(",", dimensions)).append("]");

        Set<String> values = new LinkedHashSet<>();
        if (semanticParseInfo != null
                && !CollectionUtils.isEmpty(semanticParseInfo.getElementMatches())) {
            for (SchemaElementMatch match : semanticParseInfo.getElementMatches()) {
                if (match == null || match.getElement() == null
                        || (!SchemaElementType.VALUE.equals(match.getElement().getType())
                                && !SchemaElementType.ID.equals(match.getElement().getType()))) {
                    continue;
                }
                String fieldName = match.getElement().getName();
                String fieldValue = match.getWord();
                if (StringUtils.isNotBlank(fieldName) && StringUtils.isNotBlank(fieldValue)) {
                    values.add(String.format("<%s='%s'>", fieldName, fieldValue));
                }
            }
        }
        sb.append(", Values=[").append(String.join(",", values)).append("]");
        return sb.toString();
    }

    public static Set<String> findSemanticViolations(String sql, DataSetSchema dsSchema,
            Set<String> validTables) {
        Set<String> violations = new LinkedHashSet<>();
        if (StringUtils.isBlank(sql)) {
            return violations;
        }
        Statement statement;
        try {
            statement = CCJSqlParserUtil.parse(sql);
        } catch (Exception e) {
            return violations;
        }
        Select rootSelect = null;
        if (statement instanceof ParenthesedSelect) {
            rootSelect = ((ParenthesedSelect) statement).getSelect();
        } else if (statement instanceof Select) {
            rootSelect = (Select) statement;
        }
        if (rootSelect == null) {
            return violations;
        }

        Set<String> pureMetricNames = collectPureMetricNames(dsSchema);
        List<PlainSelect> plainSelects = new ArrayList<>();
        Set<String> cteNames = new HashSet<>();
        collectPlainSelectsAndCtes(rootSelect, plainSelects, cteNames);

        for (PlainSelect plainSelect : plainSelects) {
            if (plainSelect == null) {
                continue;
            }
            boolean queriesDatasetTable =
                    directlyQueriesDatasetTable(plainSelect, cteNames, validTables);

            if (plainSelect.getWhere() != null) {
                plainSelect.getWhere().accept(new ExpressionVisitorAdapter() {
                    @Override
                    public void visit(Function function) {
                        String fn = function.getName() == null
                                ? "" : function.getName().trim().toLowerCase();
                        if (AGGREGATE_FUNCTIONS.contains(fn)) {
                            violations.add("AGG_IN_WHERE:" + fn.toUpperCase());
                            return;
                        }
                        super.visit(function);
                    }

                    @Override
                    public void visit(AnalyticExpression expr) {
                        violations.add("WINDOW_IN_WHERE");
                    }

                    @Override
                    public void visit(Column column) {
                        if (!queriesDatasetTable || pureMetricNames.isEmpty()) {
                            return;
                        }
                        String colNorm = SqlSelectHelper.normalizeIdentifier(
                                column.getColumnName());
                        if (StringUtils.isNotBlank(colNorm)
                                && pureMetricNames.contains(cleanTableName(colNorm))) {
                            violations.add("METRIC_IN_WHERE:" + colNorm);
                        }
                    }

                    @Override
                    public void visit(ParenthesedSelect subSelect) {
                        // Do not descend into subqueries.
                    }

                    @Override
                    public void visit(Select subSelect) {
                        // Do not descend into subqueries.
                    }
                });
            }

            if (plainSelect.getGroupBy() != null
                    && plainSelect.getGroupBy().getGroupByExpressionList() != null) {
                List<?> groupByExprs =
                        plainSelect.getGroupBy().getGroupByExpressionList().getExpressions();
                if (!CollectionUtils.isEmpty(groupByExprs)) {
                    for (Object obj : groupByExprs) {
                        if (!(obj instanceof Expression expr)) {
                            continue;
                        }
                        expr.accept(new ExpressionVisitorAdapter() {
                            @Override
                            public void visit(Function function) {
                                String fn = function.getName() == null
                                        ? "" : function.getName().trim().toLowerCase();
                                if (AGGREGATE_FUNCTIONS.contains(fn)) {
                                    violations.add("AGG_IN_GROUP_BY:" + fn.toUpperCase());
                                    return;
                                }
                                super.visit(function);
                            }

                            @Override
                            public void visit(AnalyticExpression analyticExpr) {
                                violations.add("WINDOW_IN_GROUP_BY");
                            }

                            @Override
                            public void visit(Column column) {
                                if (!queriesDatasetTable || pureMetricNames.isEmpty()) {
                                    return;
                                }
                                String colNorm = SqlSelectHelper.normalizeIdentifier(
                                        column.getColumnName());
                                if (StringUtils.isNotBlank(colNorm)
                                        && pureMetricNames.contains(cleanTableName(colNorm))) {
                                    violations.add("METRIC_IN_GROUP_BY:" + colNorm);
                                }
                            }

                            @Override
                            public void visit(ParenthesedSelect subSelect) {
                                // Do not descend into subqueries.
                            }

                            @Override
                            public void visit(Select subSelect) {
                                // Do not descend into subqueries.
                            }
                        });
                    }
                }
            }

            if (plainSelect.getHaving() != null && plainSelect.getGroupBy() == null
                    && hasUnaggregatedSelectColumn(plainSelect)) {
                violations.add("HAVING_WITHOUT_GROUP_BY");
            }

            if (queriesDatasetTable && plainSelect.getGroupBy() != null
                    && !pureMetricNames.isEmpty()
                    && !CollectionUtils.isEmpty(plainSelect.getSelectItems())) {
                Set<String> groupByCols = new HashSet<>();
                if (plainSelect.getGroupBy().getGroupByExpressionList() != null) {
                    List<?> groupByExprs =
                            plainSelect.getGroupBy().getGroupByExpressionList().getExpressions();
                    if (!CollectionUtils.isEmpty(groupByExprs)) {
                        for (Object obj : groupByExprs) {
                            if (obj instanceof Column col
                                    && StringUtils.isNotBlank(col.getColumnName())) {
                                groupByCols.add(cleanTableName(
                                        SqlSelectHelper.normalizeIdentifier(col.getColumnName())));
                            }
                        }
                    }
                }
                ExpressionVisitorAdapter unaggMetricVisitor = new ExpressionVisitorAdapter() {
                    @Override
                    public void visit(Function function) {
                        String fn = function.getName() == null
                                ? "" : function.getName().trim().toLowerCase(Locale.ROOT);
                        if (AGGREGATE_FUNCTIONS.contains(fn)) {
                            return;
                        }
                        super.visit(function);
                    }

                    @Override
                    public void visit(ParenthesedSelect subSelect) {
                        // Do not descend into scalar subqueries.
                    }

                    @Override
                    public void visit(Select subSelect) {
                        // Do not descend into scalar subqueries.
                    }

                    @Override
                    public void visit(Column column) {
                        String colNorm = SqlSelectHelper.normalizeIdentifier(
                                column.getColumnName());
                        String colClean = cleanTableName(colNorm);
                        if (StringUtils.isNotBlank(colNorm)
                                && pureMetricNames.contains(colClean)
                                && !groupByCols.contains(colClean)) {
                            violations.add("UNAGGREGATED_METRIC_WITH_GROUP_BY:" + colNorm);
                        }
                    }
                };
                for (SelectItem<?> item : plainSelect.getSelectItems()) {
                    if (item != null && item.getExpression() != null) {
                        item.getExpression().accept(unaggMetricVisitor);
                    }
                }
            }
        }
        return violations;
    }

    public static List<String> findDroppedExplicitMetrics(String queryText, String originalSql,
            String candidateSql, DataSetSchema dsSchema) {
        if (StringUtils.isBlank(queryText) || StringUtils.isBlank(originalSql)
                || StringUtils.isBlank(candidateSql) || dsSchema == null
                || CollectionUtils.isEmpty(dsSchema.getMetrics())) {
            return Collections.emptyList();
        }
        Set<SchemaElement> explicitMetrics = extractExplicitMetrics(queryText, dsSchema);
        if (explicitMetrics.isEmpty()) {
            return Collections.emptyList();
        }
        Set<String> origCols = extractAllReferencedColumns(originalSql);
        Set<String> candCols = extractAllReferencedColumns(candidateSql);
        if (origCols == null || candCols == null) {
            return Collections.emptyList();
        }

        Set<SchemaElement> origMetrics = matchMetricsFromColumns(origCols, dsSchema.getMetrics());
        Set<SchemaElement> candMetrics = matchMetricsFromColumns(candCols, dsSchema.getMetrics());

        Set<String> dropped = new LinkedHashSet<>();
        for (SchemaElement metric : explicitMetrics) {
            if (origMetrics.contains(metric) && !candMetrics.contains(metric)
                    && StringUtils.isNotBlank(metric.getName())) {
                dropped.add(metric.getName());
            }
        }
        return new ArrayList<>(dropped);
    }

    public static String cleanTableName(String table) {
        if (table == null) {
            return "";
        }
        return table.replace("`", "").replace("\"", "").replace("'", "").trim().toLowerCase();
    }

    private static String stripSqlCodeFence(String text) {
        if (text == null) {
            return "";
        }
        String trimmed = text.trim();
        if (trimmed.startsWith("```")) {
            trimmed = trimmed.replaceAll("^```[a-zA-Z]*\\s*", "")
                    .replaceAll("\\s*```$", "").trim();
        }
        return trimmed;
    }

    private static String stripTrailingSemicolon(String sql) {
        if (sql == null) {
            return "";
        }
        String trimmed = sql.trim();
        while (trimmed.endsWith(";")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1).trim();
        }
        return trimmed;
    }

    private static void collectPlainSelectsAndCtes(Select select, List<PlainSelect> plainSelects,
            Set<String> cteNames) {
        if (select == null) {
            return;
        }
        if (!CollectionUtils.isEmpty(select.getWithItemsList())) {
            for (WithItem withItem : select.getWithItemsList()) {
                if (withItem == null) {
                    continue;
                }
                if (withItem.getAlias() != null
                        && StringUtils.isNotBlank(withItem.getAlias().getName())) {
                    cteNames.add(cleanTableName(
                            SqlSelectHelper.normalizeIdentifier(withItem.getAlias().getName())));
                }
                collectPlainSelectsAndCtes(withItem.getSelect(), plainSelects, cteNames);
            }
        }
        if (select instanceof ParenthesedSelect parenthesed) {
            collectPlainSelectsAndCtes(parenthesed.getSelect(), plainSelects, cteNames);
            return;
        }
        if (select instanceof SetOperationList setOp) {
            if (!CollectionUtils.isEmpty(setOp.getSelects())) {
                for (Select branch : setOp.getSelects()) {
                    collectPlainSelectsAndCtes(branch, plainSelects, cteNames);
                }
            }
            return;
        }
        if (select instanceof PlainSelect plain) {
            plainSelects.add(plain);
            collectSubqueryFromItem(plain.getFromItem(), plainSelects, cteNames);
            if (!CollectionUtils.isEmpty(plain.getJoins())) {
                for (Join join : plain.getJoins()) {
                    if (join != null) {
                        collectSubqueryFromItem(join.getRightItem(), plainSelects, cteNames);
                    }
                }
            }
            ExpressionVisitorAdapter subQueryCollector = new ExpressionVisitorAdapter() {
                @Override
                public void visit(ParenthesedSelect subSelect) {
                    collectPlainSelectsAndCtes(subSelect.getSelect(), plainSelects, cteNames);
                }

                @Override
                public void visit(Select subSelect) {
                    if (subSelect instanceof ParenthesedSelect ps) {
                        collectPlainSelectsAndCtes(ps.getSelect(), plainSelects, cteNames);
                    } else {
                        collectPlainSelectsAndCtes(subSelect, plainSelects, cteNames);
                    }
                }
            };
            if (!CollectionUtils.isEmpty(plain.getSelectItems())) {
                for (SelectItem<?> item : plain.getSelectItems()) {
                    if (item != null && item.getExpression() != null) {
                        item.getExpression().accept(subQueryCollector);
                    }
                }
            }
            if (plain.getWhere() != null) {
                plain.getWhere().accept(subQueryCollector);
            }
            if (plain.getHaving() != null) {
                plain.getHaving().accept(subQueryCollector);
            }
            if (!CollectionUtils.isEmpty(plain.getOrderByElements())) {
                for (OrderByElement orderBy : plain.getOrderByElements()) {
                    if (orderBy != null && orderBy.getExpression() != null) {
                        orderBy.getExpression().accept(subQueryCollector);
                    }
                }
            }
        }
    }

    private static void collectSubqueryFromItem(FromItem fromItem, List<PlainSelect> plainSelects,
            Set<String> cteNames) {
        if (fromItem instanceof ParenthesedSelect sub) {
            collectPlainSelectsAndCtes(sub.getSelect(), plainSelects, cteNames);
        }
    }

    private static boolean directlyQueriesDatasetTable(PlainSelect plainSelect,
            Set<String> cteNames, Set<String> validTables) {
        List<FromItem> directItems = new ArrayList<>();
        if (plainSelect.getFromItem() != null) {
            directItems.add(plainSelect.getFromItem());
        }
        if (!CollectionUtils.isEmpty(plainSelect.getJoins())) {
            for (Join join : plainSelect.getJoins()) {
                if (join != null && join.getRightItem() != null) {
                    directItems.add(join.getRightItem());
                }
            }
        }
        for (FromItem item : directItems) {
            if (item instanceof Table table) {
                String clean = cleanTableName(
                        SqlSelectHelper.normalizeIdentifier(table.getName()));
                if (StringUtils.isNotBlank(clean) && !cteNames.contains(clean)
                        && (CollectionUtils.isEmpty(validTables) || validTables.contains(clean))) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean hasUnaggregatedSelectColumn(PlainSelect plainSelect) {
        if (CollectionUtils.isEmpty(plainSelect.getSelectItems())) {
            return false;
        }
        boolean[] found = new boolean[] {false};
        ExpressionVisitorAdapter visitor = new ExpressionVisitorAdapter() {
            @Override
            public void visit(Function function) {
                String fn = function.getName() == null
                        ? "" : function.getName().trim().toLowerCase();
                if (AGGREGATE_FUNCTIONS.contains(fn)) {
                    return;
                }
                super.visit(function);
            }

            @Override
            public void visit(ParenthesedSelect subSelect) {
                // ignore scalar subquery
            }

            @Override
            public void visit(Select subSelect) {
                // ignore scalar subquery
            }

            @Override
            public void visit(Column column) {
                found[0] = true;
            }
        };
        for (SelectItem<?> item : plainSelect.getSelectItems()) {
            if (item != null && item.getExpression() != null) {
                item.getExpression().accept(visitor);
                if (found[0]) {
                    return true;
                }
            }
        }
        return false;
    }

    private static Set<String> collectPureMetricNames(DataSetSchema dsSchema) {
        if (dsSchema == null) {
            return Collections.emptySet();
        }
        Set<String> dimensionNames = new HashSet<>();
        addElementIdentifiers(dsSchema.getDimensions(), dimensionNames);
        addElementIdentifiers(dsSchema.getTags(), dimensionNames);

        Set<String> metricNames = new HashSet<>();
        addElementIdentifiers(dsSchema.getMetrics(), metricNames);
        metricNames.removeAll(dimensionNames);
        return metricNames;
    }

    private static void addElementIdentifiers(Collection<SchemaElement> elements,
            Set<String> target) {
        if (CollectionUtils.isEmpty(elements)) {
            return;
        }
        for (SchemaElement element : elements) {
            if (element == null) {
                continue;
            }
            if (StringUtils.isNotBlank(element.getName())) {
                target.add(cleanTableName(SqlSelectHelper.normalizeIdentifier(element.getName())));
            }
            if (StringUtils.isNotBlank(element.getBizName())) {
                target.add(cleanTableName(
                        SqlSelectHelper.normalizeIdentifier(element.getBizName())));
            }
            if (!CollectionUtils.isEmpty(element.getAlias())) {
                for (String alias : element.getAlias()) {
                    if (StringUtils.isBlank(alias)) {
                        continue;
                    }
                    target.add(cleanTableName(SqlSelectHelper.normalizeIdentifier(alias)));
                    List<String> subAliases = SchemaItem.getAliasList(alias);
                    if (!CollectionUtils.isEmpty(subAliases)) {
                        for (String sub : subAliases) {
                            if (StringUtils.isNotBlank(sub)) {
                                target.add(cleanTableName(
                                        SqlSelectHelper.normalizeIdentifier(sub.trim())));
                            }
                        }
                    }
                }
            }
        }
    }

    private static String extractSqlFromJsonNode(String jsonCandidate) {
        if (StringUtils.isBlank(jsonCandidate)) {
            return null;
        }
        try {
            JsonNode root = JsonUtil.INSTANCE.getObjectMapper().readTree(jsonCandidate);
            if (root == null) {
                return null;
            }
            JsonNode target = root;
            if (root.isArray() && !root.isEmpty()) {
                target = root.get(0);
            }
            if (target != null && target.isObject()) {
                JsonNode sqlNode = target.get("sql");
                if (sqlNode == null) {
                    Iterator<Map.Entry<String, JsonNode>> fields = target.fields();
                    while (fields.hasNext()) {
                        Map.Entry<String, JsonNode> entry = fields.next();
                        if ("sql".equalsIgnoreCase(entry.getKey())) {
                            sqlNode = entry.getValue();
                            break;
                        }
                    }
                }
                if (sqlNode != null && sqlNode.isTextual()) {
                    return validateAndCleanExtractedSql(sqlNode.asText());
                }
            }
        } catch (Exception ignored) {
            // fall through to tolerant extraction
        }
        return null;
    }

    private static List<String> extractBalancedJsonObjects(String text) {
        List<String> objects = new ArrayList<>();
        if (StringUtils.isBlank(text)) {
            return objects;
        }
        int depth = 0;
        int start = -1;
        boolean inQuotes = false;
        boolean escaped = false;
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (escaped) {
                escaped = false;
                continue;
            }
            if (ch == '\\' && inQuotes) {
                escaped = true;
                continue;
            }
            if (ch == '"') {
                inQuotes = !inQuotes;
                continue;
            }
            if (inQuotes) {
                continue;
            }
            if (ch == '{') {
                if (depth == 0) {
                    start = i;
                }
                depth++;
            } else if (ch == '}' && depth > 0) {
                depth--;
                if (depth == 0 && start >= 0) {
                    objects.add(text.substring(start, i + 1).trim());
                    start = -1;
                }
            }
        }
        return objects;
    }

    private static String extractSqlByTolerantRegex(String text) {
        if (StringUtils.isBlank(text)) {
            return null;
        }
        Matcher matcher = TOLERANT_SQL_FIELD_PATTERN.matcher(text);
        while (matcher.find()) {
            String unescaped = unescapeJsonString(matcher.group(1));
            String valid = validateAndCleanExtractedSql(unescaped);
            if (valid != null) {
                return valid;
            }
        }
        return null;
    }

    private static String unescapeJsonString(String raw) {
        if (raw == null || raw.indexOf('\\') < 0) {
            return raw;
        }
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            if (ch == '\\' && i + 1 < raw.length()) {
                char next = raw.charAt(++i);
                switch (next) {
                    case '"':
                        sb.append('"');
                        break;
                    case '\\':
                        sb.append('\\');
                        break;
                    case 'n':
                        sb.append('\n');
                        break;
                    case 'r':
                        sb.append('\r');
                        break;
                    case 't':
                        sb.append('\t');
                        break;
                    case '/':
                        sb.append('/');
                        break;
                    default:
                        sb.append('\\').append(next);
                        break;
                }
            } else {
                sb.append(ch);
            }
        }
        return sb.toString();
    }

    private static String validateAndCleanExtractedSql(String candidate) {
        String cleaned = cleanCandidateSql(candidate);
        if (StringUtils.isBlank(cleaned)) {
            return null;
        }
        String upper = cleaned.toUpperCase(Locale.ROOT);
        if (upper.startsWith("SELECT") || upper.startsWith("WITH")) {
            return cleaned;
        }
        return null;
    }

    private record MetricTerm(String term, SchemaElement metric) {
    }

    private static Set<SchemaElement> extractExplicitMetrics(String queryText,
            DataSetSchema dsSchema) {
        List<MetricTerm> terms = new ArrayList<>();
        for (SchemaElement metric : dsSchema.getMetrics()) {
            if (metric == null || StringUtils.isBlank(metric.getName())) {
                continue;
            }
            Set<String> metricTerms = new LinkedHashSet<>();
            metricTerms.add(metric.getName().trim().toLowerCase(Locale.ROOT));
            if (!CollectionUtils.isEmpty(metric.getAlias())) {
                for (String alias : metric.getAlias()) {
                    if (StringUtils.isBlank(alias)) {
                        continue;
                    }
                    List<String> subAliases = SchemaItem.getAliasList(alias);
                    if (!CollectionUtils.isEmpty(subAliases)) {
                        for (String sub : subAliases) {
                            if (StringUtils.isNotBlank(sub)) {
                                metricTerms.add(sub.trim().toLowerCase(Locale.ROOT));
                            }
                        }
                    }
                }
            }
            if (StringUtils.isNotBlank(metric.getBizName())) {
                String biz = metric.getBizName().trim().toLowerCase(Locale.ROOT);
                if (biz.length() >= 2) {
                    metricTerms.add(biz);
                }
            }
            for (String term : metricTerms) {
                if (StringUtils.isNotBlank(term)) {
                    terms.add(new MetricTerm(term, metric));
                }
            }
        }
        terms.sort((a, b) -> {
            int cmp = Integer.compare(b.term().length(), a.term().length());
            if (cmp != 0) {
                return cmp;
            }
            cmp = a.term().compareTo(b.term());
            if (cmp != 0) {
                return cmp;
            }
            return StringUtils.defaultString(a.metric().getName())
                    .compareTo(StringUtils.defaultString(b.metric().getName()));
        });

        String lowerQuery = queryText.toLowerCase(Locale.ROOT);
        boolean[] occupied = new boolean[lowerQuery.length()];
        Set<SchemaElement> explicitMetrics = new LinkedHashSet<>();

        for (MetricTerm mt : terms) {
            String term = mt.term();
            int len = term.length();
            int searchFrom = 0;
            while (searchFrom <= lowerQuery.length() - len) {
                int pos = lowerQuery.indexOf(term, searchFrom);
                if (pos < 0) {
                    break;
                }
                int end = pos + len;
                if (matchesAsciiWordBoundary(lowerQuery, term, pos, end)
                        && isRangeUnoccupied(occupied, pos, end)) {
                    for (int i = pos; i < end; i++) {
                        occupied[i] = true;
                    }
                    explicitMetrics.add(mt.metric());
                }
                searchFrom = pos + 1;
            }
        }
        return explicitMetrics;
    }

    private static boolean matchesAsciiWordBoundary(String query, String term, int start, int end) {
        if (isAsciiAlphaNum(term.charAt(0)) && start > 0) {
            char prev = query.charAt(start - 1);
            if (isAsciiAlphaNum(prev) || prev == '_') {
                return false;
            }
        }
        if (isAsciiAlphaNum(term.charAt(term.length() - 1)) && end < query.length()) {
            char next = query.charAt(end);
            if (isAsciiAlphaNum(next) || next == '_') {
                return false;
            }
        }
        return true;
    }

    private static boolean isAsciiAlphaNum(char c) {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9');
    }

    private static boolean isRangeUnoccupied(boolean[] occupied, int start, int end) {
        for (int i = start; i < end; i++) {
            if (occupied[i]) {
                return false;
            }
        }
        return true;
    }

    private static Set<String> extractAllReferencedColumns(String sql) {
        Statement statement;
        try {
            statement = CCJSqlParserUtil.parse(sql);
        } catch (Exception e) {
            return null;
        }
        Select rootSelect = null;
        if (statement instanceof ParenthesedSelect ps) {
            rootSelect = ps.getSelect();
        } else if (statement instanceof Select s) {
            rootSelect = s;
        }
        if (rootSelect == null) {
            return null;
        }
        List<PlainSelect> plainSelects = new ArrayList<>();
        Set<String> cteNames = new HashSet<>();
        collectPlainSelectsAndCtes(rootSelect, plainSelects, cteNames);

        Set<String> columns = new HashSet<>();
        for (PlainSelect plain : plainSelects) {
            if (plain == null) {
                continue;
            }
            Set<String> redefinedAliases = new HashSet<>();
            if (!CollectionUtils.isEmpty(plain.getSelectItems())) {
                for (SelectItem<?> item : plain.getSelectItems()) {
                    if (item == null || item.getExpression() == null) {
                        continue;
                    }
                    Set<String> exprCols = new HashSet<>();
                    collectColumnsWithoutSubqueries(item.getExpression(), exprCols);
                    columns.addAll(exprCols);
                    if (item.getAlias() != null && StringUtils.isNotBlank(item.getAlias().getName())) {
                        String aliasClean = cleanTableName(
                                SqlSelectHelper.normalizeIdentifier(item.getAlias().getName()));
                        if (StringUtils.isNotBlank(aliasClean) && !exprCols.contains(aliasClean)) {
                            redefinedAliases.add(aliasClean);
                        }
                    }
                }
            }
            if (plain.getWhere() != null) {
                collectColumnsWithoutSubqueries(plain.getWhere(), columns);
            }
            if (!CollectionUtils.isEmpty(plain.getJoins())) {
                for (Join join : plain.getJoins()) {
                    if (join != null && !CollectionUtils.isEmpty(join.getOnExpressions())) {
                        for (Expression onExpr : join.getOnExpressions()) {
                            if (onExpr != null) {
                                collectColumnsWithoutSubqueries(onExpr, columns);
                            }
                        }
                    }
                }
            }
            if (plain.getGroupBy() != null
                    && plain.getGroupBy().getGroupByExpressionList() != null) {
                List<?> groupByExprs =
                        plain.getGroupBy().getGroupByExpressionList().getExpressions();
                if (!CollectionUtils.isEmpty(groupByExprs)) {
                    for (Object obj : groupByExprs) {
                        if (obj instanceof Expression expr) {
                            collectColumnsExcludingAliases(expr, columns, redefinedAliases);
                        }
                    }
                }
            }
            if (plain.getHaving() != null) {
                collectColumnsExcludingAliases(plain.getHaving(), columns, redefinedAliases);
            }
            if (!CollectionUtils.isEmpty(plain.getOrderByElements())) {
                for (OrderByElement orderBy : plain.getOrderByElements()) {
                    if (orderBy != null && orderBy.getExpression() != null) {
                        collectColumnsExcludingAliases(
                                orderBy.getExpression(), columns, redefinedAliases);
                    }
                }
            }
        }
        return columns;
    }

    private static void collectColumnsWithoutSubqueries(Expression expr, Set<String> target) {
        collectColumnsExcludingAliases(expr, target, Collections.emptySet());
    }

    private static void collectColumnsExcludingAliases(Expression expr, Set<String> target,
            Set<String> excludedAliases) {
        if (expr == null) {
            return;
        }
        expr.accept(new ExpressionVisitorAdapter() {
            @Override
            public void visit(Column column) {
                if (column == null || StringUtils.isBlank(column.getColumnName())) {
                    return;
                }
                String colClean = cleanTableName(
                        SqlSelectHelper.normalizeIdentifier(column.getColumnName()));
                if (StringUtils.isBlank(colClean)) {
                    return;
                }
                if (column.getTable() == null && excludedAliases.contains(colClean)) {
                    return;
                }
                target.add(colClean);
            }

            @Override
            public void visit(ParenthesedSelect subSelect) {
                // Subqueries are already collected in plainSelects.
            }

            @Override
            public void visit(Select subSelect) {
                // Subqueries are already collected in plainSelects.
            }
        });
    }

    private static Set<SchemaElement> matchMetricsFromColumns(Set<String> sqlColumns,
            Collection<SchemaElement> metrics) {
        Set<SchemaElement> matched = new LinkedHashSet<>();
        if (CollectionUtils.isEmpty(sqlColumns) || CollectionUtils.isEmpty(metrics)) {
            return matched;
        }
        for (SchemaElement metric : metrics) {
            if (metric == null) {
                continue;
            }
            Set<String> metricIds = new HashSet<>();
            addElementIdentifiers(Collections.singleton(metric), metricIds);
            for (String id : metricIds) {
                if (sqlColumns.contains(id)) {
                    matched.add(metric);
                    break;
                }
            }
        }
        return matched;
    }
}
