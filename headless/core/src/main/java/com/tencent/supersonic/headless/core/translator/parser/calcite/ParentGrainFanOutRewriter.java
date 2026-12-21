package com.tencent.supersonic.headless.core.translator.parser.calcite;

import com.tencent.supersonic.common.jsqlparser.SqlReplaceHelper;
import com.tencent.supersonic.common.jsqlparser.SqlSelectHelper;
import com.tencent.supersonic.common.trace.PipelineTrace;
import com.tencent.supersonic.headless.api.pojo.Dimension;
import com.tencent.supersonic.headless.api.pojo.Identify;
import com.tencent.supersonic.headless.api.pojo.enums.DimensionType;
import com.tencent.supersonic.headless.api.pojo.enums.IdentifyType;
import com.tencent.supersonic.headless.api.pojo.response.DimSchemaResp;
import com.tencent.supersonic.headless.api.pojo.response.MetricSchemaResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.core.pojo.JoinRelation;
import com.tencent.supersonic.headless.core.pojo.Ontology;
import com.tencent.supersonic.headless.core.pojo.OntologyQuery;
import com.tencent.supersonic.headless.core.pojo.QueryStatement;
import com.tencent.supersonic.headless.core.pojo.SqlQuery;
import com.tencent.supersonic.headless.core.translator.parser.calcite.MultiFactQueryPlanner.FactBranchPlan;
import com.tencent.supersonic.headless.core.translator.parser.calcite.MultiFactQueryPlanner.PreparedSelect;
import lombok.Builder;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import net.sf.jsqlparser.expression.AnalyticExpression;
import net.sf.jsqlparser.expression.Expression;
import net.sf.jsqlparser.expression.ExpressionVisitorAdapter;
import net.sf.jsqlparser.expression.Function;
import net.sf.jsqlparser.schema.Column;
import net.sf.jsqlparser.schema.Table;
import net.sf.jsqlparser.statement.select.AllColumns;
import net.sf.jsqlparser.statement.select.GroupByElement;
import net.sf.jsqlparser.statement.select.OrderByElement;
import net.sf.jsqlparser.statement.select.ParenthesedSelect;
import net.sf.jsqlparser.statement.select.PlainSelect;
import net.sf.jsqlparser.statement.select.SelectItem;
import org.apache.commons.collections.CollectionUtils;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.tuple.Triple;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.stream.Collectors;

/**
 * Guards single-metric-model queries against 1:N parent-grain fan-out inflation (Type A Fan Trap).
 *
 * <p>When a query aggregates metrics from a single parent model {@code M} (with explicit primary
 * keys and no {@code partition_time} dimension) while only referencing 1:N child model columns in
 * {@code WHERE}, joining {@code M} directly with its 1:N children multiplies every parent row by
 * its matching child row count. This rewriter isolates the full {@code WHERE} filter (including any
 * RLS row-level security predicates) into a distinct-primary-key semi-join CTE ({@code s2_fan_keys})
 * and performs metric aggregation strictly at {@code M}'s safe grain ({@code s2_parent_base}).
 */
@Slf4j
public class ParentGrainFanOutRewriter {

    public static final String FAN_RAW_ALIAS = "s2_fan_raw";
    public static final String FAN_KEYS_CTE = "s2_fan_keys";
    public static final String PARENT_BASE_CTE = "s2_parent_base";
    public static final String PK_ALIAS_PREFIX = "_s2_pk_";

    public enum Status {
        NOT_APPLICABLE,
        REWRITTEN,
        SKIPPED_UNSAFE
    }

    @Data
    @Builder
    public static class RewriteResult {
        private Status status;
        private String sql;
        private String reason;
        private String parentModel;
        private List<String> unsafeModels;
        private List<String> primaryKeys;
    }

    private final MultiFactQueryPlanner planner;

    public ParentGrainFanOutRewriter() {
        this(new MultiFactQueryPlanner());
    }

    public ParentGrainFanOutRewriter(MultiFactQueryPlanner planner) {
        this.planner = planner;
    }

    /**
     * Detects peer-fact chasm traps where a single fact metric model (no explicit primary key or
     * carrying {@code partition_time}) selects or groups by a dimension column that only belongs to
     * another peer fact model outside its safe N:1/1:1 reachable set.
     */
    public List<String> detectPeerFactChasmTrapModels(QueryStatement queryStatement,
            String parentModelName, List<String> unsafeModels) {
        if (queryStatement == null || queryStatement.getOntology() == null
                || queryStatement.getSqlQuery() == null || StringUtils.isBlank(parentModelName)
                || CollectionUtils.isEmpty(unsafeModels)) {
            return Collections.emptyList();
        }
        Ontology ontology = queryStatement.getOntology();
        ModelResp parentModel = ontology.getModelMap().get(parentModelName);
        if (!isFactLikeModel(parentModelName, parentModel, ontology)) {
            return Collections.emptyList();
        }
        List<String> peerFacts = unsafeModels.stream()
                .filter(name -> isFactLikeModel(name, ontology.getModelMap().get(name), ontology))
                .sorted()
                .collect(Collectors.toList());
        if (peerFacts.isEmpty()) {
            return Collections.emptyList();
        }
        SqlQuery sqlQuery = queryStatement.getSqlQuery();
        String candidateSql = StringUtils.defaultIfBlank(
                sqlQuery.getPreMetricExprSql(), sqlQuery.getSql());
        if (StringUtils.isBlank(candidateSql)) {
            return Collections.emptyList();
        }
        Set<String> selectAndGroupByCols = new LinkedHashSet<>();
        PreparedSelect prepared = planner.preparePlainSelect(candidateSql, sqlQuery.getTable(),
                sqlQuery.isSupportWith());
        if (prepared != null && prepared.plainSelect != null) {
            PlainSelect plainSelect = prepared.plainSelect;
            stripFromTableQualifiers(plainSelect, sqlQuery.getTable());
            if (CollectionUtils.isNotEmpty(plainSelect.getSelectItems())) {
                for (SelectItem<?> item : plainSelect.getSelectItems()) {
                    if (item.getExpression() != null) {
                        planner.collectColumnNames(item.getExpression(), selectAndGroupByCols);
                    }
                }
            }
            GroupByElement groupBy = plainSelect.getGroupBy();
            if (groupBy != null && groupBy.getGroupByExpressionList() != null) {
                for (Object obj : groupBy.getGroupByExpressionList()) {
                    if (obj instanceof Expression) {
                        planner.collectColumnNames((Expression) obj, selectAndGroupByCols);
                    }
                }
            }
        } else {
            collectColumnsFallback(candidateSql, sqlQuery.getTable(), selectAndGroupByCols);
        }
        if (selectAndGroupByCols.isEmpty()) {
            return Collections.emptyList();
        }

        LinkedHashSet<String> safeReachable = planner.computeSafeReachableModels(
                parentModelName, ontology, new LinkedHashMap<>());
        Set<String> peerFactSet = new HashSet<>(peerFacts);
        Set<MetricSchemaResp> parentMetrics = queryStatement.getOntologyQuery() == null
                ? Collections.emptySet()
                : new LinkedHashSet<>(
                        queryStatement.getOntologyQuery().getMetricsByModel(parentModelName));
        Set<String> metricCols = collectMetricColumnNames(parentMetrics);

        List<String> offendingPeerFacts = new ArrayList<>();
        for (String col : selectAndGroupByCols) {
            String normCol = MultiFactQueryPlanner.normalize(col);
            if (metricCols.contains(normCol) || isColumnInModelSet(col, safeReachable, ontology)) {
                continue;
            }
            for (String peer : peerFactSet) {
                if (isColumnInModelSet(col, Collections.singleton(peer), ontology)
                        && !offendingPeerFacts.contains(peer)) {
                    offendingPeerFacts.add(peer);
                }
            }
        }
        Collections.sort(offendingPeerFacts);
        return offendingPeerFacts;
    }

