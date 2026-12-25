package com.tencent.supersonic.common.jsqlparser;

import com.tencent.supersonic.common.config.SqlReplaceConfig;
import com.tencent.supersonic.common.pojo.enums.AggOperatorEnum;
import com.tencent.supersonic.common.util.ContextUtils;
import com.tencent.supersonic.common.util.EditDistanceUtils;
import com.tencent.supersonic.common.util.StringUtil;
import lombok.extern.slf4j.Slf4j;
import net.sf.jsqlparser.JSQLParserException;
import net.sf.jsqlparser.expression.AnyComparisonExpression;
import net.sf.jsqlparser.expression.Expression;
import net.sf.jsqlparser.expression.ExpressionVisitorAdapter;
import net.sf.jsqlparser.expression.Function;
import net.sf.jsqlparser.expression.LongValue;
import net.sf.jsqlparser.expression.Parenthesis;
import net.sf.jsqlparser.expression.operators.conditional.AndExpression;
import net.sf.jsqlparser.expression.operators.conditional.OrExpression;
import net.sf.jsqlparser.expression.operators.relational.ComparisonOperator;
import net.sf.jsqlparser.expression.operators.relational.EqualsTo;
import net.sf.jsqlparser.expression.operators.relational.ExpressionList;
import net.sf.jsqlparser.expression.operators.relational.GreaterThan;
import net.sf.jsqlparser.expression.operators.relational.GreaterThanEquals;
import net.sf.jsqlparser.expression.operators.relational.MinorThan;
import net.sf.jsqlparser.expression.operators.relational.MinorThanEquals;
import net.sf.jsqlparser.expression.operators.relational.NotEqualsTo;
import net.sf.jsqlparser.parser.CCJSqlParserUtil;
import net.sf.jsqlparser.schema.Column;
import net.sf.jsqlparser.schema.Table;
import net.sf.jsqlparser.statement.select.*;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.tuple.Pair;
import org.springframework.util.CollectionUtils;

import java.util.*;
import java.util.function.UnaryOperator;

/**
 * Sql Parser replace Helper
 */
@Slf4j
public class SqlReplaceHelper {

    /** 列名/字段名严格替换阈值；无 Spring 配置时回退默认 0.8 */
    public static double columnThreshold() {
        return thresholdConfig(SqlReplaceConfig::getColumnThreshold,
                SqlReplaceConfig.defaultColumnThreshold());
    }

    /** WHERE 维度取值模糊替换阈值；无 Spring 配置时回退默认 0.5 */
    public static double fuzzyThreshold() {
        return thresholdConfig(SqlReplaceConfig::getFuzzyThreshold,
                SqlReplaceConfig.defaultFuzzyThreshold());
    }

    private static double thresholdConfig(
            java.util.function.ToDoubleFunction<SqlReplaceConfig> getter,
            double defaultThreshold) {
        try {
            SqlReplaceConfig config = ContextUtils.getBean(SqlReplaceConfig.class);
            return getter.applyAsDouble(config);
        } catch (Exception e) {
            // Spring 上下文不可用（如纯单元测试）时使用默认值
            return defaultThreshold;
        }
    }

    public static String escapeTableName(String table) {
        return String.format("`%s`", table);
    }

