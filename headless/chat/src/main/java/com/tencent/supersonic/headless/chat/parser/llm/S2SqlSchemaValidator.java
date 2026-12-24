package com.tencent.supersonic.headless.chat.parser.llm;

import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaItem;
import com.tencent.supersonic.headless.chat.query.llm.s2sql.LLMReq;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import net.sf.jsqlparser.expression.Alias.AliasColumn;
import net.sf.jsqlparser.expression.Expression;
import net.sf.jsqlparser.expression.ExpressionVisitorAdapter;
import net.sf.jsqlparser.parser.CCJSqlParserUtil;
import net.sf.jsqlparser.schema.Column;
import net.sf.jsqlparser.schema.Table;
import net.sf.jsqlparser.statement.Statement;
import net.sf.jsqlparser.statement.select.FromItem;
import net.sf.jsqlparser.statement.select.GroupByElement;
import net.sf.jsqlparser.statement.select.Join;
import net.sf.jsqlparser.statement.select.OrderByElement;
import net.sf.jsqlparser.statement.select.ParenthesedSelect;
import net.sf.jsqlparser.statement.select.PlainSelect;
import net.sf.jsqlparser.statement.select.Select;
import net.sf.jsqlparser.statement.select.SelectItem;
import net.sf.jsqlparser.statement.select.SetOperationList;
import net.sf.jsqlparser.statement.select.WithItem;
import org.apache.commons.collections.CollectionUtils;
import org.apache.commons.lang3.StringUtils;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 轻量级 S2SQL 列校验器，在 LLMSqlParser 内部使用，用于尽早检测虚构或翻译后的列名，并为本地重试构建简洁的纠正反馈。
 */
@Slf4j
public class S2SqlSchemaValidator {

    private static final int MAX_FEEDBACK_COLUMNS = 50;

    private S2SqlSchemaValidator() {
    }

    @Data
    @AllArgsConstructor
    public static class ValidationResult {
        private boolean valid;
        private List<String> unmatchedFields;
        private List<String> unmatchedTables;
        private String error;

        public static ValidationResult ok() {
            return new ValidationResult(true, Collections.emptyList(),
                    Collections.emptyList(), null);
        }

        public static ValidationResult invalid(List<String> unmatchedFields) {
            return new ValidationResult(false, unmatchedFields, Collections.emptyList(), null);
        }

        public static ValidationResult invalidTables(List<String> unmatchedTables) {
            return new ValidationResult(false, Collections.emptyList(), unmatchedTables, null);
        }

        public static ValidationResult syntaxError(String error) {
            return new ValidationResult(false, Collections.emptyList(),
                    Collections.emptyList(), error);
        }

        public List<String> getAllIssues() {
            List<String> issues = new ArrayList<>();
            if (CollectionUtils.isNotEmpty(unmatchedFields)) {
                issues.addAll(unmatchedFields.stream().map(field -> "column:" + field)
                        .collect(Collectors.toList()));
            }
            if (CollectionUtils.isNotEmpty(unmatchedTables)) {
                issues.addAll(unmatchedTables.stream().map(table -> "table:" + table)
                        .collect(Collectors.toList()));
            }
            if (StringUtils.isNotBlank(error)) {
                issues.add(error);
            }
            return issues;
        }
    }

    public static ValidationResult validate(String sql, DataSetSchema dataSetSchema) {
        return validate(sql, dataSetSchema, false);
    }