    private void collectColumnsFallback(String candidateSql, String tableName,
            Set<String> targetCols) {
        try {
            List<String> selectFields = SqlSelectHelper.getSelectFields(candidateSql);
            if (CollectionUtils.isNotEmpty(selectFields)) {
                for (String field : selectFields) {
                    addNormalizedFallbackColumn(field, tableName, targetCols);
                }
            }
            List<String> groupByFields = SqlSelectHelper.getGroupByFields(candidateSql);
            if (CollectionUtils.isNotEmpty(groupByFields)) {
                for (String field : groupByFields) {
                    addNormalizedFallbackColumn(field, tableName, targetCols);
                }
            }
        } catch (Exception e) {
            log.debug("Fallback column extraction failed for peer-fact detection: {}",
                    e.getMessage());
        }
    }

    private void addNormalizedFallbackColumn(String rawField, String tableName,
            Set<String> targetCols) {
        if (StringUtils.isBlank(rawField)) {
            return;
        }
        String col = rawField.trim();
        if (StringUtils.isNotBlank(tableName)) {
            String prefix = tableName.trim() + ".";
            if (col.length() > prefix.length()
                    && col.regionMatches(true, 0, prefix, 0, prefix.length())) {
                col = col.substring(prefix.length());
            }
        } else {
            int dotIdx = col.lastIndexOf('.');
            if (dotIdx >= 0 && dotIdx + 1 < col.length()) {
                col = col.substring(dotIdx + 1);
            }
        }
        col = col.replace("`", "").replace("\"", "").trim();
        if (StringUtils.isNotBlank(col)) {
            targetCols.add(col);
        }
    }

    private boolean isFactLikeModel(String modelName, ModelResp model, Ontology ontology) {
        if (model == null) {
            return false;
        }
        if (hasPartitionTimeDimension(modelName, model, ontology)) {
            return true;
        }
        return extractPrimaryKeys(model).isEmpty()
                && hasMeasuresOrMetrics(modelName, model, ontology);
    }

    private boolean hasMeasuresOrMetrics(String modelName, ModelResp model, Ontology ontology) {
        if (model != null && CollectionUtils.isNotEmpty(model.getMeasures())) {
            return true;
        }
        if (ontology != null && ontology.getMetricMap() != null) {
            List<MetricSchemaResp> metrics = ontology.getMetricMap().get(modelName);
            return CollectionUtils.isNotEmpty(metrics);
        }
        return false;
    }