    public static String replaceAggFields(String sql,
            Map<String, Pair<String, String>> fieldNameToAggMap) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);

        if (!(selectStatement instanceof PlainSelect)) {
            return sql;
        }
        ((PlainSelect) selectStatement).getSelectItems().stream().forEach(o -> {
            SelectItem selectExpressionItem = (SelectItem) o;
            if (selectExpressionItem.getExpression() instanceof Function) {
                Function function = (Function) selectExpressionItem.getExpression();
                Column column = (Column) function.getParameters().getExpressions().get(0);
                if (fieldNameToAggMap.containsKey(column.getColumnName())) {
                    Pair<String, String> agg = fieldNameToAggMap.get(column.getColumnName());
                    String field = agg.getKey();
                    String func = agg.getRight();
                    if (AggOperatorEnum.isCountDistinct(func)) {
                        function.setName("count");
                        function.setDistinct(true);
                    } else {
                        function.setName(func);
                    }
                    function.withParameters(new Column(field));
                    if (Objects.nonNull(selectExpressionItem.getAlias())
                            && StringUtils.isNotBlank(field)) {
                        selectExpressionItem.getAlias().setName(field);
                    }
                }
            }
        });
        return selectStatement.toString();
    }

    public static String replaceValue(String sql,
            Map<String, Map<String, String>> filedNameToValueMap) {
        return replaceValue(sql, filedNameToValueMap, true);
    }

    public static String replaceValue(String sql,
            Map<String, Map<String, String>> filedNameToValueMap, boolean exactReplace) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        if (!(selectStatement instanceof PlainSelect)) {
            return sql;
        }
        List<PlainSelect> plainSelects = SqlSelectHelper.getPlainSelect(selectStatement);
        for (PlainSelect plainSelect : plainSelects) {
            Expression where = plainSelect.getWhere();
            FieldValueReplaceVisitor visitor =
                    new FieldValueReplaceVisitor(exactReplace, filedNameToValueMap);
            if (Objects.nonNull(where)) {
                where.accept(visitor);
            }
        }
        return selectStatement.toString();
    }

    public static String replaceFieldNameByValue(String sql,
            Map<String, Set<String>> fieldValueToFieldNames) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        if (!(selectStatement instanceof PlainSelect)) {
            return sql;
        }
        List<PlainSelect> plainSelectList = new ArrayList<>();
        plainSelectList.add((PlainSelect) selectStatement);
        List<PlainSelect> plainSelects = SqlSelectHelper.getPlainSelects(plainSelectList);
        for (PlainSelect plainSelect : plainSelects) {
            Expression where = plainSelect.getWhere();
            FiledNameReplaceVisitor visitor = new FiledNameReplaceVisitor(fieldValueToFieldNames);
            if (Objects.nonNull(where)) {
                where.accept(visitor);
            }
        }
        return selectStatement.toString();
    }

    public static void getFromSelect(FromItem fromItem, List<PlainSelect> plainSelectList) {
        if (!(fromItem instanceof ParenthesedSelect parenthesedSelect)) {
            return;
        }
        Select select = parenthesedSelect.getSelect();
        if (select instanceof PlainSelect plainSelect) {
            plainSelectList.add(plainSelect);
            getFromSelect(plainSelect.getFromItem(), plainSelectList);
        } else if (select instanceof SetOperationList setOperationList) {
            if (!CollectionUtils.isEmpty(setOperationList.getSelects())) {
                setOperationList.getSelects().forEach(subSelectBody -> {
                    if (subSelectBody instanceof PlainSelect subPlainSelect) {
                        plainSelectList.add(subPlainSelect);
                        getFromSelect(subPlainSelect.getFromItem(), plainSelectList);
                    } else if (subSelectBody instanceof ParenthesedSelect subParenthesedSelect) {
                        Select innerSelect = subParenthesedSelect.getSelect();
                        if (innerSelect instanceof PlainSelect innerPlainSelect) {
                            plainSelectList.add(innerPlainSelect);
                            getFromSelect(innerPlainSelect.getFromItem(), plainSelectList);
                        }
                    }
                });
            }
        }
    }

    public static String replaceFields(String sql, Map<String, String> fieldNameMap) {
        return replaceFields(sql, fieldNameMap, false);
    }

    public static String replaceFields(String sql, Map<String, String> fieldNameMap,
            boolean exactReplace) {
        return replaceFields(sql, fieldNameMap, exactReplace, false);
    }

    public static String replaceFieldsPreservingCteAliases(String sql,
            Map<String, String> fieldNameMap) {
        return replaceFields(sql, fieldNameMap, true, true);
    }

    private static String replaceFields(String sql, Map<String, String> fieldNameMap,
            boolean exactReplace, boolean preserveCteAliases) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        preserveCteAliases = preserveCteAliases
                && !CollectionUtils.isEmpty(selectStatement.getWithItemsList());
        // alias field should not be replaced
        Set<String> aliases = SqlSelectHelper.getAliasFields(sql);
        Map<String, String> selectFieldNameMap = new HashMap<>(fieldNameMap);
        aliases.forEach(alias -> {
            String name = SqlSelectHelper.normalizeIdentifier(alias);
            selectFieldNameMap.put(alias, selectFieldNameMap.getOrDefault(name, alias));
        });
        aliases.forEach(alias -> fieldNameMap.put(alias, alias));

        Map<String, Map<String, String>> cteAliases = new HashMap<>();
        if (preserveCteAliases) {
            for (WithItem item : selectStatement.getWithItemsList()) {
                if (item.getAlias() == null) {
                    continue;
                }
                Map<String, String> outputs = new HashMap<>();
                if (!CollectionUtils.isEmpty(item.getWithItemList())) {
                    for (SelectItem<?> column : item.getWithItemList()) {
                        String name = column.getExpression().toString();
                        outputs.put(SqlSelectHelper.normalizeIdentifier(name), name);
                        outputs.put(name, name);
                    }
                } else {
                    Select body = item.getSelect();
                    while (body instanceof ParenthesedSelect) {
                        body = ((ParenthesedSelect) body).getSelect();
                    }
                    if (body instanceof PlainSelect) {
                        for (SelectItem<?> selectItem : ((PlainSelect) body).getSelectItems()) {
                            if (selectItem.getAlias() != null) {
                                String alias = selectItem.getAlias().getName();
                                outputs.put(SqlSelectHelper.normalizeIdentifier(alias), alias);
                                outputs.put(alias, alias);
                            }
                        }
                    }
                }
                cteAliases.put(SqlSelectHelper.normalizeIdentifier(item.getAlias().getName()),
                        outputs);
            }
        }
        Set<Select> plainSelectList = SqlSelectHelper.getAllSelect(selectStatement);
        for (Select plainSelect : plainSelectList) {
            if (plainSelect instanceof PlainSelect) {
                PlainSelect current = (PlainSelect) plainSelect;
                Map<String, String> scopedFields = fieldNameMap;
                Map<String, String> scopedSelectFields = selectFieldNameMap;
                if (current.getFromItem() instanceof Table
                        && CollectionUtils.isEmpty(current.getJoins())) {
                    Table source = (Table) current.getFromItem();
                    Map<String, String> outputs = cteAliases.get(
                            SqlSelectHelper.normalizeIdentifier(source.getName()));
                    if (outputs != null) {
                        scopedFields = new HashMap<>(fieldNameMap);
                        scopedFields.putAll(outputs);
                        scopedSelectFields = new HashMap<>(selectFieldNameMap);
                        scopedSelectFields.putAll(outputs);
                    }
                }
                replaceFieldsInPlainOneSelect(scopedFields, scopedSelectFields, exactReplace,
                        current, !preserveCteAliases);
            }
            if (plainSelect instanceof SetOperationList) {
                if (preserveCteAliases) {
                    List<OrderByElement> orderBy = ((SetOperationList) plainSelect).getOrderByElements();
                    if (!CollectionUtils.isEmpty(orderBy)) {
                        for (OrderByElement element : orderBy) {
                            element.accept(new OrderByReplaceVisitor(fieldNameMap,
                                    selectFieldNameMap, exactReplace));
                        }
                    }
                } else {
                    replaceFieldsInSetOperationList(fieldNameMap, selectFieldNameMap, exactReplace,
                            (SetOperationList) plainSelect);
                }
            }
        }
        return selectStatement.toString();
    }

    private static void replaceFieldsInPlainOneSelect(Map<String, String> fieldNameMap,
            Map<String, String> selectFieldNameMap, boolean exactReplace, PlainSelect plainSelect) {
        replaceFieldsInPlainOneSelect(fieldNameMap, selectFieldNameMap, exactReplace, plainSelect,
                true);
    }

    private static void replaceFieldsInPlainOneSelect(Map<String, String> fieldNameMap,
            Map<String, String> selectFieldNameMap, boolean exactReplace, PlainSelect plainSelect,
            boolean visitSubSelect) {
        // 1. replace where fields
        Expression where = plainSelect.getWhere();
        FieldReplaceVisitor visitor = new FieldReplaceVisitor(fieldNameMap, exactReplace);
        if (Objects.nonNull(where)) {
            where.accept(visitor);
        }

        // 2. replace select fields
        FieldReplaceVisitor selectVisitor = new FieldReplaceVisitor(selectFieldNameMap, exactReplace);
        for (SelectItem selectItem : plainSelect.getSelectItems()) {
            selectItem.accept(selectVisitor);
        }

        if (visitSubSelect && plainSelect.getFromItem() instanceof ParenthesedSelect) {
            ParenthesedSelect parenthesedSelect = (ParenthesedSelect) plainSelect.getFromItem();
            Select select = parenthesedSelect.getSelect();
            if (select instanceof PlainSelect) {
                PlainSelect subPlainSelect = (PlainSelect) select;
                replaceFieldsInPlainOneSelect(fieldNameMap, selectFieldNameMap, exactReplace,
                        subPlainSelect);
            } else if (select instanceof SetOperationList) {
                SetOperationList setOperationList = (SetOperationList) select;
                if (!CollectionUtils.isEmpty(setOperationList.getSelects())) {
                    setOperationList.getSelects().forEach(subSelectBody -> {
                        if (subSelectBody instanceof PlainSelect) {
                            PlainSelect subPlainSelect = (PlainSelect) subSelectBody;
                            replaceFieldsInPlainOneSelect(fieldNameMap, selectFieldNameMap, exactReplace,
                                    subPlainSelect);
                        } else if (subSelectBody instanceof ParenthesedSelect) {
                            replaceFieldsInPlainOneSelect(fieldNameMap, selectFieldNameMap, exactReplace,
                                    ((ParenthesedSelect) subSelectBody).getPlainSelect());
                        }
                    });
                }
            }
        }

        // 3. replace oder by fields
        List<OrderByElement> orderByElements = plainSelect.getOrderByElements();
        if (!CollectionUtils.isEmpty(orderByElements)) {
            for (OrderByElement orderByElement : orderByElements) {
                orderByElement.accept(new OrderByReplaceVisitor(fieldNameMap, selectFieldNameMap,
                        exactReplace));
            }
        }
        // 4. replace group by fields
        GroupByElement groupByElement = plainSelect.getGroupBy();
        if (Objects.nonNull(groupByElement)) {
            groupByElement.accept(new GroupByReplaceVisitor(fieldNameMap, exactReplace));
        }
        // 5. replace having fields
        Expression having = plainSelect.getHaving();
        if (Objects.nonNull(having)) {
            having.accept(new FieldReplaceVisitor(fieldNameMap, selectFieldNameMap, exactReplace));
        }
        List<Join> joins = plainSelect.getJoins();
        if (!CollectionUtils.isEmpty(joins)) {
            for (Join join : joins) {
                if (CollectionUtils.isEmpty(join.getOnExpressions())) {
                    continue;

                }
                join.getOnExpressions().stream().forEach(onExpression -> {
                    onExpression.accept(visitor);
                });
            }
        }
    }


    private static void replaceFieldsInSetOperationList(Map<String, String> fieldNameMap,
            Map<String, String> selectFieldNameMap, boolean exactReplace,
            SetOperationList operationList) {
        List<OrderByElement> orderByElements = operationList.getOrderByElements();
        if (!CollectionUtils.isEmpty(orderByElements)) {
            for (OrderByElement orderByElement : orderByElements) {
                orderByElement.accept(new OrderByReplaceVisitor(fieldNameMap, selectFieldNameMap,
                        exactReplace));
            }
        }
        List<Select> selects = operationList.getSelects();
        if (!CollectionUtils.isEmpty(selects)) {
            for (Select select : selects) {
                if (select instanceof PlainSelect) {
                    replaceFieldsInPlainOneSelect(fieldNameMap, selectFieldNameMap, exactReplace,
                            (PlainSelect) select);
                }
            }
        }
        List<WithItem> withItems = operationList.getWithItemsList();
        if (!CollectionUtils.isEmpty(withItems)) {
            for (WithItem withItem : withItems) {
                Select select = withItem.getSelect();
                if (select instanceof PlainSelect) {
                    replaceFieldsInPlainOneSelect(fieldNameMap, selectFieldNameMap, exactReplace,
                            (PlainSelect) select);
                } else if (select instanceof ParenthesedSelect) {
                    replaceFieldsInPlainOneSelect(fieldNameMap, selectFieldNameMap, exactReplace,
                            select.getPlainSelect());
                }
            }
        }
    }

    public static String replaceFunction(String sql, Map<String, String> functionMap) {
        return replaceFunction(sql, functionMap, null);
    }

    public static String replaceFunction(String sql, Map<String, String> functionMap,
            Map<String, UnaryOperator> functionCall) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        if (!(selectStatement instanceof PlainSelect)) {
            return sql;
        }
        List<PlainSelect> plainSelectList = new ArrayList<>();
        plainSelectList.add((PlainSelect) selectStatement);
        List<PlainSelect> plainSelects = SqlSelectHelper.getPlainSelects(plainSelectList);
        for (PlainSelect plainSelect : plainSelects) {
            replaceFunction(functionMap, functionCall, plainSelect);
        }
        return selectStatement.toString();
    }

    private static void replaceFunction(Map<String, String> functionMap,
            Map<String, UnaryOperator> functionCall, PlainSelect selectBody) {
        PlainSelect plainSelect = selectBody;
        // 1. replace where dataDiff function
        Expression where = plainSelect.getWhere();

        FunctionNameReplaceVisitor visitor =
                new FunctionNameReplaceVisitor(functionMap, functionCall);
        if (Objects.nonNull(where)) {
            where.accept(visitor);
        }
        GroupByElement groupBy = plainSelect.getGroupBy();
        if (Objects.nonNull(groupBy)) {
            GroupByFunctionReplaceVisitor replaceVisitor =
                    new GroupByFunctionReplaceVisitor(functionMap, functionCall);
            groupBy.accept(replaceVisitor);
        }

        for (SelectItem selectItem : plainSelect.getSelectItems()) {
            selectItem.accept(visitor);
        }
        Expression having = plainSelect.getHaving();
        if (Objects.nonNull(having)) {
            replaceHavingFunction(functionMap, having);
        }
        List<OrderByElement> orderByElementList = plainSelect.getOrderByElements();
        replaceOrderByFunction(functionMap, orderByElementList);
    }

    public static String replaceFunction(String sql) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        if (!(selectStatement instanceof PlainSelect)) {
            return sql;
        }
        Expression where = ((PlainSelect) selectStatement).getWhere();
        try {
            Expression expression = SqlRemoveHelper.filteredExpression(where, SqlEditEnum.DATEDIFF);
            ((PlainSelect) selectStatement).setWhere(expression);
        } catch (Exception e) {
            log.info("replaceFunction has an exception:{}", e.toString());
        }

        return selectStatement.toString();
    }

    private static void replaceHavingFunction(Map<String, String> functionMap, Expression having) {
        if (Objects.nonNull(having)) {
            if (having instanceof AndExpression) {
                AndExpression andExpression = (AndExpression) having;
                replaceHavingFunction(functionMap, andExpression.getLeftExpression());
                replaceHavingFunction(functionMap, andExpression.getRightExpression());
            } else if (having instanceof OrExpression) {
                OrExpression orExpression = (OrExpression) having;
                replaceHavingFunction(functionMap, orExpression.getLeftExpression());
                replaceHavingFunction(functionMap, orExpression.getRightExpression());
            } else {
                replaceComparisonOperatorFunction(functionMap, having);
            }
        }
    }

    private static void replaceComparisonOperatorFunction(Map<String, String> functionMap,
            Expression expression) {
        if (Objects.isNull(expression)) {
            return;
        }
        if (expression instanceof GreaterThanEquals) {
            replaceFilterFunction(functionMap, (GreaterThanEquals) expression);
        } else if (expression instanceof GreaterThan) {
            replaceFilterFunction(functionMap, (GreaterThan) expression);
        } else if (expression instanceof MinorThan) {
            replaceFilterFunction(functionMap, (MinorThan) expression);
        } else if (expression instanceof MinorThanEquals) {
            replaceFilterFunction(functionMap, (MinorThanEquals) expression);
        } else if (expression instanceof EqualsTo) {
            replaceFilterFunction(functionMap, (EqualsTo) expression);
        } else if (expression instanceof NotEqualsTo) {
            replaceFilterFunction(functionMap, (NotEqualsTo) expression);
        }
    }

    private static void replaceOrderByFunction(Map<String, String> functionMap,
            List<OrderByElement> orderByElementList) {
        if (Objects.isNull(orderByElementList)) {
            return;
        }
        for (OrderByElement orderByElement : orderByElementList) {
            if (orderByElement.getExpression() instanceof Function) {
                Function function = (Function) orderByElement.getExpression();
                if (functionMap.containsKey(function.getName())) {
                    function.setName(functionMap.get(function.getName()));
                }
            }
        }
    }

    private static <T extends ComparisonOperator> void replaceFilterFunction(
            Map<String, String> functionMap, T comparisonExpression) {
        Expression expression = comparisonExpression.getLeftExpression();
        if (expression instanceof Function) {
            Function function = (Function) expression;
            if (functionMap.containsKey(function.getName())) {
                function.setName(functionMap.get(function.getName()));
            }
        }
    }

    public static String replaceTable(String sql, String tableName) {
        if (StringUtils.isEmpty(tableName)) {
            return sql;
        }
        List<String> withNameList = SqlSelectHelper.getWithName(sql);
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        processSelectBody(selectStatement, tableName, withNameList);
        return selectStatement.toString();
    }

    private static void processSelectBody(Select selectBody, String tableName,
            List<String> withNameList) {
        if (selectBody == null) {
            return;
        }
        List<String> effectiveWithNames = withNameList == null
                ? new ArrayList<>() : new ArrayList<>(withNameList);
        if (!CollectionUtils.isEmpty(selectBody.getWithItemsList())) {
            for (WithItem withItem : selectBody.getWithItemsList()) {
                if (withItem != null && withItem.getAlias() != null
                        && StringUtils.isNotBlank(withItem.getAlias().getName())) {
                    effectiveWithNames.add(withItem.getAlias().getName());
                }
            }
            for (WithItem withItem : selectBody.getWithItemsList()) {
                if (withItem != null && withItem.getSelect() != null) {
                    processSelectBody(withItem.getSelect(), tableName, effectiveWithNames);
                }
            }
        }
        if (selectBody instanceof PlainSelect plainSelect) {
            processPlainSelect(plainSelect, tableName, effectiveWithNames);
        } else if (selectBody instanceof ParenthesedSelect parenthesedSelect) {
            processSelectBody(parenthesedSelect.getSelect(), tableName, effectiveWithNames);
        } else if (selectBody instanceof SetOperationList setOperationList) {
            if (!CollectionUtils.isEmpty(setOperationList.getSelects())) {
                for (Select subSelectBody : setOperationList.getSelects()) {
                    processSelectBody(subSelectBody, tableName, effectiveWithNames);
                }
            }
        }
    }

    private static void processPlainSelect(PlainSelect plainSelect, String tableName,
            List<String> withNameList) {
        if (plainSelect == null) {
            return;
        }
        TableNameReplaceVisitor fromItemVisitor =
                new TableNameReplaceVisitor(tableName, new HashSet<>(withNameList));
        replaceFromItemTable(plainSelect.getFromItem(), tableName, withNameList, fromItemVisitor);

        ExpressionVisitorAdapter subSelectVisitor = new ExpressionVisitorAdapter() {
            @Override
            public void visit(ParenthesedSelect subSelect) {
                if (subSelect != null) {
                    processSelectBody(subSelect.getSelect(), tableName, withNameList);
                }
            }

            @Override
            public void visit(Select subSelect) {
                if (subSelect instanceof ParenthesedSelect parenthesed) {
                    processSelectBody(parenthesed.getSelect(), tableName, withNameList);
                } else {
                    processSelectBody(subSelect, tableName, withNameList);
                }
            }

            @Override
            public void visit(AnyComparisonExpression anyComparisonExpression) {
                if (anyComparisonExpression != null) {
                    processSelectBody(anyComparisonExpression.getSelect(), tableName, withNameList);
                }
            }
        };

        List<Join> joins = plainSelect.getJoins();
        if (!CollectionUtils.isEmpty(joins)) {
            for (Join join : joins) {
                if (join == null) {
                    continue;
                }
                replaceFromItemTable(join.getRightItem(), tableName, withNameList, fromItemVisitor);
                if (!CollectionUtils.isEmpty(join.getOnExpressions())) {
                    for (Expression onExpr : join.getOnExpressions()) {
                        if (onExpr != null) {
                            onExpr.accept(subSelectVisitor);
                        }
                    }
                }
            }
        }

        if (plainSelect.getWhere() != null) {
            plainSelect.getWhere().accept(subSelectVisitor);
        }
        if (plainSelect.getHaving() != null) {
            plainSelect.getHaving().accept(subSelectVisitor);
        }
        if (!CollectionUtils.isEmpty(plainSelect.getSelectItems())) {
            for (SelectItem<?> item : plainSelect.getSelectItems()) {
                if (item != null && item.getExpression() != null) {
                    item.getExpression().accept(subSelectVisitor);
                }
            }
        }
        if (!CollectionUtils.isEmpty(plainSelect.getOrderByElements())) {
            for (OrderByElement orderBy : plainSelect.getOrderByElements()) {
                if (orderBy != null && orderBy.getExpression() != null) {
                    orderBy.getExpression().accept(subSelectVisitor);
                }
            }
        }
    }

    private static void replaceFromItemTable(FromItem fromItem, String tableName,
            List<String> withNameList, TableNameReplaceVisitor fromItemVisitor) {
        if (fromItem == null) {
            return;
        }
        if (fromItem instanceof Table) {
            fromItem.accept(fromItemVisitor);
        } else if (fromItem instanceof ParenthesedSelect parenthesedSelect) {
            processSelectBody(parenthesedSelect.getSelect(), tableName, withNameList);
        } else if (fromItem instanceof ParenthesedFromItem) {
            fromItem.accept(fromItemVisitor);
        }
    }

    public static void replaceSingleTable(PlainSelect plainSelect, String tableName,
            List<String> withNameList) {
        processPlainSelect(plainSelect, tableName, withNameList);
    }

    public static void replaceSubTable(PlainSelect plainSelect, String tableName,
            List<String> withNameList) {
        if (plainSelect == null) {
            return;
        }
        if (plainSelect.getFromItem() instanceof ParenthesedSelect parenthesedSelect) {
            processSelectBody(parenthesedSelect.getSelect(), tableName, withNameList);
        }

        List<Join> joinList = plainSelect.getJoins();
        if (!CollectionUtils.isEmpty(joinList)) {
            joinList.forEach(join -> {
                if (join != null && join.getRightItem() instanceof ParenthesedSelect parenthesed) {
                    processSelectBody(parenthesed.getSelect(), tableName, withNameList);
                }
            });
        }
    }

    public static String replaceAliasFieldName(String sql, Map<String, String> fieldNameMap) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        if (!(selectStatement instanceof PlainSelect)) {
            return sql;
        }
        PlainSelect plainSelect = (PlainSelect) selectStatement;
        FieldAliasReplaceNameVisitor visitor = new FieldAliasReplaceNameVisitor(fieldNameMap);
        for (SelectItem selectItem : plainSelect.getSelectItems()) {
            selectItem.accept(visitor);
        }
        Map<String, String> aliasToActualExpression = visitor.getAliasToActualExpression();
        if (Objects.nonNull(aliasToActualExpression) && !aliasToActualExpression.isEmpty()) {
            return replaceFields(selectStatement.toString(), aliasToActualExpression, true);
        }
        return selectStatement.toString();
    }

    public static String replaceAliasWithBackticks(String sql) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        if (!(selectStatement instanceof PlainSelect)) {
            return sql;
        }
        PlainSelect plainSelect = (PlainSelect) selectStatement;
        FieldAliasReplaceWithBackticksVisitor visitor = new FieldAliasReplaceWithBackticksVisitor();
        for (SelectItem selectItem : plainSelect.getSelectItems()) {
            selectItem.accept(visitor);
        }
        // Replace `order by` and `group by`
        // Get the map of field aliases that have been replaced
        Map<String, String> aliasReplacedMap = visitor.getFieldAliasReplacedMap();

        // If no aliases have been replaced, return the original SQL statement as a string
        if (aliasReplacedMap.isEmpty()) {
            return selectStatement.toString();
        }
        // Order by elements
        List<OrderByElement> orderByElements = selectStatement.getOrderByElements();
        if (!CollectionUtils.isEmpty(orderByElements)) {
            for (OrderByElement orderByElement : orderByElements) {
                orderByElement.accept(new OrderByReplaceVisitor(aliasReplacedMap, true));
            }
        }
        // Group by elements
        GroupByElement groupByElement = plainSelect.getGroupBy();
        if (Objects.nonNull(groupByElement)) {
            groupByElement.accept(new GroupByReplaceVisitor(aliasReplacedMap, true));
        }
        // Alias columns
        for (SelectItem<?> selectItem : plainSelect.getSelectItems()) {
            if (selectItem.getExpression() instanceof Column) {
                replaceColumn((Column) selectItem.getExpression(), aliasReplacedMap, true);
            }
        }
        // Having
        Expression having = plainSelect.getHaving();
        if (Objects.nonNull(having)) {
            ExpressionReplaceVisitor expressionReplaceVisitor =
                    new ExpressionReplaceVisitor(aliasReplacedMap);
            having.accept(expressionReplaceVisitor);
        }
        return selectStatement.toString();
    }

    public static String replaceAlias(String sql) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        if (!(selectStatement instanceof PlainSelect)) {
            return sql;
        }
        PlainSelect plainSelect = (PlainSelect) selectStatement;
        FunctionAliasReplaceVisitor visitor = new FunctionAliasReplaceVisitor();
        for (SelectItem selectItem : plainSelect.getSelectItems()) {
            selectItem.accept(visitor);
        }
        Map<String, String> aliasToActualExpression = visitor.getAliasToActualExpression();
        if (Objects.nonNull(aliasToActualExpression) && !aliasToActualExpression.isEmpty()) {
            return replaceFields(selectStatement.toString(), aliasToActualExpression, true);
        }
        return selectStatement.toString();
    }

    public static String replaceHavingValue(String sql,
            Map<String, Map<String, String>> filedNameToValueMap) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        if (!(selectStatement instanceof PlainSelect)) {
            return sql;
        }
        PlainSelect plainSelect = (PlainSelect) selectStatement;
        Expression having = plainSelect.getHaving();
        FieldValueReplaceVisitor visitor = new FieldValueReplaceVisitor(false, filedNameToValueMap);
        if (Objects.nonNull(having)) {
            having.accept(visitor);
        }
        return selectStatement.toString();
    }

    public static Expression distinguishDateDiffFilter(Expression leftExpression,
            Expression expression) {
        if (leftExpression instanceof Function) {
            Function function = (Function) leftExpression;
            if (function.getName().equals(JsqlConstants.DATE_FUNCTION)) {
                ComparisonOperator comparisonOperator = (ComparisonOperator) expression;
                ExpressionList<?> leftExpressions = function.getParameters();
                Column field = (Column) function.getParameters().getExpressions().get(1);
                String columnName = field.getColumnName();
                try {
                    String startDateValue =
                            DateFunctionHelper.getStartDateStr(comparisonOperator, leftExpressions);
                    String endDateValue = DateFunctionHelper.getEndDateValue(leftExpressions);
                    String dateOperator = comparisonOperator.getStringExpression();
                    String endDateOperator = JsqlConstants.rightMap.get(dateOperator);
                    String startDateOperator = JsqlConstants.leftMap.get(dateOperator);

                    String endDateCondExpr =
                            columnName + endDateOperator + StringUtil.getCommaWrap(endDateValue);
                    ComparisonOperator rightExpression = (ComparisonOperator) CCJSqlParserUtil
                            .parseCondExpression(endDateCondExpr);

                    String startDateCondExpr =
                            columnName + StringUtil.getSpaceWrap(startDateOperator)
                                    + StringUtil.getCommaWrap(startDateValue);
                    ComparisonOperator newLeftExpression = (ComparisonOperator) CCJSqlParserUtil
                            .parseCondExpression(startDateCondExpr);

                    AndExpression andExpression =
                            new AndExpression(newLeftExpression, rightExpression);
                    if (JsqlConstants.GREATER_THAN.equals(dateOperator)
                            || JsqlConstants.GREATER_THAN_EQUALS.equals(dateOperator)) {
                        return newLeftExpression;
                    } else {
                        return CCJSqlParserUtil
                                .parseCondExpression("(" + andExpression.toString() + ")");
                    }
                } catch (JSQLParserException e) {
                    log.error("JSQLParserException", e);
                }
            }
            return expression;
        } else {
            return expression;
        }
    }

    private static Select replaceAggAliasOrderbyField(Select selectStatement) {
        if (selectStatement instanceof PlainSelect) {
            PlainSelect plainSelect = (PlainSelect) selectStatement;
            if (Objects.nonNull(plainSelect.getOrderByElements())) {
                Map<String, String> selectNames = new HashMap<>();
                for (int i = 0; i < plainSelect.getSelectItems().size(); i++) {
                    SelectItem<?> f = plainSelect.getSelectItem(i);
                    if (Objects.nonNull(f.getAlias()) && f.getExpression() instanceof Function) {
                        Function function = (Function) f.getExpression();
                        String alias = SqlSelectHelper.normalizeIdentifier(f.getAlias().getName());
                        if (function.getParameters() != null
                                && function.getParameters().size() == 1
                                && function.getParameters().get(0) instanceof Column) {
                            Column column = (Column) function.getParameters().get(0);
                            String colName = SqlSelectHelper.normalizeIdentifier(
                                    column.getColumnName());
                            if (StringUtils.isNotBlank(alias)
                                    && colName.equalsIgnoreCase(alias)) {
                                selectNames.put(alias.toLowerCase(java.util.Locale.ROOT),
                                        String.valueOf(i + 1));
                            }
                        }
                    }
                }
                plainSelect.getOrderByElements().stream().forEach(o -> {
                    if (o.getExpression() instanceof Function) {
                        Function function = (Function) o.getExpression();
                        if (function.getParameters() != null
                                && function.getParameters().size() == 1
                                && function.getParameters().get(0) instanceof Column) {
                            Column column = (Column) function.getParameters().get(0);
                            String colName = SqlSelectHelper.normalizeIdentifier(
                                    column.getColumnName()).toLowerCase(java.util.Locale.ROOT);
                            if (selectNames.containsKey(colName)) {
                                o.setExpression(
                                        new LongValue(selectNames.get(colName)));
                            }
                        }
                    }
                });
            }
            if (plainSelect.getFromItem() instanceof ParenthesedSelect) {
                ParenthesedSelect parenthesedSelect = (ParenthesedSelect) plainSelect.getFromItem();
                parenthesedSelect
                        .setSelect(replaceAggAliasOrderbyField(parenthesedSelect.getSelect()));
            }
            return selectStatement;
        }
        return selectStatement;
    }

    public static String replaceAggAliasOrderbyField(String sql) {
        Select selectStatement = replaceAggAliasOrderbyField(SqlSelectHelper.getSelect(sql));
        return selectStatement.toString();
    }

    public static String replaceExpression(String expr, Map<String, String> replace) {
        Expression expression = QueryExpressionReplaceVisitor.getExpression(expr);
        if (Objects.nonNull(expression)) {
            if (expression instanceof Column && replace.containsKey(expr)) {
                return replace.get(expr);
            }
            ExpressionReplaceVisitor expressionReplaceVisitor =
                    new ExpressionReplaceVisitor(replace);
            expression.accept(expressionReplaceVisitor);
            return expression.toString();
        }
        return expr;
    }

    public static String replaceSqlByExpression(String tableName, String sql,
            Map<String, String> replace) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        List<PlainSelect> plainSelectList = new ArrayList<>();
        if (selectStatement instanceof PlainSelect) {
            // if with statement exists, replace expression in the with statement.
            if (!CollectionUtils.isEmpty(selectStatement.getWithItemsList())) {
                selectStatement.getWithItemsList().forEach(withItem -> {
                    plainSelectList.add(withItem.getSelect().getPlainSelect());
                });
            }
            plainSelectList.add((PlainSelect) selectStatement);
        } else if (selectStatement instanceof SetOperationList) {
            SetOperationList setOperationList = (SetOperationList) selectStatement;
            if (!CollectionUtils.isEmpty(setOperationList.getSelects())) {
                setOperationList.getSelects().forEach(subSelectBody -> {
                    PlainSelect subPlainSelect = (PlainSelect) subSelectBody;
                    plainSelectList.add(subPlainSelect);
                });
            }
            List<Select> selects = setOperationList.getSelects();
            if (!CollectionUtils.isEmpty(selects)) {
                for (Select select : selects) {
                    if (select instanceof PlainSelect) {
                        plainSelectList.add((PlainSelect) select);
                    }
                }
            }
            List<WithItem> withItems = setOperationList.getWithItemsList();
            if (!CollectionUtils.isEmpty(withItems)) {
                for (WithItem withItem : withItems) {
                    Select select = withItem.getSelect();
                    if (select instanceof PlainSelect) {
                        plainSelectList.add((PlainSelect) select);
                    } else if (select instanceof ParenthesedSelect) {
                        plainSelectList.add(select.getPlainSelect());
                    }
                }
            }
        } else {
            return sql;
        }

        List<PlainSelect> plainSelects = SqlSelectHelper.getPlainSelects(plainSelectList);
        for (PlainSelect plainSelect : plainSelects) {
            rewritePlainSelectByExpressions(plainSelect, tableName, replace);
        }
        return selectStatement.toString();
    }

    /**
     * Same as {@link #replaceSqlByExpression(String, String, Map)}, but also rewrites
     * {@code PlainSelect}s inside FROM/JOIN derived tables whose own FROM is directly
     * {@code tableName}. Only the metric-expression stage opts into this deeper traversal;
     * existing callers keep the original top-level behavior.
     */
    public static String replaceSqlByExpressionIncludingDerivedTables(String tableName,
            String sql, Map<String, String> replace) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        if (!(selectStatement instanceof PlainSelect)
                && !(selectStatement instanceof SetOperationList)) {
            return sql;
        }
        for (PlainSelect plainSelect : collectPlainSelectsRecursively(selectStatement)) {
            rewriteDirectPlainSelectByExpressions(plainSelect, tableName, replace);
        }
        return selectStatement.toString();
    }

    private static void rewritePlainSelectByExpressions(PlainSelect plainSelect, String tableName,
            Map<String, String> replace) {
        if (!isTargetTable(plainSelect, tableName)) {
            return;
        }
        rewritePlainSelectContents(plainSelect, replace);
    }

    private static void rewriteDirectPlainSelectByExpressions(PlainSelect plainSelect,
            String tableName, Map<String, String> replace) {
        if (!isDirectTable(plainSelect, tableName)) {
            return;
        }
        rewritePlainSelectContents(plainSelect, replace);
    }

    private static void rewritePlainSelectContents(PlainSelect plainSelect,
            Map<String, String> replace) {
        moveAggregatedMetricsFromWhereToHaving(plainSelect, replace);
        replacePlainSelectByExpr(plainSelect, replace);
        removeAggregatedMetricsFromGroupBy(plainSelect, replace);
        if (SqlSelectHelper.hasAggregateFunction(plainSelect)) {
            SqlSelectHelper.addMissingGroupby(plainSelect);
        }
    }

    /**
     * Legacy resolution unwraps a derived-table wrapper. Keep this for existing callers only;
     * the deep path must not use it because an outer query reading a derived alias is outside
     * the base-table metric namespace.
     */
    private static boolean isTargetTable(PlainSelect plainSelect, String tableName) {
        if (Objects.isNull(plainSelect) || Objects.isNull(plainSelect.getFromItem())) {
            return false;
        }
        Table table = SqlSelectHelper.getTable(plainSelect.getFromItem());
        return table != null && tableName.equals(table.getName());
    }

    /**
     * Do not replace this with {@link SqlSelectHelper#getTable(FromItem)}: it unwraps
     * {@code ParenthesedSelect}, which would make the outer query look like a direct base-table
     * query and rewrite derived-table output aliases.
     */
    private static boolean isDirectTable(PlainSelect plainSelect, String tableName) {
        if (Objects.isNull(plainSelect) || Objects.isNull(plainSelect.getFromItem())) {
            return false;
        }
        if (!(plainSelect.getFromItem() instanceof Table)) {
            return false;
        }
        Table table = (Table) plainSelect.getFromItem();
        return tableName.equals(table.getName());
    }

    /**
     * Lifts top-level conjunctive (AND) predicates in WHERE that exclusively filter on aggregated
     * metrics (e.g. {@code WHERE year_time = 2024 AND revenue > 25000000000} where {@code revenue}
     * expands to {@code SUM(revenue)}) into HAVING, preventing guaranteed illegal SQL such as
     * {@code WHERE ... AND SUM(revenue) > ...}.
     */
    public static String moveAggregatedMetricsFromWhereToHaving(String tableName, String sql,
            Map<String, String> replace) {
        if (StringUtils.isBlank(sql) || CollectionUtils.isEmpty(replace)) {
            return sql;
        }
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        List<PlainSelect> plainSelectList = extractTopLevelPlainSelects(selectStatement);
        if (plainSelectList.isEmpty()) {
            return sql;
        }
        boolean modified = false;
        List<PlainSelect> plainSelects = SqlSelectHelper.getPlainSelects(plainSelectList);
        for (PlainSelect plainSelect : plainSelects) {
            if (Objects.nonNull(plainSelect.getFromItem())) {
                Table table = SqlSelectHelper.getTable(plainSelect.getFromItem());
                if (table != null && tableName.equals(table.getName())) {
                    if (moveAggregatedMetricsFromWhereToHaving(plainSelect, replace)) {
                        modified = true;
                    }
                }
            }
        }
        return modified ? selectStatement.toString() : sql;
    }

    /**
     * Same as {@link #moveAggregatedMetricsFromWhereToHaving(String, String, Map)}, but also
     * processes {@code PlainSelect}s inside FROM/JOIN derived tables.
     */
    public static String moveAggregatedMetricsFromWhereToHavingIncludingDerivedTables(
            String tableName, String sql, Map<String, String> replace) {
        if (StringUtils.isBlank(sql) || CollectionUtils.isEmpty(replace)) {
            return sql;
        }
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        if (Objects.isNull(selectStatement)) {
            return sql;
        }
        boolean modified = false;
        for (PlainSelect plainSelect : collectPlainSelectsRecursively(selectStatement)) {
            if (isDirectTable(plainSelect, tableName)
                    && moveAggregatedMetricsFromWhereToHaving(plainSelect, replace)) {
                modified = true;
            }
        }
        return modified ? selectStatement.toString() : sql;
    }

    private static List<PlainSelect> collectPlainSelectsRecursively(Select selectStatement) {
        List<PlainSelect> plainSelects = new ArrayList<>();
        collectPlainSelectsRecursively(selectStatement, plainSelects,
                Collections.newSetFromMap(new IdentityHashMap<>()));
        return plainSelects;
    }

    private static void collectPlainSelectsRecursively(Select selectStatement,
            List<PlainSelect> plainSelects, Set<PlainSelect> visited) {
        if (selectStatement == null) {
            return;
        }
        if (selectStatement instanceof ParenthesedSelect) {
            collectPlainSelectsRecursively(((ParenthesedSelect) selectStatement).getSelect(),
                    plainSelects, visited);
            return;
        }
        if (selectStatement instanceof PlainSelect) {
            PlainSelect plainSelect = (PlainSelect) selectStatement;
            if (!visited.add(plainSelect)) {
                return;
            }
            plainSelects.add(plainSelect);
            collectWithItems(plainSelect.getWithItemsList(), plainSelects, visited);
            collectFromItem(plainSelect.getFromItem(), plainSelects, visited);
            collectJoinSelects(plainSelect.getJoins(), plainSelects, visited);
            collectExpressionSubqueries(plainSelect, plainSelects, visited);
            return;
        }
        if (selectStatement instanceof SetOperationList) {
            SetOperationList setOperationList = (SetOperationList) selectStatement;
            collectWithItems(setOperationList.getWithItemsList(), plainSelects, visited);
            for (Select branch : setOperationList.getSelects()) {
                collectPlainSelectsRecursively(branch, plainSelects, visited);
            }
        }
    }

    private static void collectWithItems(List<WithItem> withItems,
            List<PlainSelect> plainSelects, Set<PlainSelect> visited) {
        if (CollectionUtils.isEmpty(withItems)) {
            return;
        }
        for (WithItem withItem : withItems) {
            if (withItem != null && withItem.getSelect() != null) {
                collectPlainSelectsRecursively(withItem.getSelect(), plainSelects, visited);
            }
        }
    }

    private static void collectFromItem(FromItem fromItem, List<PlainSelect> plainSelects,
            Set<PlainSelect> visited) {
        if (fromItem instanceof ParenthesedSelect) {
            collectPlainSelectsRecursively((ParenthesedSelect) fromItem, plainSelects, visited);
        }
    }

    private static void collectJoinSelects(List<Join> joins, List<PlainSelect> plainSelects,
            Set<PlainSelect> visited) {
        if (CollectionUtils.isEmpty(joins)) {
            return;
        }
        for (Join join : joins) {
            if (join == null) {
                continue;
            }
            collectFromItem(join.getRightItem(), plainSelects, visited);
            if (!CollectionUtils.isEmpty(join.getOnExpressions())) {
                for (Expression onExpression : join.getOnExpressions()) {
                    collectExpressionSubqueries(onExpression, plainSelects, visited);
                }
            }
        }
    }

    private static void collectExpressionSubqueries(PlainSelect plainSelect,
            List<PlainSelect> plainSelects, Set<PlainSelect> visited) {
        collectExpressionSubqueries(plainSelect.getWhere(), plainSelects, visited);
        collectExpressionSubqueries(plainSelect.getHaving(), plainSelects, visited);
        if (!CollectionUtils.isEmpty(plainSelect.getSelectItems())) {
            for (SelectItem<?> selectItem : plainSelect.getSelectItems()) {
                collectExpressionSubqueries(selectItem.getExpression(), plainSelects, visited);
            }
        }
        if (!CollectionUtils.isEmpty(plainSelect.getOrderByElements())) {
            for (OrderByElement orderByElement : plainSelect.getOrderByElements()) {
                collectExpressionSubqueries(orderByElement.getExpression(), plainSelects,
                        visited);
            }
        }
    }

    private static void collectExpressionSubqueries(Expression expression,
            List<PlainSelect> plainSelects, Set<PlainSelect> visited) {
        if (expression == null) {
            return;
        }
        expression.accept(new ExpressionVisitorAdapter() {
            @Override
            public void visit(Select subSelect) {
                collectPlainSelectsRecursively(subSelect, plainSelects, visited);
            }
        });
    }

    private static List<PlainSelect> extractTopLevelPlainSelects(Select selectStatement) {
        List<PlainSelect> plainSelectList = new ArrayList<>();
        if (selectStatement instanceof PlainSelect) {
            if (!CollectionUtils.isEmpty(selectStatement.getWithItemsList())) {
                selectStatement.getWithItemsList().forEach(withItem -> {
                    if (withItem.getSelect() != null
                            && withItem.getSelect().getPlainSelect() != null) {
                        plainSelectList.add(withItem.getSelect().getPlainSelect());
                    }
                });
            }
            plainSelectList.add((PlainSelect) selectStatement);
        } else if (selectStatement instanceof SetOperationList) {
            SetOperationList setOperationList = (SetOperationList) selectStatement;
            if (!CollectionUtils.isEmpty(setOperationList.getSelects())) {
                for (Select select : setOperationList.getSelects()) {
                    if (select instanceof PlainSelect) {
                        plainSelectList.add((PlainSelect) select);
                    }
                }
            }
            if (!CollectionUtils.isEmpty(setOperationList.getWithItemsList())) {
                for (WithItem withItem : setOperationList.getWithItemsList()) {
                    Select select = withItem.getSelect();
                    if (select instanceof PlainSelect) {
                        plainSelectList.add((PlainSelect) select);
                    } else if (select instanceof ParenthesedSelect
                            && select.getPlainSelect() != null) {
                        plainSelectList.add(select.getPlainSelect());
                    }
                }
            }
        }
        return plainSelectList;
    }

    private static Set<String> extractAggregatedMetricKeys(Map<String, String> replace) {
        Set<String> aggregatedMetricKeys = new HashSet<>();
        if (CollectionUtils.isEmpty(replace)) {
            return aggregatedMetricKeys;
        }
        for (Map.Entry<String, String> entry : replace.entrySet()) {
            if (StringUtils.isNotBlank(entry.getKey())
                    && StringUtils.isNotBlank(entry.getValue())
                    && !SqlSelectFunctionHelper.getAggregateFunctions(entry.getValue()).isEmpty()) {
                aggregatedMetricKeys.add(
                        SqlSelectHelper.normalizeIdentifier(entry.getKey()).toLowerCase());
            }
        }
        return aggregatedMetricKeys;
    }

    private static boolean moveAggregatedMetricsFromWhereToHaving(PlainSelect plainSelect,
            Map<String, String> replace) {
        if (Objects.isNull(plainSelect) || Objects.isNull(plainSelect.getWhere())) {
            return false;
        }
        Set<String> aggregatedMetricKeys = extractAggregatedMetricKeys(replace);
        List<Expression> conjuncts = new ArrayList<>();
        flattenAndConjuncts(plainSelect.getWhere(), conjuncts);

        List<Expression> remainingWhere = new ArrayList<>();
        List<Expression> liftedToHaving = new ArrayList<>();
        for (Expression conjunct : conjuncts) {
            if (isSafeAggregatedMetricFilter(conjunct, aggregatedMetricKeys)) {
                liftedToHaving.add(conjunct);
            } else {
                remainingWhere.add(conjunct);
            }
        }
        if (liftedToHaving.isEmpty()) {
            return false;
        }

        plainSelect.setWhere(joinWithAnd(remainingWhere));
        Expression existingHaving = plainSelect.getHaving();
        Expression addedHaving = joinWithAnd(liftedToHaving);
        if (Objects.isNull(existingHaving)) {
            plainSelect.setHaving(addedHaving);
        } else {
            plainSelect.setHaving(new AndExpression(existingHaving, addedHaving));
        }
        return true;
    }

    private static void flattenAndConjuncts(Expression expr, List<Expression> out) {
        if (expr == null) {
            return;
        }
        if (expr instanceof Parenthesis) {
            Expression inner = ((Parenthesis) expr).getExpression();
            if (inner instanceof AndExpression || inner instanceof Parenthesis) {
                flattenAndConjuncts(inner, out);
                return;
            }
        }
        if (expr instanceof AndExpression) {
            AndExpression and = (AndExpression) expr;
            flattenAndConjuncts(and.getLeftExpression(), out);
            flattenAndConjuncts(and.getRightExpression(), out);
            return;
        }
        out.add(expr);
    }

    private static boolean isSafeAggregatedMetricFilter(Expression expr,
            Set<String> aggregatedMetricKeys) {
        if (expr == null) {
            return false;
        }
        boolean[] hasAggOrAggMetric = new boolean[] {false};
        boolean[] hasBareNonMetricColumn = new boolean[] {false};
        boolean[] hasSubquery = new boolean[] {false};

        expr.accept(new ExpressionVisitorAdapter() {
            @Override
            public void visit(ParenthesedSelect select) {
                hasSubquery[0] = true;
            }

            @Override
            public void visit(Function function) {
                if (function != null
                        && !SqlSelectFunctionHelper.getAggregateFunctions(function.toString())
                                .isEmpty()) {
                    hasAggOrAggMetric[0] = true;
                    return;
                }
                super.visit(function);
            }

            @Override
            public void visit(Column column) {
                if (column == null || StringUtils.isBlank(column.getColumnName())) {
                    return;
                }
                String normalized = SqlSelectHelper.normalizeIdentifier(column.getColumnName());
                if (StringUtils.isNotBlank(normalized)
                        && aggregatedMetricKeys.contains(normalized.toLowerCase())) {
                    hasAggOrAggMetric[0] = true;
                } else {
                    hasBareNonMetricColumn[0] = true;
                }
            }
        });
        return hasAggOrAggMetric[0] && !hasBareNonMetricColumn[0] && !hasSubquery[0];
    }

    private static Expression joinWithAnd(List<Expression> expressions) {
        if (CollectionUtils.isEmpty(expressions)) {
            return null;
        }
        Expression combined = expressions.get(0);
        for (int i = 1; i < expressions.size(); i++) {
            combined = new AndExpression(combined, expressions.get(i));
        }
        return combined;
    }

    private static void removeAggregatedMetricsFromGroupBy(PlainSelect plainSelect,
            Map<String, String> replace) {
        if (Objects.isNull(plainSelect) || CollectionUtils.isEmpty(replace)) {
            return;
        }
        GroupByElement groupByElement = plainSelect.getGroupBy();
        if (Objects.isNull(groupByElement)
                || Objects.isNull(groupByElement.getGroupByExpressionList())
                || CollectionUtils.isEmpty(
                        groupByElement.getGroupByExpressionList().getExpressions())) {
            return;
        }
        Set<String> aggregatedMetricKeys = extractAggregatedMetricKeys(replace);
        if (aggregatedMetricKeys.isEmpty()) {
            return;
        }
        ExpressionList<?> groupByExpressionList = groupByElement.getGroupByExpressionList();
        groupByExpressionList.getExpressions().removeIf(expression -> {
            if (expression instanceof Column) {
                Column column = (Column) expression;
                String normalized = SqlSelectHelper.normalizeIdentifier(column.getColumnName());
                return StringUtils.isNotBlank(normalized)
                        && aggregatedMetricKeys.contains(normalized.toLowerCase());
            }
            return false;
        });
        if (CollectionUtils.isEmpty(groupByExpressionList.getExpressions())) {
            plainSelect.setGroupByElement(null);
        }
    }

    public static void replaceSqlByPositions(Select select) {
        if (select instanceof PlainSelect) {
            PlainSelect plainSelect = (PlainSelect) select;
            if (plainSelect.getSelectItems() != null) {
                Map<String, Integer> columnMap = new HashMap<>();
                for (int i = 0; i < plainSelect.getSelectItems().size(); i++) {
                    SelectItem selectItem = plainSelect.getSelectItems().get(i);
                    if (selectItem.getAlias() != null) {
                        columnMap.put(selectItem.getAlias().getName(), i + 1);
                    } else if (selectItem.getExpression() instanceof Column) {
                        Column column = (Column) selectItem.getExpression();
                        columnMap.put(column.getColumnName(), i + 1);
                    }
                }
                if (plainSelect.getGroupBy() != null) {
                    ExpressionList groupByExpressionList =
                            plainSelect.getGroupBy().getGroupByExpressionList();
                    List<Expression> groupByExpressions = groupByExpressionList.getExpressions();
                    for (Expression expression : groupByExpressions) {
                        if (expression instanceof Column) {
                            Column column = (Column) expression;
                            if (columnMap.containsKey(column.getColumnName())) {
                                column.setColumnName(
                                        String.valueOf(columnMap.get(column.getColumnName())));
                            }
                        }
                    }
                }
                if (plainSelect.getOrderByElements() != null) {
                    for (OrderByElement orderByElement : plainSelect.getOrderByElements()) {
                        if (orderByElement.getExpression() instanceof Column) {
                            Column column = (Column) orderByElement.getExpression();
                            if (columnMap.containsKey(column.getColumnName())) {
                                orderByElement.setExpression(
                                        new LongValue(columnMap.get(column.getColumnName())));
                            }
                        }
                    }
                }
            }
        }
        if (select instanceof ParenthesedSelect) {
            ParenthesedSelect parenthesedSelect = (ParenthesedSelect) select;
            replaceSqlByPositions(parenthesedSelect.getSelect());
        }
        if (select instanceof SetOperationList) {
            SetOperationList setOperationList = (SetOperationList) select;
            setOperationList.getSelects().forEach(s -> replaceSqlByPositions(s));
        }
    }

    public static String replaceSqlByPositions(String sql) {
        Select selectStatement = SqlSelectHelper.getSelect(sql);
        replaceSqlByPositions(selectStatement);
        return selectStatement.toString();
    }

    private static void replacePlainSelectByExpr(PlainSelect plainSelect,
            Map<String, String> replace) {
        QueryExpressionReplaceVisitor expressionReplaceVisitor =
                new QueryExpressionReplaceVisitor(replace);
        for (SelectItem selectItem : plainSelect.getSelectItems()) {
            selectItem.accept(expressionReplaceVisitor);
        }
        Expression having = plainSelect.getHaving();
        if (Objects.nonNull(having)) {
            having.accept(expressionReplaceVisitor);
        }

        Expression where = plainSelect.getWhere();
        if (Objects.nonNull(where)) {
            where.accept(expressionReplaceVisitor);
        }

        List<OrderByElement> orderByElements = plainSelect.getOrderByElements();
        if (!CollectionUtils.isEmpty(orderByElements)) {
            for (OrderByElement orderByElement : orderByElements) {
                orderByElement.setExpression(QueryExpressionReplaceVisitor
                        .replace(orderByElement.getExpression(), replace));
            }
        }
    }

    public static void replaceFunction(Function expression, Map<String, String> fieldNameMap,
            boolean exactReplace) {
        Function function = expression;
        ExpressionList<?> expressions = function.getParameters();
        if (expressions == null) {
            return;
        }
        for (Expression column : expressions) {
            if (column instanceof Column) {
                replaceColumn((Column) column, fieldNameMap, exactReplace);
            } else if (column != null) {
                column.accept(new FieldReplaceVisitor(fieldNameMap, fieldNameMap, exactReplace));
            }
        }
    }

    public static void replaceColumn(Column column, Map<String, String> fieldNameMap,
            boolean exactReplace) {
        String originalName = column.getColumnName();
        String columnName = SqlSelectHelper.normalizeIdentifier(originalName);
        String replaceColumn = fieldNameMap.get(originalName);
        if (StringUtils.isBlank(replaceColumn)) {
            replaceColumn = getReplaceValue(columnName, fieldNameMap, exactReplace);
        }
        if (StringUtils.isNotBlank(replaceColumn)) {
            log.debug("Replaced column {} to {}", column.getColumnName(), replaceColumn);
            column.setColumnName(replaceColumn);
        }
    }

    public static String getReplaceValue(String beforeValue, Map<String, String> valueMap,
            boolean exactReplace) {
        String replaceValue = valueMap.get(beforeValue);
        if (StringUtils.isNotBlank(replaceValue)) {
            return replaceValue;
        }
        if (exactReplace) {
            return null;
        }

        Optional<Map.Entry<String, String>> first =
                valueMap.entrySet().stream().sorted((k1, k2) -> {
                    String k1Value = k1.getKey();
                    String k2Value = k2.getKey();
                    Double k1Similarity = EditDistanceUtils.getSimilarity(beforeValue, k1Value);
                    Double k2Similarity = EditDistanceUtils.getSimilarity(beforeValue, k2Value);
                    return k2Similarity.compareTo(k1Similarity);
                }).findFirst();

        if (first.isPresent()) {
            replaceValue = first.get().getValue();
            double similarity = EditDistanceUtils.getSimilarity(beforeValue, replaceValue);
            if (similarity > columnThreshold()) {
                return replaceValue;
            }
        }
        return beforeValue;

    }

    /**
     * WHERE 值替换：先精确匹配，未命中时按「入参与 key/value 的最大相似度」进行模糊匹配。
     * 该路径用于维度取值到技术名的映射（如「深圳 市」→「sz」），与替换列名的严格路径解耦。
     */
    public static String getFuzzyReplaceValue(String beforeValue, Map<String, String> valueMap,
            boolean exactReplace) {
        String replaceValue = valueMap.get(beforeValue);
        if (StringUtils.isNotBlank(replaceValue)) {
            return replaceValue;
        }
        if (exactReplace) {
            return null;
        }

        Optional<Map.Entry<String, String>> first = valueMap.entrySet().stream()
                .sorted((k1, k2) -> {
                    Double k1Similarity = Math.max(
                            EditDistanceUtils.getSimilarity(beforeValue, k1.getKey()),
                            EditDistanceUtils.getSimilarity(beforeValue, k1.getValue()));
                    Double k2Similarity = Math.max(
                            EditDistanceUtils.getSimilarity(beforeValue, k2.getKey()),
                            EditDistanceUtils.getSimilarity(beforeValue, k2.getValue()));
                    return k2Similarity.compareTo(k1Similarity);
                }).findFirst();

        if (first.isPresent()) {
            replaceValue = first.get().getValue();
            double keySimilarity = EditDistanceUtils.getSimilarity(beforeValue, first.get().getKey());
            double valSimilarity = EditDistanceUtils.getSimilarity(beforeValue, replaceValue);
            double similarity = Math.max(keySimilarity, valSimilarity);
            if (similarity > fuzzyThreshold()) {
                return replaceValue;
            }
        }
        return beforeValue;

    }

}