    public static ValidationResult validate(String sql, DataSetSchema dataSetSchema,
            boolean allowAbbreviationVariants) {
        if (StringUtils.isBlank(sql)) {
            return ValidationResult.ok();
        }
        if (Objects.isNull(dataSetSchema)) {
            return ValidationResult.syntaxError("SCHEMA_UNAVAILABLE");
        }
        List<SchemaElement> allElements = collectSchemaElements(dataSetSchema);
        if (allElements.isEmpty()) {
            return ValidationResult.syntaxError("SCHEMA_UNAVAILABLE");
        }

        Statement statement;
        try {
            statement = CCJSqlParserUtil.parse(sql);
        } catch (Exception e) {
            log.warn("Reject S2SQL because it cannot be parsed: {}, sql: {}",
                    e.getMessage(), StringUtils.normalizeSpace(sql));
            return ValidationResult.syntaxError("SQL_SYNTAX_ERROR");
        }
        if (!(statement instanceof Select)) {
            return ValidationResult.syntaxError("NOT_A_SELECT_STATEMENT");
        }

        Select root = (Select) statement;
        List<PlainSelect> plainSelects = new ArrayList<>();
        Set<String> cteNames = new HashSet<>();
        Set<String> cteColumnAliases = new HashSet<>();
        Map<PlainSelect, Set<String>> cteBodyAliases = new HashMap<>();
        collectSelects(root, plainSelects, cteNames, cteColumnAliases, cteBodyAliases);

        Set<String> validNames = buildValidCandidateNames(allElements, allowAbbreviationVariants)
                .stream().map(S2SqlSchemaValidator::normalizeName)
                .collect(Collectors.toSet());
        Set<String> validTables = buildValidTableNames(dataSetSchema);
        Set<String> unmatchedFields = new LinkedHashSet<>();
        Set<String> unmatchedTables = new LinkedHashSet<>();

        for (PlainSelect plainSelect : plainSelects) {
            validateTables(plainSelect, cteNames, validTables, unmatchedTables);
            Set<String> hiddenCteAliases = cteBodyAliases.getOrDefault(plainSelect,
                    Collections.emptySet());
            Set<String> columns = new LinkedHashSet<>();
            Set<String> aliasEligibleColumns = new LinkedHashSet<>();
            collectColumns(plainSelect, columns, aliasEligibleColumns);
            for (String column : columns) {
                String normalized = normalizeName(column);
                if (StringUtils.isBlank(normalized) || "*".equals(normalized)
                        || (cteColumnAliases.contains(normalized)
                                && !hiddenCteAliases.contains(normalized))
                        || validNames.contains(normalized)) {
                    continue;
                }
                unmatchedFields.add(normalized);
            }
            Set<String> ownAliases = collectOwnSelectAliases(plainSelect);
            for (String column : aliasEligibleColumns) {
                String normalized = normalizeName(column);
                if (StringUtils.isBlank(normalized) || "*".equals(normalized)
                        || ownAliases.contains(normalized)
                        || (cteColumnAliases.contains(normalized)
                                && !hiddenCteAliases.contains(normalized))
                        || validNames.contains(normalized)) {
                    continue;
                }
                unmatchedFields.add(normalized);
            }
        }
        if (!unmatchedFields.isEmpty()) {
            return ValidationResult.invalid(new ArrayList<>(unmatchedFields));
        }
        if (!unmatchedTables.isEmpty()) {
            return ValidationResult.invalidTables(new ArrayList<>(unmatchedTables));
        }
        return ValidationResult.ok();
    }