    public RewriteResult tryRewrite(QueryStatement queryStatement, SqlBuilder sqlBuilder)
            throws Exception {
        if (queryStatement == null || queryStatement.getOntologyQuery() == null
                || queryStatement.getOntology() == null || queryStatement.getSqlQuery() == null) {
            return notApplicable("missing query components");
        }
        SqlQuery sqlQuery = queryStatement.getSqlQuery();
        if (planner.isMetricRatioQuery(queryStatement)) {
            return notApplicable("metric ratio query");
        }
        String candidateSql = StringUtils.defaultIfBlank(
                sqlQuery.getPreMetricExprSql(), sqlQuery.getSql());
        if (StringUtils.isBlank(candidateSql)) {
            return notApplicable("empty sql");
        }

        Ontology ontology = queryStatement.getOntology();
        OntologyQuery ontologyQuery = queryStatement.getOntologyQuery();
        if (CollectionUtils.isEmpty(ontology.getJoinRelations())) {
            return notApplicable("no join relations");
        }

        List<String> metricModelNames = ontologyQuery.getMetricMap().entrySet().stream()
                .filter(e -> CollectionUtils.isNotEmpty(e.getValue()))
                .map(Map.Entry::getKey)
                .filter(name -> ontology.getModelMap().containsKey(name))
                .sorted()
                .collect(Collectors.toList());
        if (metricModelNames.size() != 1) {
            return notApplicable("requires single metric model, found " + metricModelNames.size());
        }

        String parentModelName = metricModelNames.get(0);
        ModelResp parentModel = ontology.getModelMap().get(parentModelName);
        if (parentModel == null) {
            return notApplicable("parent model missing from ontology");
        }

        Map<String, List<String>> safePaths = new LinkedHashMap<>();
        LinkedHashSet<String> safeReachable =
                planner.computeSafeReachableModels(parentModelName, ontology, safePaths);

        Set<String> queriedModels = collectQueriedModels(ontologyQuery, ontology);
        List<String> unsafeModels = queriedModels.stream()
                .filter(m -> !safeReachable.contains(m))
                .sorted()
                .collect(Collectors.toList());
        if (unsafeModels.isEmpty()) {
            return notApplicable("all queried models are safely reachable without 1:N fan-out");
        }

        // Guardrail: parent model must declare explicit primary key(s)
        List<String> primaryKeys = extractPrimaryKeys(parentModel);
        if (primaryKeys.isEmpty()) {
            return skipped("parent model [" + parentModelName + "] has no explicit primary key",
                    parentModelName, unsafeModels);
        }

        // Guardrail: parent model must NOT have partition_time (guards against mis-modeled
        // snapshot fact tables that mark an entity ID as primary while storing multiple date rows)
        if (hasPartitionTimeDimension(parentModelName, parentModel, ontology)) {
            return skipped("parent model [" + parentModelName
                    + "] has partition_time dimension; primary key may not uniquely identify rows",
                    parentModelName, unsafeModels);
        }

        // Guardrail: confirm there is an actual 1:N fan-out path from parentModel to unsafeModels
        // and any fan-out edge directly leaving parentModel uses its primary key
        if (!hasValidFanOutPath(parentModelName, primaryKeys, safeReachable, unsafeModels,
                ontology)) {
            return skipped("no verified 1:N fan-out edge on primary key from ["
                    + parentModelName + "] to " + unsafeModels, parentModelName, unsafeModels);
        }

        PreparedSelect prepared = planner.preparePlainSelect(candidateSql, sqlQuery.getTable(),
                sqlQuery.isSupportWith());
        if (prepared == null) {
            return skipped("complex SQL structure (multi-CTE/UNION/JOIN/subquery/window/DISTINCT)",
                    parentModelName, unsafeModels);
        }
        PlainSelect plainSelect = prepared.plainSelect;

        // Strip dataset/table qualifier on columns if present so CTE columns bind cleanly
        stripFromTableQualifiers(plainSelect, sqlQuery.getTable());

        // Guardrail: WHERE must exist (since unsafe models must only appear in WHERE) and be safe
        Expression whereExpr = plainSelect.getWhere();
        if (whereExpr == null) {
            return skipped("no WHERE clause; unsafe models cannot be isolated via semi-join",
                    parentModelName, unsafeModels);
        }
        if (planner.containsSubqueryOrWindow(whereExpr)) {
            return skipped("WHERE contains subquery or window expression",
                    parentModelName, unsafeModels);
        }

        Set<MetricSchemaResp> parentMetrics =
                new LinkedHashSet<>(ontologyQuery.getMetricsByModel(parentModelName));
        Set<String> metricColumns = collectMetricColumnNames(parentMetrics);

        Set<String> whereColumns = new LinkedHashSet<>();
        planner.collectColumnNames(whereExpr, whereColumns);
        for (String col : whereColumns) {
            if (metricColumns.contains(MultiFactQueryPlanner.normalize(col))) {
                return skipped("WHERE references metric column: " + col,
                        parentModelName, unsafeModels);
            }
        }

        // Confirm WHERE actually references at least one column outside safeReachable
        boolean whereTouchesUnsafe = false;
        for (String col : whereColumns) {
            if (!isColumnInModelSet(col, safeReachable, ontology)) {
                whereTouchesUnsafe = true;
                break;
            }
        }
        if (!whereTouchesUnsafe) {
            return skipped("WHERE does not reference any 1:N fan-out column",
                    parentModelName, unsafeModels);
        }

        List<SelectItem<?>> selectItems = plainSelect.getSelectItems();
        if (CollectionUtils.isEmpty(selectItems)) {
            return skipped("empty SELECT list", parentModelName, unsafeModels);
        }

        // Validate SELECT / GROUP BY / HAVING / ORDER BY expressions and collect non-metric columns
        Set<String> outerSelectAliases = new HashSet<>();
        Set<String> selectColumns = new LinkedHashSet<>();
        AggregateScanResult aggScan = new AggregateScanResult();

        Map<String, String> parentMetricExprs =
                filterParentMetricExprs(parentMetrics, sqlQuery.getMetricExprMap());
        boolean hasMetricWithAggExpr = false;

        for (SelectItem<?> item : selectItems) {
            Expression expr = item.getExpression();
            if (expr == null || expr instanceof AllColumns) {
                return skipped("SELECT contains wildcard (*)", parentModelName, unsafeModels);
            }
            if (planner.containsSubqueryOrWindow(expr)) {
                return skipped("SELECT contains subquery or window expression",
                        parentModelName, unsafeModels);
            }
            scanAggregates(expr, metricColumns, aggScan);
            if (aggScan.hasBareOrConstantAggregate) {
                return skipped("SELECT contains bare/constant aggregate (e.g. COUNT(*)/COUNT(1))",
                        parentModelName, unsafeModels);
            }
            Set<String> itemCols = new LinkedHashSet<>();
            planner.collectColumnNames(expr, itemCols);
            selectColumns.addAll(itemCols);
            if (!hasMetricWithAggExpr) {
                for (String col : itemCols) {
                    if (hasAggregateMetricExpr(col, parentMetricExprs)) {
                        hasMetricWithAggExpr = true;
                        break;
                    }
                }
            }
            if (item.getAlias() != null && StringUtils.isNotBlank(item.getAlias().getName())) {
                outerSelectAliases.add(MultiFactQueryPlanner.normalize(item.getAlias().getName()));
            }
        }

        // Validate GROUP BY
        Set<String> groupByColumns = new LinkedHashSet<>();
        GroupByElement groupBy = plainSelect.getGroupBy();
        if (groupBy != null && groupBy.getGroupByExpressionList() != null) {
            for (Object obj : groupBy.getGroupByExpressionList()) {
                Expression gExpr = (Expression) obj;
                if (planner.containsAggregateOrSubqueryOrWindow(gExpr)) {
                    return skipped("GROUP BY contains aggregate/subquery/window",
                            parentModelName, unsafeModels);
                }
                Set<String> cols = new LinkedHashSet<>();
                planner.collectColumnNames(gExpr, cols);
                for (String c : cols) {
                    if (metricColumns.contains(MultiFactQueryPlanner.normalize(c))) {
                        return skipped("GROUP BY references metric column: " + c,
                                parentModelName, unsafeModels);
                    }
                }
                groupByColumns.addAll(cols);
            }
        }

        // Validate HAVING
        Set<String> havingColumns = new LinkedHashSet<>();
        Expression havingExpr = plainSelect.getHaving();
        if (havingExpr != null) {
            if (planner.containsSubqueryOrWindow(havingExpr)) {
                return skipped("HAVING contains subquery or window expression",
                        parentModelName, unsafeModels);
            }
            scanAggregates(havingExpr, metricColumns, aggScan);
            if (aggScan.hasBareOrConstantAggregate) {
                return skipped("HAVING contains bare/constant aggregate (e.g. COUNT(*)/COUNT(1))",
                        parentModelName, unsafeModels);
            }
            planner.collectColumnNames(havingExpr, havingColumns);
        }

        // Validate ORDER BY
        Set<String> orderByColumns = new LinkedHashSet<>();
        if (CollectionUtils.isNotEmpty(plainSelect.getOrderByElements())) {
            for (OrderByElement ob : plainSelect.getOrderByElements()) {
                Expression obExpr = ob.getExpression();
                if (obExpr == null) {
                    continue;
                }
                if (planner.containsSubqueryOrWindow(obExpr)) {
                    return skipped("ORDER BY contains subquery or window expression",
                            parentModelName, unsafeModels);
                }
                scanAggregates(obExpr, metricColumns, aggScan);
                if (aggScan.hasBareOrConstantAggregate) {
                    return skipped("ORDER BY contains bare/constant aggregate",
                            parentModelName, unsafeModels);
                }
                planner.collectColumnNames(obExpr, orderByColumns);
            }
        }

        if (!aggScan.hasParentMetricAggregate && !hasMetricWithAggExpr) {
            return notApplicable("no aggregate expression over parent model metrics");
        }

        // Bind all non-metric columns from SELECT / GROUP BY / HAVING / ORDER BY into safe S
        LinkedHashSet<String> parentRequiredModels = new LinkedHashSet<>();
        parentRequiredModels.add(parentModelName);
        FactBranchPlan parentBranch = FactBranchPlan.builder()
                .factModelName(parentModelName)
                .baseCteName(PARENT_BASE_CTE)
                .factCteName(PARENT_BASE_CTE)
                .reachableModels(safeReachable)
                .requiredModels(parentRequiredModels)
                .requiredDimensions(new LinkedHashMap<>())
                .metrics(parentMetrics)
                .metricItems(new ArrayList<>())
                .build();

        // Always project parent primary keys in s2_parent_base
        for (String pk : primaryKeys) {
            addPrimaryKeyDimension(parentBranch.getRequiredDimensions(), parentModelName, pk,
                    ontology);
        }

        // Bind SELECT & GROUP BY columns strictly inside S
        Set<String> strictSafeCols = new LinkedHashSet<>();
        strictSafeCols.addAll(selectColumns);
        strictSafeCols.addAll(groupByColumns);
        for (String col : strictSafeCols) {
            String normCol = MultiFactQueryPlanner.normalize(col);
            if (metricColumns.contains(normCol)) {
                continue;
            }
            if (!bindColumnToSafeBranch(col, parentBranch, ontology, safePaths)) {
                return skipped("column [" + col + "] in SELECT/GROUP BY is not safely reachable "
                        + "from parent model [" + parentModelName + "]",
                        parentModelName, unsafeModels);
            }
        }

        // Bind HAVING & ORDER BY columns strictly inside S (allowing outer SELECT aliases)
        Set<String> aliasAwareSafeCols = new LinkedHashSet<>();
        aliasAwareSafeCols.addAll(havingColumns);
        aliasAwareSafeCols.addAll(orderByColumns);
        for (String col : aliasAwareSafeCols) {
            String normCol = MultiFactQueryPlanner.normalize(col);
            if (metricColumns.contains(normCol) || outerSelectAliases.contains(normCol)) {
                continue;
            }
            if (!bindColumnToSafeBranch(col, parentBranch, ontology, safePaths)) {
                return skipped("column [" + col + "] in HAVING/ORDER BY is not safely reachable "
                        + "from parent model [" + parentModelName + "]",
                        parentModelName, unsafeModels);
            }
        }

        // Build raw ontology query for s2_fan_raw (preserving full join graph over Q)
        QueryStatement rawStmt = buildRawFilterStatement(queryStatement, parentModelName,
                primaryKeys, whereColumns);
        if (rawStmt == null) {
            return skipped("unable to project primary key cleanly in raw filter subquery",
                    parentModelName, unsafeModels);
        }
        String rawOntologySql = sqlBuilder.buildOntologySql(rawStmt);

        // Build safe parent base ontology query for s2_parent_base (only required models in S)
        QueryStatement parentStmt = buildParentBaseStatement(queryStatement, parentBranch);
        String parentBaseSql = sqlBuilder.buildOntologySql(parentStmt);

        if (StringUtils.isBlank(rawOntologySql) || StringUtils.isBlank(parentBaseSql)) {
            return skipped("failed to generate base ontology SQL", parentModelName, unsafeModels);
        }

        String whereSql = whereExpr.toString();
        String fanKeysSql = buildFanKeysSql(primaryKeys, rawOntologySql, whereSql);

        // Prepare outer SELECT over s2_parent_base (without WHERE), expand metric expressions first
        plainSelect.setWhere(null);
        plainSelect.setFromItem(new Table(PARENT_BASE_CTE));
        String rawOuterSql = plainSelect.toString();

        String expandedOuterSql = parentMetricExprs.isEmpty()
                ? rawOuterSql
                : SqlReplaceHelper.replaceSqlByExpression(
                        PARENT_BASE_CTE, rawOuterSql, parentMetricExprs);

        String joinOnClause = buildPkJoinCondition(primaryKeys);
        String finalSql;
        if (sqlQuery.isSupportWith()) {
            String outerWithJoin = expandedOuterSql.replaceFirst(
                    "(?i)\\bFROM\\s+" + PARENT_BASE_CTE + "\\b",
                    Matcher.quoteReplacement("FROM " + PARENT_BASE_CTE
                            + " INNER JOIN " + FAN_KEYS_CTE + " ON " + joinOnClause));
            List<String> ctes = new ArrayList<>();
            ctes.add(FAN_KEYS_CTE + " AS (" + fanKeysSql + ")");
            ctes.add(PARENT_BASE_CTE + " AS (" + parentBaseSql + ")");
            if (StringUtils.isNotBlank(prepared.wrappedCteName)
                    && StringUtils.isNotBlank(prepared.wrappedOuterSql)) {
                ctes.add(prepared.wrappedCteName + " AS (" + outerWithJoin + ")");
                finalSql = "WITH " + String.join(",\n", ctes) + "\n" + prepared.wrappedOuterSql;
            } else {
                finalSql = "WITH " + String.join(",\n", ctes) + "\n" + outerWithJoin;
            }
        } else {
            if (StringUtils.isNotBlank(prepared.wrappedCteName)) {
                return skipped("engine does not support WITH CTE for wrapped aggregated CTE",
                        parentModelName, unsafeModels);
            }
            String inlineFrom = "FROM (" + parentBaseSql + ") " + PARENT_BASE_CTE
                    + " INNER JOIN (" + fanKeysSql + ") " + FAN_KEYS_CTE
                    + " ON " + joinOnClause;
            finalSql = expandedOuterSql.replaceFirst(
                    "(?i)\\bFROM\\s+" + PARENT_BASE_CTE + "\\b",
                    Matcher.quoteReplacement(inlineFrom));
        }

        String reason = "parent [" + parentModelName + "] guarded against 1:N fan-out from "
                + unsafeModels + " via PK " + primaryKeys;
        PipelineTrace.span("TRANSLATING", "ParentGrainFanOutRewrite", "SQL", () -> {
            PipelineTrace.attr("parentModel", parentModelName);
            PipelineTrace.attr("unsafeModels", unsafeModels);
            PipelineTrace.attr("primaryKeys", primaryKeys);
            PipelineTrace.attr("supportWith", sqlQuery.isSupportWith());
            PipelineTrace.summary("已触发 1:N 父粒度半连接防扇出重写 (" + parentModelName + ")");
            PipelineTrace.sql("父粒度半连接重写 SQL", finalSql);
        });

        log.info("ParentGrainFanOutRewriter rewrote query: {}", reason);
        return RewriteResult.builder()
                .status(Status.REWRITTEN)
                .sql(finalSql)
                .reason(reason)
                .parentModel(parentModelName)
                .unsafeModels(unsafeModels)
                .primaryKeys(primaryKeys)
                .build();
    }

