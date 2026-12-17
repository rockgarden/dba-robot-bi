package com.tencent.supersonic.headless.core.utils;

import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.headless.api.pojo.Param;
import com.tencent.supersonic.headless.api.pojo.SqlVariable;
import com.tencent.supersonic.headless.api.pojo.enums.VariableValueType;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static com.tencent.supersonic.common.pojo.Constants.COMMA;
import static com.tencent.supersonic.common.pojo.Constants.EMPTY;

@Slf4j
public class SqlVariableParseUtils {

    public static final String REG_SENSITIVE_SQL =
            "drop\\s|alter\\s|grant\\s|insert\\s|replace\\s|delete\\s|"
                    + "truncate\\s|update\\s|remove\\s";
    public static final Pattern PATTERN_SENSITIVE_SQL = Pattern.compile(REG_SENSITIVE_SQL);

    public static final String APOSTROPHE = "'";

    private static final char delimiter = '$';

    public static String parse(String sql, List<SqlVariable> sqlVariables, List<Param> params) {
        Map<String, Object> variables = new HashMap<>();
        if (CollectionUtils.isEmpty(sqlVariables)) {
            return sql;
        }

        sqlVariables.forEach(variable -> {
            variables.put(variable.getName().trim(),
                    getValues(variable.getValueType(), variable.getDefaultValues()));
        });

        if (!CollectionUtils.isEmpty(params)) {
            Map<String, List<SqlVariable>> map =
                    sqlVariables.stream().collect(Collectors.groupingBy(SqlVariable::getName));
            params.forEach(p -> {
                if (map.containsKey(p.getName())) {
                    List<SqlVariable> list = map.get(p.getName());
                    if (!CollectionUtils.isEmpty(list)) {
                        SqlVariable v = list.get(list.size() - 1);
                        variables.put(p.getName().trim(), getValue(v.getValueType(), p.getValue()));
                    }
                }
            });
        }

        variables.forEach((k, v) -> {
            if (v instanceof List && ((List) v).size() > 0) {
                v = ((List) v).stream().collect(Collectors.joining(COMMA)).toString();
            }
            variables.put(k, v);
        });
        return parse(sql, variables);
    }

    /**
     * 解析 SQL 字符串，替换变量占位符。
     *
     * <p>支持两种占位符：
     * <ul>
     *   <li>条件块 {@code $if(var)$...$endif$}：变量有值时保留内容，否则删除</li>
     *   <li>简单变量 {@code $var$}：替换为变量值</li>
     * </ul>
     *
     * @param sql 待解析的 SQL 字符串
     * @param variables 变量映射表
     * @return 替换后的 SQL 字符串
     */
    public static String parse(String sql, Map<String, Object> variables) {
        if (StringUtils.isBlank(sql)) {
            return sql;
        }
        Map<String, Object> vars = variables == null ? new HashMap<>() : variables;
        String result = replaceIfBlocks(sql, vars);
        for (Map.Entry<String, Object> entry : vars.entrySet()) {
            Object value = entry.getValue();
            if (value instanceof List && ((List<?>) value).isEmpty()) {
                value = null;
            }
            result = result.replace(delimiter + entry.getKey() + delimiter,
                    value == null ? "" : String.valueOf(value));
        }
        result = result.replaceAll("\\$[a-zA-Z_][a-zA-Z0-9_]*\\$", "");
        return result;
    }

    private static final String IF_START = "$if(";
    private static final String IF_END = ")$";
    private static final String ENDIF = "$endif$";

    /**
     * 替换 $if(var)$...$endif$ 条件块：
     * 变量有值（非 null、非空字符串）时保留块内内容，否则整块删除
     */
    private static String replaceIfBlocks(String sql, Map<String, Object> variables) {
        String result = sql;
        int startIdx;
        while ((startIdx = result.indexOf(IF_START)) >= 0) {
            int varStart = startIdx + IF_START.length();
            int varEnd = result.indexOf(IF_END, varStart);
            if (varEnd < 0) {
                break;
            }
            String varName = result.substring(varStart, varEnd);
            int blockEnd = result.indexOf(ENDIF, varEnd + IF_END.length());
            if (blockEnd < 0) {
                break;
            }
            Object value = variables.get(varName);
            boolean truthy = value != null && !StringUtils.isEmpty(String.valueOf(value))
                    && !(value instanceof List && ((List<?>) value).isEmpty());
            String blockContent = result.substring(varEnd + IF_END.length(), blockEnd);
            String replacement = truthy ? blockContent : "";
            result = result.substring(0, startIdx) + replacement
                    + result.substring(blockEnd + ENDIF.length());
        }
        return result;
    }

    public static List<String> getValues(VariableValueType valueType, List<Object> values) {
        if (CollectionUtils.isEmpty(values)) {
            return new ArrayList<>();
        }
        if (null != valueType) {
            switch (valueType) {
                case STRING:
                    return values.stream().map(String::valueOf)
                            .map(s -> s.startsWith(APOSTROPHE) && s.endsWith(APOSTROPHE) ? s
                                    : String.join(EMPTY, APOSTROPHE, s, APOSTROPHE))
                            .collect(Collectors.toList());
                case EXPR:
                    values.stream().map(String::valueOf)
                            .forEach(SqlVariableParseUtils::checkSensitiveSql);
                    return values.stream().map(String::valueOf).collect(Collectors.toList());
                case NUMBER:
                    return values.stream().map(String::valueOf).collect(Collectors.toList());
                default:
                    return values.stream().map(String::valueOf).collect(Collectors.toList());
            }
        }
        return values.stream().map(String::valueOf).collect(Collectors.toList());
    }

    public static Object getValue(VariableValueType valueType, String value) {
        if (!StringUtils.isEmpty(value)) {
            if (null != valueType) {
                switch (valueType) {
                    case STRING:
                        return String.join(EMPTY, value.startsWith(APOSTROPHE) ? EMPTY : APOSTROPHE,
                                value, value.endsWith(APOSTROPHE) ? EMPTY : APOSTROPHE);
                    case NUMBER:
                    case EXPR:
                    default:
                        return value;
                }
            }
        }
        return value;
    }

    public static void checkSensitiveSql(String sql) {
        Matcher matcher = PATTERN_SENSITIVE_SQL.matcher(sql.toLowerCase());
        if (matcher.find()) {
            String group = matcher.group();
            log.warn("Sensitive SQL operations are not allowed: {}", group.toUpperCase());
            throw new InvalidArgumentException(
                    "Sensitive SQL operations are not allowed: " + group.toUpperCase());
        }
    }
}