    private static void collectSelects(Select select, List<PlainSelect> plainSelects,
            Set<String> cteNames, Set<String> cteColumnAliases,
            Map<PlainSelect, Set<String>> cteBodyAliases) {
        if (select == null) {
            return;
        }
        if (CollectionUtils.isNotEmpty(select.getWithItemsList())) {
            for (WithItem withItem : select.getWithItemsList()) {
                Set<String> outputAliases = new LinkedHashSet<>();
                if (withItem != null && withItem.getAlias() != null) {
                    addIfNotBlank(cteNames, normalizeName(withItem.getAlias().getName()));
                    addCteAliasColumns(withItem.getAlias().getAliasColumns(),
                            cteColumnAliases);
                    addCteAliasColumns(withItem.getAlias().getAliasColumns(), outputAliases);
                }
                if (withItem != null) {
                    if (CollectionUtils.isNotEmpty(withItem.getWithItemList())) {
                        for (SelectItem<?> item : withItem.getWithItemList()) {
                            if (item != null) {
                                if (item.getAlias() != null) {
                                    addIfNotBlank(cteColumnAliases,
                                            normalizeName(item.getAlias().getName()));
                                    addIfNotBlank(outputAliases,
                                            normalizeName(item.getAlias().getName()));
                                } else if (item.getExpression() instanceof Column column) {
                                    addIfNotBlank(cteColumnAliases,
                                            normalizeName(column.getColumnName()));
                                    addIfNotBlank(outputAliases,
                                            normalizeName(column.getColumnName()));
                                }
                            }
                        }
                    } else if (withItem.getSelect() != null) {
                        collectProjectionOutputNames(withItem.getSelect(), cteColumnAliases);
                        collectProjectionOutputNames(withItem.getSelect(), outputAliases);
                    }
                    int bodyStart = plainSelects.size();
                    collectSelects(withItem.getSelect(), plainSelects, cteNames, cteColumnAliases,
                            cteBodyAliases);
                    if (!outputAliases.isEmpty()) {
                        for (int i = bodyStart; i < plainSelects.size(); i++) {
                            cteBodyAliases.computeIfAbsent(plainSelects.get(i),
                                    key -> new HashSet<>()).addAll(outputAliases);
                        }
                    }
                }
            }
        }
        if (select instanceof PlainSelect plainSelect) {
            plainSelects.add(plainSelect);
            if (CollectionUtils.isNotEmpty(plainSelect.getSelectItems())) {
                for (SelectItem<?> item : plainSelect.getSelectItems()) {
                    if (item == null) {
                        continue;
                    }
                    Expression expression = item.getExpression();
                    if (expression != null) {
                        collectSubSelects(expression, plainSelects, cteNames, cteColumnAliases,
                                cteBodyAliases);
                    }
                }
            }
            collectSubSelectFromItem(plainSelect.getFromItem(), plainSelects, cteNames,
                    cteColumnAliases, cteBodyAliases);
            if (CollectionUtils.isNotEmpty(plainSelect.getJoins())) {
                for (Join join : plainSelect.getJoins()) {
                    if (join == null) {
                        continue;
                    }
                    collectSubSelectFromItem(join.getRightItem(), plainSelects, cteNames,
                            cteColumnAliases, cteBodyAliases);
                    collectSubSelectsFromExpressions(join.getOnExpressions(), plainSelects,
                            cteNames, cteColumnAliases, cteBodyAliases);
                }
            }
            collectSubSelects(plainSelect.getWhere(), plainSelects, cteNames, cteColumnAliases,
                    cteBodyAliases);
            collectSubSelects(plainSelect.getHaving(), plainSelects, cteNames, cteColumnAliases,
                    cteBodyAliases);
            collectSubSelects(plainSelect.getQualify(), plainSelects, cteNames, cteColumnAliases,
                    cteBodyAliases);
            if (plainSelect.getDistinct() != null
                    && CollectionUtils.isNotEmpty(plainSelect.getDistinct().getOnSelectItems())) {
                for (SelectItem<?> item : plainSelect.getDistinct().getOnSelectItems()) {
                    if (item != null) {
                        collectSubSelects(item.getExpression(), plainSelects, cteNames,
                                cteColumnAliases, cteBodyAliases);
                    }
                }
            }
            collectSubSelectsFromGroupBy(plainSelect.getGroupBy(), plainSelects, cteNames,
                    cteColumnAliases, cteBodyAliases);
            collectSubSelectsFromOrderBy(plainSelect.getOrderByElements(), plainSelects,
                    cteNames, cteColumnAliases, cteBodyAliases);
        } else if (select instanceof SetOperationList setOperationList) {
            if (CollectionUtils.isNotEmpty(setOperationList.getSelects())) {
                for (Select child : setOperationList.getSelects()) {
                    collectSelects(child, plainSelects, cteNames, cteColumnAliases, cteBodyAliases);
                }
            }
            collectSubSelectsFromOrderBy(setOperationList.getOrderByElements(), plainSelects,
                    cteNames, cteColumnAliases, cteBodyAliases);
        } else if (select instanceof ParenthesedSelect parenthesedSelect) {
            collectSelects(parenthesedSelect.getSelect(), plainSelects, cteNames, cteColumnAliases,
                    cteBodyAliases);
        }
    }