    private Set<String> collectQueriedModels(OntologyQuery ontologyQuery, Ontology ontology) {
        Set<String> models = new LinkedHashSet<>();
        if (ontologyQuery.getModelMap() != null) {
            ontologyQuery.getModelMap().keySet().stream()
                    .filter(m -> ontology.getModelMap().containsKey(m))
                    .forEach(models::add);
        }
        if (ontologyQuery.getMetricMap() != null) {
            ontologyQuery.getMetricMap().entrySet().stream()
                    .filter(e -> CollectionUtils.isNotEmpty(e.getValue()))
                    .map(Map.Entry::getKey)
                    .filter(m -> ontology.getModelMap().containsKey(m))
                    .forEach(models::add);
        }
        if (ontologyQuery.getDimensionMap() != null) {
            ontologyQuery.getDimensionMap().entrySet().stream()
                    .filter(e -> CollectionUtils.isNotEmpty(e.getValue()))
                    .map(Map.Entry::getKey)
                    .filter(m -> ontology.getModelMap().containsKey(m))
                    .forEach(models::add);
        }
        return models;
    }

    private List<String> extractPrimaryKeys(ModelResp model) {
        if (model == null || CollectionUtils.isEmpty(model.getIdentifiers())) {
            return Collections.emptyList();
        }
        LinkedHashSet<String> pks = new LinkedHashSet<>();
        for (Identify id : model.getIdentifiers()) {
            if (id == null || StringUtils.isBlank(id.getType())) {
                continue;
            }
            try {
                if (IdentifyType.valueOf(id.getType()) == IdentifyType.primary) {
                    String field = StringUtils.firstNonBlank(
                            id.getFieldName(), id.getBizName(), id.getName());
                    if (StringUtils.isNotBlank(field)) {
                        pks.add(MultiFactQueryPlanner.normalizeRaw(field));
                    }
                }
            } catch (Exception ignored) {
                // ignore unknown identify type
            }
        }
        return new ArrayList<>(pks);
    }