    private static void collectSubSelectFromItem(FromItem fromItem,
            List<PlainSelect> plainSelects, Set<String> cteNames, Set<String> cteColumnAliases,
            Map<PlainSelect, Set<String>> cteBodyAliases) {
        if (fromItem instanceof ParenthesedSelect parenthesedSelect) {
            collectSelects(parenthesedSelect.getSelect(), plainSelects, cteNames, cteColumnAliases,
                    cteBodyAliases);
        }
    }

    private static void collectSubSelectsFromGroupBy(GroupByElement groupBy,
            List<PlainSelect> plainSelects, Set<String> cteNames, Set<String> cteColumnAliases,
            Map<PlainSelect, Set<String>> cteBodyAliases) {
        if (groupBy != null && groupBy.getGroupByExpressionList() != null) {
            collectSubSelectsFromExpressions(groupBy.getGroupByExpressionList().getExpressions(),
                    plainSelects, cteNames, cteColumnAliases, cteBodyAliases);
        }
    }

    private static void collectSubSelectsFromOrderBy(List<OrderByElement> orderByElements,
            List<PlainSelect> plainSelects, Set<String> cteNames, Set<String> cteColumnAliases,
            Map<PlainSelect, Set<String>> cteBodyAliases) {
        if (CollectionUtils.isEmpty(orderByElements)) {
            return;
        }
        for (OrderByElement orderBy : orderByElements) {
            if (orderBy != null) {
                collectSubSelects(orderBy.getExpression(), plainSelects, cteNames, cteColumnAliases,
                        cteBodyAliases);
            }
        }
    }

    private static void collectSubSelectsFromExpressions(Iterable<?> expressions,
            List<PlainSelect> plainSelects, Set<String> cteNames, Set<String> cteColumnAliases,
            Map<PlainSelect, Set<String>> cteBodyAliases) {
        if (expressions == null) {
            return;
        }
        for (Object value : expressions) {
            if (value instanceof Expression expression) {
                collectSubSelects(expression, plainSelects, cteNames, cteColumnAliases,
                        cteBodyAliases);
            }
        }
    }

    private static void collectSubSelects(Expression expression,
            List<PlainSelect> plainSelects, Set<String> cteNames, Set<String> cteColumnAliases,
            Map<PlainSelect, Set<String>> cteBodyAliases) {
        if (expression == null) {
            return;
        }
        expression.accept(new ExpressionVisitorAdapter() {
            @Override
            public void visit(ParenthesedSelect subSelect) {
                collectSelects(subSelect.getSelect(), plainSelects, cteNames, cteColumnAliases,
                        cteBodyAliases);
            }

            @Override
            public void visit(Select subSelect) {
                collectSelects(subSelect instanceof ParenthesedSelect parenthesed
                        ? parenthesed.getSelect() : subSelect, plainSelects, cteNames,
                        cteColumnAliases, cteBodyAliases);
            }
        });
    }

    private static void validateTables(PlainSelect plainSelect, Set<String> cteNames,
            Set<String> validTables, Set<String> unmatchedTables) {
        List<FromItem> fromItems = new ArrayList<>();
        if (plainSelect.getFromItem() != null) {
            fromItems.add(plainSelect.getFromItem());
        }
        if (CollectionUtils.isNotEmpty(plainSelect.getJoins())) {
            for (Join join : plainSelect.getJoins()) {
                if (join != null && join.getRightItem() != null) {
                    fromItems.add(join.getRightItem());
                }
            }
        }
        for (FromItem fromItem : fromItems) {
            if (!(fromItem instanceof Table table)) {
                continue;
            }
            String tableName = normalizeName(table.getName());
            if (StringUtils.isBlank(tableName) || cteNames.contains(tableName)
                    || validTables.isEmpty() || validTables.contains(tableName)) {
                continue;
            }
            unmatchedTables.add(tableName);
        }
    }

    private static void addCteAliasColumns(List<AliasColumn> aliasColumns,
            Set<String> cteColumnAliases) {
        if (CollectionUtils.isEmpty(aliasColumns)) {
            return;
        }
        for (AliasColumn aliasColumn : aliasColumns) {
            if (aliasColumn != null) {
                addIfNotBlank(cteColumnAliases, normalizeName(aliasColumn.name));
            }
        }
    }

    private static void collectProjectionOutputNames(Select select, Set<String> outputNames) {
        if (select instanceof PlainSelect plainSelect) {
            if (CollectionUtils.isNotEmpty(plainSelect.getSelectItems())) {
                for (SelectItem<?> item : plainSelect.getSelectItems()) {
                    if (item == null) {
                        continue;
                    }
                    if (item.getAlias() != null) {
                        addIfNotBlank(outputNames, normalizeName(item.getAlias().getName()));
                    }
                }
            }
        } else if (select instanceof ParenthesedSelect parenthesedSelect) {
            collectProjectionOutputNames(parenthesedSelect.getSelect(), outputNames);
        } else if (select instanceof SetOperationList setOperationList
                && CollectionUtils.isNotEmpty(setOperationList.getSelects())) {
            collectProjectionOutputNames(setOperationList.getSelects().get(0), outputNames);
        }
    }

    private static Set<String> collectOwnSelectAliases(PlainSelect plainSelect) {
        Set<String> aliases = new HashSet<>();
        if (CollectionUtils.isEmpty(plainSelect.getSelectItems())) {
            return aliases;
        }
        for (SelectItem<?> item : plainSelect.getSelectItems()) {
            if (item != null && item.getAlias() != null) {
                addIfNotBlank(aliases, normalizeName(item.getAlias().getName()));
            }
        }
        return aliases;
    }

    private static void collectColumns(PlainSelect plainSelect, Set<String> columns,
            Set<String> aliasEligibleColumns) {
        if (CollectionUtils.isNotEmpty(plainSelect.getSelectItems())) {
            for (SelectItem<?> item : plainSelect.getSelectItems()) {
                collectColumns(item == null ? null : item.getExpression(), columns);
            }
        }
        collectColumns(plainSelect.getWhere(), columns);
        collectColumns(plainSelect.getHaving(), aliasEligibleColumns);
        collectColumns(plainSelect.getQualify(), columns);
        if (plainSelect.getDistinct() != null
                && CollectionUtils.isNotEmpty(plainSelect.getDistinct().getOnSelectItems())) {
            for (SelectItem<?> item : plainSelect.getDistinct().getOnSelectItems()) {
                collectColumns(item == null ? null : item.getExpression(), columns);
            }
        }
        if (CollectionUtils.isNotEmpty(plainSelect.getJoins())) {
            for (Join join : plainSelect.getJoins()) {
                if (join != null) {
                    collectColumnsFromExpressions(join.getOnExpressions(), columns);
                    collectColumnsFromExpressions(join.getUsingColumns(), columns);
                }
            }
        }
        GroupByElement groupBy = plainSelect.getGroupBy();
        if (groupBy != null && groupBy.getGroupByExpressionList() != null) {
            collectColumnsFromExpressions(
                    groupBy.getGroupByExpressionList().getExpressions(), aliasEligibleColumns);
        }
        if (CollectionUtils.isNotEmpty(plainSelect.getOrderByElements())) {
            for (OrderByElement orderBy : plainSelect.getOrderByElements()) {
                if (orderBy != null) {
                    collectColumns(orderBy.getExpression(), aliasEligibleColumns);
                }
            }
        }
    }

    private static void collectColumnsFromExpressions(Iterable<?> expressions,
            Set<String> columns) {
        if (expressions == null) {
            return;
        }
        for (Object value : expressions) {
            if (value instanceof Expression expression) {
                collectColumns(expression, columns);
            }
        }
    }

    private static void collectColumns(Expression expression, Set<String> columns) {
        if (expression == null) {
            return;
        }
        expression.accept(new ExpressionVisitorAdapter() {
            @Override
            public void visit(Column column) {
                if (column != null) {
                    addIfNotBlank(columns, column.getColumnName());
                }
            }

            @Override
            public void visit(ParenthesedSelect subSelect) {
                // Nested selects are validated separately with their own aliases.
            }

            @Override
            public void visit(Select subSelect) {
                // Nested selects are validated separately with their own aliases.
            }
        });
    }