    private boolean hasPartitionTimeDimension(String modelName, ModelResp model,
            Ontology ontology) {
        if (model.getModelDetail() != null
                && CollectionUtils.isNotEmpty(model.getModelDetail().getDimensions())) {
            for (Dimension dim : model.getModelDetail().getDimensions()) {
                if (dim != null && DimensionType.partition_time == dim.getType()) {
                    return true;
                }
            }
        }
        List<DimSchemaResp> schemaDims = ontology.getDimensionMap().get(modelName);
        if (CollectionUtils.isNotEmpty(schemaDims)) {
            for (DimSchemaResp dim : schemaDims) {
                if (dim != null && DimensionType.partition_time == dim.getType()) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean hasValidFanOutPath(String parentModelName, List<String> primaryKeys,
            Set<String> safeReachable, List<String> unsafeModels, Ontology ontology) {
        Set<String> normPks = primaryKeys.stream()
                .map(MultiFactQueryPlanner::normalize)
                .collect(Collectors.toSet());
        Set<String> unsafeSet = new HashSet<>(unsafeModels);

        // Build undirected adjacency list over joinRelations and verify connectivity to unsafeModels
        Map<String, List<JoinRelation>> adj = new HashMap<>();
        for (JoinRelation rel : ontology.getJoinRelations()) {
            if (rel == null || StringUtils.isBlank(rel.getLeft())
                    || StringUtils.isBlank(rel.getRight())) {
                continue;
            }
            adj.computeIfAbsent(rel.getLeft(), k -> new ArrayList<>()).add(rel);
            adj.computeIfAbsent(rel.getRight(), k -> new ArrayList<>()).add(rel);
        }

        // BFS from parentModelName to verify unsafeModels are connected in the join graph
        Set<String> visited = new HashSet<>();
        Queue<String> queue = new ArrayDeque<>();
        visited.add(parentModelName);
        queue.add(parentModelName);
        boolean foundUnsafeTarget = false;
        boolean foundPkFanOutEdge = false;
        boolean foundAnyFanOutLeavingSafe = false;

        while (!queue.isEmpty()) {
            String curr = queue.poll();
            for (JoinRelation rel : adj.getOrDefault(curr, Collections.emptyList())) {
                boolean leftToRight = curr.equalsIgnoreCase(rel.getLeft());
                String next = leftToRight ? rel.getRight() : rel.getLeft();
                boolean safeEdge = planner.canTraverseWithoutFanOut(rel, leftToRight, ontology);
                if (!safeEdge && safeReachable.contains(curr) && !safeReachable.contains(next)) {
                    foundAnyFanOutLeavingSafe = true;
                    if (curr.equalsIgnoreCase(parentModelName)
                            && joinUsesPrimaryKey(rel, leftToRight, normPks)) {
                        foundPkFanOutEdge = true;
                    }
                }
                if (visited.add(next)) {
                    if (unsafeSet.contains(next)) {
                        foundUnsafeTarget = true;
                    }
                    queue.add(next);
                }
            }
        }
        if (!foundUnsafeTarget || !foundAnyFanOutLeavingSafe) {
            return false;
        }
        // If there is a direct fan-out edge leaving parentModelName, confirm it joins on M's PK.
        // If fan-out leaves via an N:1 ancestor in safeReachable (M -N:1-> A -1:N-> Child),
        // M's own PK still uniquely identifies rows of M in s2_parent_base.
        boolean hasDirectEdgeFromParentToOutsideSafe = false;
        for (JoinRelation rel : adj.getOrDefault(parentModelName, Collections.emptyList())) {
            boolean leftToRight = parentModelName.equalsIgnoreCase(rel.getLeft());
            String next = leftToRight ? rel.getRight() : rel.getLeft();
            if (!safeReachable.contains(next)
                    && !planner.canTraverseWithoutFanOut(rel, leftToRight, ontology)) {
                hasDirectEdgeFromParentToOutsideSafe = true;
                break;
            }
        }
        return !hasDirectEdgeFromParentToOutsideSafe || foundPkFanOutEdge;
    }

    private boolean joinUsesPrimaryKey(JoinRelation rel, boolean leftToRight, Set<String> normPks) {
        if (rel == null || CollectionUtils.isEmpty(rel.getJoinCondition())) {
            return false;
        }
        for (Triple<String, String, String> cond : rel.getJoinCondition()) {
            if (!"=".equals(StringUtils.trim(cond.getMiddle()))) {
                continue;
            }
            String parentSideCol = leftToRight ? cond.getLeft() : cond.getRight();
            if (normPks.contains(MultiFactQueryPlanner.normalize(parentSideCol))) {
                return true;
            }
        }
        return false;
    }

    private void stripFromTableQualifiers(PlainSelect plainSelect, String datasetTable) {
        Set<String> tableRefs = new HashSet<>();
        if (StringUtils.isNotBlank(datasetTable)) {
            tableRefs.add(MultiFactQueryPlanner.normalize(datasetTable));
        }
        if (plainSelect.getFromItem() instanceof Table) {
            Table fromTable = (Table) plainSelect.getFromItem();
            if (StringUtils.isNotBlank(fromTable.getName())) {
                tableRefs.add(MultiFactQueryPlanner.normalize(fromTable.getName()));
            }
            if (fromTable.getAlias() != null
                    && StringUtils.isNotBlank(fromTable.getAlias().getName())) {
                tableRefs.add(MultiFactQueryPlanner.normalize(fromTable.getAlias().getName()));
            }
        }
        if (tableRefs.isEmpty()) {
            return;
        }
        ExpressionVisitorAdapter stripper = new ExpressionVisitorAdapter() {
            @Override
            public void visit(Column column) {
                if (column != null && column.getTable() != null
                        && StringUtils.isNotBlank(column.getTable().getName())
                        && tableRefs.contains(
                                MultiFactQueryPlanner.normalize(column.getTable().getName()))) {
                    column.setTable(null);
                }
            }
        };
        if (plainSelect.getSelectItems() != null) {
            for (SelectItem<?> item : plainSelect.getSelectItems()) {
                if (item.getExpression() != null) {
                    item.getExpression().accept(stripper);
                }
            }
        }
        if (plainSelect.getWhere() != null) {
            plainSelect.getWhere().accept(stripper);
        }
        if (plainSelect.getGroupBy() != null
                && plainSelect.getGroupBy().getGroupByExpressionList() != null) {
            for (Object obj : plainSelect.getGroupBy().getGroupByExpressionList()) {
                if (obj instanceof Expression) {
                    ((Expression) obj).accept(stripper);
                }
            }
        }
        if (plainSelect.getHaving() != null) {
            plainSelect.getHaving().accept(stripper);
        }
        if (plainSelect.getOrderByElements() != null) {
            for (OrderByElement ob : plainSelect.getOrderByElements()) {
                if (ob.getExpression() != null) {
                    ob.getExpression().accept(stripper);
                }
            }
        }
    }

    private Set<String> collectMetricColumnNames(Set<MetricSchemaResp> metrics) {
        Set<String> names = new HashSet<>();
        if (CollectionUtils.isEmpty(metrics)) {
            return names;
        }
        for (MetricSchemaResp metric : metrics) {
            if (StringUtils.isNotBlank(metric.getBizName())) {
                names.add(MultiFactQueryPlanner.normalize(metric.getBizName()));
            }
            if (StringUtils.isNotBlank(metric.getName())) {
                names.add(MultiFactQueryPlanner.normalize(metric.getName()));
            }
        }
        return names;
    }

    private void scanAggregates(Expression expr, Set<String> metricColumns,
            AggregateScanResult result) {
        if (expr == null) {
            return;
        }
        expr.accept(new ExpressionVisitorAdapter() {
            @Override
            public void visit(AnalyticExpression analyticExpression) {
                // handled separately by containsSubqueryOrWindow
            }

            @Override
            public void visit(ParenthesedSelect parenthesedSelect) {
                // handled separately by containsSubqueryOrWindow
            }

            @Override
            public void visit(Function function) {
                if (planner.isAggregateFunction(function)) {
                    Set<String> argCols = new LinkedHashSet<>();
                    if (function.getParameters() != null) {
                        for (Object param : function.getParameters()) {
                            if (param instanceof Expression) {
                                planner.collectColumnNames((Expression) param, argCols);
                            }
                        }
                    }
                    if (argCols.isEmpty()) {
                        result.hasBareOrConstantAggregate = true;
                        return;
                    }
                    for (String col : argCols) {
                        if (metricColumns.contains(MultiFactQueryPlanner.normalize(col))) {
                            result.hasParentMetricAggregate = true;
                        }
                    }
                    return;
                }
                super.visit(function);
            }
        });
    }

    private boolean isColumnInModelSet(String columnName, Set<String> modelNames,
            Ontology ontology) {
        String normCol = MultiFactQueryPlanner.normalize(columnName);
        for (String modelName : modelNames) {
            ModelResp model = ontology.getModelMap().get(modelName);
            if (model == null) {
                continue;
            }
            if (findDimensionInModelIncludingFields(modelName, normCol, ontology) != null
                    || planner.modelHasRawFieldOrIdentifier(model, normCol)) {
                return true;
            }
        }
        return false;
    }

    private boolean bindColumnToSafeBranch(String columnName, FactBranchPlan branch,
            Ontology ontology, Map<String, List<String>> safePaths) {
        if (planner.bindColumnToBranch(columnName, branch, ontology, safePaths)) {
            return true;
        }
        // Also support underlying raw fields of derived dimensions (expanded by DimExpressionParser)
        String normCol = MultiFactQueryPlanner.normalize(columnName);
        for (String modelName : branch.getReachableModels()) {
            DimSchemaResp matched = findDimensionInModelIncludingFields(modelName, normCol,
                    ontology);
            if (matched != null) {
                if (safePaths != null && safePaths.containsKey(modelName)) {
                    branch.getRequiredModels().addAll(safePaths.get(modelName));
                } else {
                    branch.getRequiredModels().add(modelName);
                }
                DimSchemaResp copy = planner.copyDimWithFields(matched);
                branch.getRequiredDimensions()
                        .computeIfAbsent(modelName, k -> new LinkedHashSet<>())
                        .add(copy);
                return true;
            }
        }
        return false;
    }

    private DimSchemaResp findDimensionInModelIncludingFields(String modelName, String normCol,
            Ontology ontology) {
        DimSchemaResp direct = planner.findDimensionInModel(modelName, normCol, ontology);
        if (direct != null) {
            return direct;
        }
        List<DimSchemaResp> dims = ontology.getDimensionMap().get(modelName);
        if (CollectionUtils.isEmpty(dims)) {
            return null;
        }
        for (DimSchemaResp dim : dims) {
            if (CollectionUtils.isNotEmpty(dim.getFields())) {
                for (String f : dim.getFields()) {
                    if (normCol.equals(MultiFactQueryPlanner.normalize(f))) {
                        return dim;
                    }
                }
            }
        }
        return null;
    }

    private void addPrimaryKeyDimension(Map<String, Set<DimSchemaResp>> dimMap,
            String parentModelName, String pkField, Ontology ontology) {
        String normPk = MultiFactQueryPlanner.normalize(pkField);
        DimSchemaResp matched = findDimensionInModelIncludingFields(parentModelName, normPk,
                ontology);
        if (matched != null) {
            DimSchemaResp copy = planner.copyDimWithFields(matched);
            copy.getFields().add(pkField);
            dimMap.computeIfAbsent(parentModelName, k -> new LinkedHashSet<>()).add(copy);
        } else {
            DimSchemaResp synthetic = new DimSchemaResp();
            synthetic.setBizName(pkField);
            synthetic.setName(pkField);
            synthetic.setExpr(pkField);
            synthetic.getFields().add(pkField);
            dimMap.computeIfAbsent(parentModelName, k -> new LinkedHashSet<>()).add(synthetic);
        }
    }

    private QueryStatement buildRawFilterStatement(QueryStatement original, String parentModelName,
            List<String> primaryKeys, Set<String> whereColumns) {
        Ontology ontology = original.getOntology();
        OntologyQuery origOq = original.getOntologyQuery();

        OntologyQuery rawOq = new OntologyQuery();
        rawOq.setAggOption(origOq.getAggOption());
        rawOq.setNativeQuery(origOq.isNativeQuery());
        rawOq.setLimit(0L);

        // Include all models from original OntologyQuery so SqlBuilder builds the exact same join graph
        for (Map.Entry<String, ModelResp> entry : origOq.getModelMap().entrySet()) {
            rawOq.getModelMap().put(entry.getKey(), entry.getValue());
        }
        if (!rawOq.getModelMap().containsKey(parentModelName)) {
            ModelResp parentModel = ontology.getModelMap().get(parentModelName);
            if (parentModel != null) {
                rawOq.getModelMap().put(parentModelName, parentModel);
            }
        }

        // Project parent primary keys exclusively from parentModelName
        Set<String> normPkFields = new HashSet<>();
        for (String pk : primaryKeys) {
            normPkFields.add(MultiFactQueryPlanner.normalize(pk));
            addPrimaryKeyDimension(rawOq.getDimensionMap(), parentModelName, pk, ontology);
        }

        // Bind every WHERE column into rawOq without letting non-parent models overwrite PK projection
        for (String col : whereColumns) {
            String normCol = MultiFactQueryPlanner.normalize(col);
            if (normPkFields.contains(normCol)) {
                continue;
            }
            if (!bindWhereColumnToRawQuery(col, normCol, normPkFields, parentModelName,
                    origOq, rawOq, ontology)) {
                return null;
            }
        }

        // Final collision check: no non-parent model in rawOq may project a field colliding with M's PK
        for (Map.Entry<String, Set<DimSchemaResp>> entry : rawOq.getDimensionMap().entrySet()) {
            if (entry.getKey().equalsIgnoreCase(parentModelName)
                    || CollectionUtils.isEmpty(entry.getValue())) {
                continue;
            }
            for (DimSchemaResp dim : entry.getValue()) {
                if (CollectionUtils.isNotEmpty(dim.getFields())) {
                    for (String f : dim.getFields()) {
                        if (normPkFields.contains(MultiFactQueryPlanner.normalize(f))) {
                            return null;
                        }
                    }
                }
            }
        }

        QueryStatement rawStmt = new QueryStatement();
        rawStmt.setDataSetId(original.getDataSetId());
        rawStmt.setDataSetName(original.getDataSetName());
        rawStmt.setOntology(ontology);
        rawStmt.setSemanticSchema(original.getSemanticSchema());
        rawStmt.setMinMaxTime(original.getMinMaxTime());
        rawStmt.setEnableOptimize(original.getEnableOptimize());
        rawStmt.setOntologyQuery(rawOq);
        return rawStmt;
    }

    private boolean bindWhereColumnToRawQuery(String col, String normCol, Set<String> normPkFields,
            String parentModelName, OntologyQuery origOq, OntologyQuery rawOq, Ontology ontology) {
        // 1. Prefer dimensions already attributed in original OntologyQuery
        for (Map.Entry<String, Set<DimSchemaResp>> entry : origOq.getDimensionMap().entrySet()) {
            String modelName = entry.getKey();
            if (CollectionUtils.isEmpty(entry.getValue())) {
                continue;
            }
            for (DimSchemaResp dim : entry.getValue()) {
                if (matchesDimension(dim, normCol)) {
                    DimSchemaResp copy = planner.copyDimWithFields(dim);
                    if (!modelName.equalsIgnoreCase(parentModelName)
                            && dimProjectsAnyField(copy, normPkFields)) {
                        continue;
                    }
                    ModelResp model = ontology.getModelMap().get(modelName);
                    if (model != null) {
                        rawOq.getModelMap().put(modelName, model);
                    }
                    rawOq.getDimensionMap()
                            .computeIfAbsent(modelName, k -> new LinkedHashSet<>())
                            .add(copy);
                    return true;
                }
            }
        }

        // 2. Fallback: look across models in rawOq, then all models in ontology
        List<String> searchOrder = new ArrayList<>(rawOq.getModelMap().keySet());
        for (String m : ontology.getModelMap().keySet()) {
            if (!searchOrder.contains(m)) {
                searchOrder.add(m);
            }
        }
        for (String modelName : searchOrder) {
            ModelResp model = ontology.getModelMap().get(modelName);
            if (model == null) {
                continue;
            }
            DimSchemaResp matched = findDimensionInModelIncludingFields(modelName, normCol,
                    ontology);
            if (matched != null) {
                DimSchemaResp copy = planner.copyDimWithFields(matched);
                if (!modelName.equalsIgnoreCase(parentModelName)
                        && dimProjectsAnyField(copy, normPkFields)) {
                    continue;
                }
                rawOq.getModelMap().put(modelName, model);
                rawOq.getDimensionMap()
                        .computeIfAbsent(modelName, k -> new LinkedHashSet<>())
                        .add(copy);
                return true;
            }
            if (planner.modelHasRawFieldOrIdentifier(model, normCol)) {
                DimSchemaResp synthetic = new DimSchemaResp();
                synthetic.setBizName(col);
                synthetic.setName(col);
                synthetic.setExpr(col);
                synthetic.getFields().add(col);
                rawOq.getModelMap().put(modelName, model);
                rawOq.getDimensionMap()
                        .computeIfAbsent(modelName, k -> new LinkedHashSet<>())
                        .add(synthetic);
                return true;
            }
        }
        return false;
    }

    private boolean matchesDimension(DimSchemaResp dim, String normCol) {
        if (dim == null) {
            return false;
        }
        if (normCol.equals(MultiFactQueryPlanner.normalize(dim.getBizName()))
                || normCol.equals(MultiFactQueryPlanner.normalize(dim.getName()))
                || normCol.equals(MultiFactQueryPlanner.normalize(dim.getExpr()))) {
            return true;
        }
        if (CollectionUtils.isNotEmpty(dim.getFields())) {
            for (String f : dim.getFields()) {
                if (normCol.equals(MultiFactQueryPlanner.normalize(f))) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean dimProjectsAnyField(DimSchemaResp dim, Set<String> targetNormFields) {
        if (dim == null || CollectionUtils.isEmpty(dim.getFields())) {
            return false;
        }
        for (String f : dim.getFields()) {
            if (targetNormFields.contains(MultiFactQueryPlanner.normalize(f))) {
                return true;
            }
        }
        return false;
    }

    private QueryStatement buildParentBaseStatement(QueryStatement original,
            FactBranchPlan parentBranch) {
        Ontology ontology = original.getOntology();
        OntologyQuery parentOq = new OntologyQuery();
        parentOq.setAggOption(original.getOntologyQuery().getAggOption());
        parentOq.setNativeQuery(original.getOntologyQuery().isNativeQuery());
        parentOq.setLimit(0L);

        for (String modelName : parentBranch.getRequiredModels()) {
            ModelResp model = ontology.getModelMap().get(modelName);
            if (model != null) {
                parentOq.getModelMap().put(modelName, model);
            }
        }
        parentOq.getMetricMap().put(parentBranch.getFactModelName(), parentBranch.getMetrics());
        for (Map.Entry<String, Set<DimSchemaResp>> entry :
                parentBranch.getRequiredDimensions().entrySet()) {
            parentOq.getDimensionMap().put(entry.getKey(), entry.getValue());
        }

        QueryStatement parentStmt = new QueryStatement();
        parentStmt.setDataSetId(original.getDataSetId());
        parentStmt.setDataSetName(original.getDataSetName());
        parentStmt.setOntology(ontology);
        parentStmt.setSemanticSchema(original.getSemanticSchema());
        parentStmt.setMinMaxTime(original.getMinMaxTime());
        parentStmt.setEnableOptimize(original.getEnableOptimize());
        parentStmt.setOntologyQuery(parentOq);
        return parentStmt;
    }

    private String buildFanKeysSql(List<String> primaryKeys, String rawOntologySql,
            String whereSql) {
        List<String> pkProjections = new ArrayList<>();
        for (int i = 0; i < primaryKeys.size(); i++) {
            pkProjections.add(primaryKeys.get(i) + " AS " + PK_ALIAS_PREFIX + (i + 1));
        }
        return "SELECT DISTINCT " + String.join(", ", pkProjections)
                + " FROM (" + rawOntologySql + ") " + FAN_RAW_ALIAS
                + " WHERE " + whereSql;
    }

    private String buildPkJoinCondition(List<String> primaryKeys) {
        List<String> conds = new ArrayList<>();
        for (int i = 0; i < primaryKeys.size(); i++) {
            conds.add(PARENT_BASE_CTE + "." + primaryKeys.get(i)
                    + " = " + FAN_KEYS_CTE + "." + PK_ALIAS_PREFIX + (i + 1));
        }
        return String.join(" AND ", conds);
    }

    private boolean hasAggregateMetricExpr(String col, Map<String, String> parentMetricExprs) {
        if (parentMetricExprs == null || parentMetricExprs.isEmpty() || StringUtils.isBlank(col)) {
            return false;
        }
        String cleanCol = MultiFactQueryPlanner.normalizeRaw(col);
        String exprSql = parentMetricExprs.get(cleanCol);
        if (exprSql == null) {
            exprSql = parentMetricExprs.get("`" + cleanCol + "`");
        }
        if (StringUtils.isBlank(exprSql)) {
            return false;
        }
        try {
            Expression parsed = net.sf.jsqlparser.parser.CCJSqlParserUtil.parseExpression(exprSql);
            return planner.containsAggregateOrSubqueryOrWindow(parsed);
        } catch (Exception ignored) {
            return false;
        }
    }

    private Map<String, String> filterParentMetricExprs(Set<MetricSchemaResp> parentMetrics,
            Map<String, String> allMetricExprMap) {
        Map<String, String> result = new LinkedHashMap<>();
        if (allMetricExprMap == null || allMetricExprMap.isEmpty()
                || CollectionUtils.isEmpty(parentMetrics)) {
            return result;
        }
        Set<String> metricKeys = parentMetrics.stream()
                .map(MetricSchemaResp::getBizName)
                .filter(StringUtils::isNotBlank)
                .map(MultiFactQueryPlanner::normalize)
                .collect(Collectors.toSet());
        for (Map.Entry<String, String> entry : allMetricExprMap.entrySet()) {
            if (metricKeys.contains(MultiFactQueryPlanner.normalize(entry.getKey()))) {
                String cleanKey = MultiFactQueryPlanner.normalizeRaw(entry.getKey());
                result.put(cleanKey, entry.getValue());
                result.put("`" + cleanKey + "`", entry.getValue());
            }
        }
        return result;
    }

    private static RewriteResult notApplicable(String reason) {
        return RewriteResult.builder()
                .status(Status.NOT_APPLICABLE)
                .reason(reason)
                .build();
    }

    private static RewriteResult skipped(String reason, String parentModel,
            List<String> unsafeModels) {
        log.debug("ParentGrainFanOutRewriter skipped: {}", reason);
        return RewriteResult.builder()
                .status(Status.SKIPPED_UNSAFE)
                .reason(reason)
                .parentModel(parentModel)
                .unsafeModels(unsafeModels)
                .build();
    }

    private static final class AggregateScanResult {
        private boolean hasParentMetricAggregate;
        private boolean hasBareOrConstantAggregate;
    }
}