    private static Set<String> buildValidTableNames(DataSetSchema dataSetSchema) {
        Set<String> validTables = new HashSet<>();
        SchemaElement dataSet = dataSetSchema.getDataSet();
        if (dataSet != null) {
            addIfNotBlank(validTables, normalizeName(dataSet.getName()));
            addIfNotBlank(validTables, normalizeName(dataSet.getBizName()));
        }
        if (dataSetSchema.getDataSet() != null
                && dataSetSchema.getDataSet().getDataSetId() != null) {
            Long id = dataSetSchema.getDataSet().getDataSetId();
            validTables.add(normalizeName("t_" + id));
            validTables.add(normalizeName("tb_" + id));
        }
        return validTables;
    }

    private static void addIfNotBlank(Set<String> target, String value) {
        if (StringUtils.isNotBlank(value)) {
            target.add(value);
        }
    }

    private static String normalizeName(String value) {
        if (value == null) {
            return "";
        }
        return value.replace("`", "").replace("\"", "").trim().toLowerCase(Locale.ROOT);
    }

    public static String buildRetryFeedback(String failedSql, List<String> unmatchedFields,
            LLMReq llmReq) {
        return buildRetryFeedback(failedSql, ValidationResult.invalid(unmatchedFields), llmReq);
    }

    /**
     * Build correction guidance from the structured validation result. The retry loop and its
     * acceptance rules remain unchanged; only the explanation sent back to the model differs by
     * failure type.
     */
    public static String buildRetryFeedback(String failedSql, ValidationResult validationResult,
            LLMReq llmReq) {
        StringBuilder feedback = new StringBuilder();
        feedback.append("[Retry Correction Feedback] ");
        if (validationResult != null
                && CollectionUtils.isNotEmpty(validationResult.getUnmatchedFields())) {
            feedback.append("Your previous SQL used invalid column(s) not found in Schema: ")
                    .append(validationResult.getUnmatchedFields()).append(".");
        } else if (validationResult != null
                && CollectionUtils.isNotEmpty(validationResult.getUnmatchedTables())) {
            feedback.append("Your previous SQL referenced table(s) not found in Schema: ")
                    .append(validationResult.getUnmatchedTables()).append(".");
        } else if (validationResult != null && StringUtils.equals("SQL_SYNTAX_ERROR",
                validationResult.getError())) {
            feedback.append("Your previous SQL is not valid SQL syntax and could not be parsed.");
        } else if (validationResult != null && StringUtils.equals("NOT_A_SELECT_STATEMENT",
                validationResult.getError())) {
            feedback.append("Your previous SQL is not a SELECT statement; return a valid SELECT query.");
        } else if (validationResult != null && StringUtils.equals("SCHEMA_UNAVAILABLE",
                validationResult.getError())) {
            feedback.append("Schema validation could not check table or column names because the "
                    + "dataset Schema is unavailable or empty.");
        } else if (validationResult != null && StringUtils.isNotBlank(validationResult.getError())) {
            feedback.append("Your previous SQL failed schema validation (")
                    .append(validationResult.getError()).append(").");
        } else {
            feedback.append("Your previous SQL failed schema validation.");
        }
        if (StringUtils.isNotBlank(failedSql)) {
            feedback.append(" Previous SQL: ")
                    .append(StringUtils.normalizeSpace(failedSql))
                    .append(".");
        }
        feedback.append(" Please regenerate the SQL using ONLY the exact standard table and column names from `Schema` ")
                .append("(NEVER translate Chinese/non-English column or table names into English; ")
                .append("ALWAYS wrap non-ASCII identifiers in backticks).");

        List<String> availableColumns = extractAvailableStandardColumns(llmReq);
        if (!availableColumns.isEmpty()) {
            String formattedColumns = availableColumns.stream()
                    .map(name -> "`" + name + "`")
                    .collect(Collectors.joining(", "));
            feedback.append(" Available standard columns: [").append(formattedColumns).append("].");
        }
        return feedback.toString();
    }

    private static List<SchemaElement> collectSchemaElements(DataSetSchema dataSetSchema) {
        List<SchemaElement> allElements = new ArrayList<>();
        if (CollectionUtils.isNotEmpty(dataSetSchema.getMetrics())) {
            allElements.addAll(dataSetSchema.getMetrics());
        }
        if (CollectionUtils.isNotEmpty(dataSetSchema.getDimensions())) {
            allElements.addAll(dataSetSchema.getDimensions());
        }
        if (CollectionUtils.isNotEmpty(dataSetSchema.getTags())) {
            allElements.addAll(dataSetSchema.getTags());
        }
        return allElements;
    }

    private static Set<String> buildValidCandidateNames(List<SchemaElement> elements,
            boolean allowAbbreviationVariants) {
        Set<String> validNames = new HashSet<>();
        Map<String, Set<String>> abbreviationToStandards = new HashMap<>();

        for (SchemaElement element : elements) {
            if (Objects.isNull(element)) {
                continue;
            }
            String standardName = element.getName();
            if (StringUtils.isNotBlank(standardName)) {
                validNames.add(standardName);
                validNames.addAll(SchemaItem.generateVariants(standardName));
                if (allowAbbreviationVariants) {
                    addAbbreviationVariants(standardName, standardName, abbreviationToStandards);
                }
            }
            if (StringUtils.isNotBlank(element.getBizName())) {
                validNames.add(element.getBizName());
            }
            if (CollectionUtils.isNotEmpty(element.getAlias())) {
                for (String alias : element.getAlias()) {
                    if (StringUtils.isBlank(alias)) {
                        continue;
                    }
                    validNames.add(alias);
                    validNames.add(alias.replaceAll("[,;，；]+$", ""));
                    List<String> aliasList = SchemaItem.getAliasList(alias);
                    for (String sub : aliasList) {
                        String trimmed = sub == null ? null : sub.trim();
                        if (StringUtils.isNotBlank(trimmed)) {
                            validNames.add(trimmed);
                            validNames.addAll(SchemaItem.generateVariants(trimmed));
                            if (allowAbbreviationVariants && StringUtils.isNotBlank(standardName)) {
                                addAbbreviationVariants(trimmed, standardName,
                                        abbreviationToStandards);
                            }
                        }
                    }
                }
                if (element.getAlias().size() > 1) {
                    String joinedComma = String.join(",", element.getAlias());
                    validNames.add(joinedComma);
                    validNames.add(joinedComma + ",");
                    String joinedSemi = String.join(";", element.getAlias());
                    validNames.add(joinedSemi);
                    validNames.add(joinedSemi + ";");
                }
            }
        }

        if (allowAbbreviationVariants) {
            abbreviationToStandards.forEach((variant, standardSet) -> {
                if (standardSet.size() == 1) {
                    validNames.add(variant);
                }
            });
        }
        return validNames;
    }

    private static void addAbbreviationVariants(String text, String standardName,
            Map<String, Set<String>> abbreviationToStandards) {
        Set<String> variants = SchemaItem.generateAbbreviationVariants(text);
        for (String variant : variants) {
            if (StringUtils.isNotBlank(variant)) {
                abbreviationToStandards.computeIfAbsent(variant, k -> new HashSet<>())
                        .add(standardName);
            }
        }
    }

    private static List<String> extractAvailableStandardColumns(LLMReq llmReq) {
        if (Objects.isNull(llmReq) || Objects.isNull(llmReq.getSchema())) {
            return Collections.emptyList();
        }
        Set<String> names = new LinkedHashSet<>();
        if (CollectionUtils.isNotEmpty(llmReq.getSchema().getMetrics())) {
            for (SchemaElement metric : llmReq.getSchema().getMetrics()) {
                if (metric != null && StringUtils.isNotBlank(metric.getName())) {
                    names.add(metric.getName());
                }
            }
        }
        if (CollectionUtils.isNotEmpty(llmReq.getSchema().getDimensions())) {
            for (SchemaElement dimension : llmReq.getSchema().getDimensions()) {
                if (dimension != null && StringUtils.isNotBlank(dimension.getName())) {
                    names.add(dimension.getName());
                }
            }
        }
        if (names.size() > MAX_FEEDBACK_COLUMNS) {
            return new ArrayList<>(names).subList(0, MAX_FEEDBACK_COLUMNS);
        }
        return new ArrayList<>(names);
    }
}
