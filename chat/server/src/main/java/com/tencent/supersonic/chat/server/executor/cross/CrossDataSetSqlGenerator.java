package com.tencent.supersonic.chat.server.executor.cross;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.tencent.supersonic.common.langchain4j.provider.ModelProvider;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.prompt.PromptRegistry;
import com.tencent.supersonic.common.prompt.RenderedPrompt;
import com.tencent.supersonic.common.util.KeyPipelineLogUtils;
import com.tencent.supersonic.headless.core.utils.ReadOnlySqlValidator;
import dev.langchain4j.model.chat.ChatLanguageModel;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Generates, normalizes, and strictly validates PostgreSQL-dialect federated synthesis SQL.
 */
@Slf4j
public class CrossDataSetSqlGenerator {

    public static final String PROMPT_CROSS_DATASET_SYNTHESIS = "CROSS_DATASET_SYNTHESIS";

    private static final Pattern FORBIDDEN_FUNCTION_PATTERN = Pattern.compile(
            "(?i)\\b(read_csv|read_csv_auto|read_parquet|read_json|read_json_auto|read_text"
                    + "|read_blob|glob|httpfs|pg_read_file|pg_read_binary_file|pg_ls_dir"
                    + "|lo_import|lo_export|dblink|copy|attach|detach|pragma|install|load)\\b");

    private static final Pattern CTE_ALIAS_PATTERN = Pattern.compile(
            "(?i)(?:\\bwith\\s+(?:recursive\\s+)?|,\\s*)([a-zA-Z_][a-zA-Z0-9_]*)\\s*(?:\\([^)]*\\))?\\s*as\\s*\\(");

    private static final Pattern TABLE_REF_PATTERN = Pattern.compile(
            "(?i)\\b(?:from|join)\\s+(?:lateral\\s+)?(?:\"([^\"]+)\"|([a-zA-Z_][a-zA-Z0-9_\\.]*))");

    private static final Pattern CODE_BLOCK_SQL_PATTERN = Pattern.compile(
            "(?is)```(?:sql|postgresql|postgres)?\\s*(.*?)```");

    public String generateSql(String question, String tableSchemas, String grainHints,
            String alignmentHints, String retryError, ChatModelConfig chatModelConfig) {
        Map<String, Object> variables = new HashMap<>();
        variables.put("question", StringUtils.defaultString(question));
        variables.put("tableSchemas", StringUtils.defaultString(tableSchemas));
        variables.put("grainHints", StringUtils.defaultString(grainHints));
        variables.put("alignmentHints", StringUtils.defaultIfBlank(alignmentHints, "无额外异名对齐"));
        RenderedPrompt rendered = PromptRegistry.getInstance()
                .render(PROMPT_CROSS_DATASET_SYNTHESIS, variables);
        String promptText = rendered.getText();
        if (StringUtils.isNotBlank(retryError)) {
            promptText = promptText + "\n\n上次生成的 SQL 校验/执行失败，报错如下，请修正列名、双引号或语法后重新输出纯 JSON {\"sql\": \"...\"}：\n"
                    + retryError;
        }
        final String finalPrompt = promptText;
        ChatLanguageModel model = ModelProvider.getChatModel(chatModelConfig);
        String rawResp = KeyPipelineLogUtils.timedCall(log, "CrossDataSetSynthesisSql",
                question, finalPrompt, () -> model.generate(finalPrompt));
        String extracted = extractSql(rawResp);
        if (StringUtils.isBlank(extracted)) {
            throw new IllegalStateException("Cross-dataset synthesis LLM returned empty SQL");
        }
        return normalizePostgresIdentifiers(extracted);
    }

    static String extractSql(String rawResp) {
        if (StringUtils.isBlank(rawResp)) {
            return null;
        }
        String trimmed = rawResp.trim();
        // 1. JSON object {"sql": "..."}
        int objStart = trimmed.indexOf('{');
        int objEnd = trimmed.lastIndexOf('}');
        if (objStart >= 0 && objEnd > objStart) {
            try {
                JSONObject obj = JSON.parseObject(trimmed.substring(objStart, objEnd + 1));
                if (obj != null && StringUtils.isNotBlank(obj.getString("sql"))) {
                    return stripTrailingSemicolon(obj.getString("sql"));
                }
            } catch (Exception ignored) {
                // fallback to regex extraction
            }
        }
        // 2. Markdown code fence
        Matcher fenceMatcher = CODE_BLOCK_SQL_PATTERN.matcher(trimmed);
        if (fenceMatcher.find()) {
            String inside = fenceMatcher.group(1).trim();
            if (StringUtils.isNotBlank(inside)) {
                return stripTrailingSemicolon(inside);
            }
        }
        // 3. Bare SELECT / WITH
        String lower = trimmed.toLowerCase(Locale.ROOT);
        int selectIdx = lower.indexOf("with ");
        if (selectIdx < 0) {
            selectIdx = lower.indexOf("select ");
        }
        if (selectIdx >= 0) {
            return stripTrailingSemicolon(trimmed.substring(selectIdx));
        }
        return null;
    }

    private static String stripTrailingSemicolon(String sql) {
        String s = sql.trim();
        while (s.endsWith(";")) {
            s = s.substring(0, s.length() - 1).trim();
        }
        return s;
    }

    /**
     * Converts backtick-quoted identifiers to PostgreSQL double-quoted identifiers without touching
     * single-quoted string literals or SQL comments.
     */
    public static String normalizePostgresIdentifiers(String sql) {
        if (StringUtils.isBlank(sql) || !sql.contains("`")) {
            return sql;
        }
        StringBuilder out = new StringBuilder(sql.length());
        int n = sql.length();
        boolean inSingleQuote = false;
        boolean inDoubleQuote = false;
        boolean inLineComment = false;
        boolean inBlockComment = false;

        for (int i = 0; i < n; i++) {
            char c = sql.charAt(i);
            char next = i + 1 < n ? sql.charAt(i + 1) : '\0';

            if (inLineComment) {
                out.append(c);
                if (c == '\n') {
                    inLineComment = false;
                }
                continue;
            }
            if (inBlockComment) {
                out.append(c);
                if (c == '*' && next == '/') {
                    out.append(next);
                    i++;
                    inBlockComment = false;
                }
                continue;
            }
            if (inSingleQuote) {
                out.append(c);
                if (c == '\'') {
                    if (next == '\'') {
                        out.append(next);
                        i++;
                    } else {
                        inSingleQuote = false;
                    }
                }
                continue;
            }
            if (inDoubleQuote) {
                out.append(c);
                if (c == '"') {
                    if (next == '"') {
                        out.append(next);
                        i++;
                    } else {
                        inDoubleQuote = false;
                    }
                }
                continue;
            }

            if (c == '-' && next == '-') {
                inLineComment = true;
                out.append(c).append(next);
                i++;
                continue;
            }
            if (c == '/' && next == '*') {
                inBlockComment = true;
                out.append(c).append(next);
                i++;
                continue;
            }
            if (c == '\'') {
                inSingleQuote = true;
                out.append(c);
                continue;
            }
            if (c == '"') {
                inDoubleQuote = true;
                out.append(c);
                continue;
            }
            if (c == '`') {
                out.append('"');
            } else {
                out.append(c);
            }
        }
        return out.toString();
    }

    /**
     * Enforces read-only PostgreSQL syntax, blocks file/network/system functions, and checks table
     * whitelist (allowed staging tables + query-local CTE aliases).
     */
    public static void validateSynthesisSql(String sql, Set<String> allowedTableAliases) {
        if (StringUtils.isBlank(sql)) {
            throw new IllegalArgumentException("Synthesis SQL must not be blank");
        }
        String withoutLiterals = stripStringLiteralsAndComments(sql);
        if (FORBIDDEN_FUNCTION_PATTERN.matcher(withoutLiterals).find()) {
            throw new IllegalArgumentException(
                    "Synthesis SQL contains forbidden external/system function or command");
        }
        ReadOnlySqlValidator.validate(sql, "postgresql");

        Set<String> whitelist = new HashSet<>();
        if (allowedTableAliases != null) {
            for (String alias : allowedTableAliases) {
                if (StringUtils.isNotBlank(alias)) {
                    whitelist.add(alias.trim().toLowerCase(Locale.ROOT));
                }
            }
        }
        Matcher cteMatcher = CTE_ALIAS_PATTERN.matcher(withoutLiterals);
        while (cteMatcher.find()) {
            whitelist.add(cteMatcher.group(1).trim().toLowerCase(Locale.ROOT));
        }

        Matcher tableMatcher = TABLE_REF_PATTERN.matcher(withoutLiterals);
        while (tableMatcher.find()) {
            String tableName = tableMatcher.group(1) != null
                    ? tableMatcher.group(1) : tableMatcher.group(2);
            if (StringUtils.isBlank(tableName)) {
                continue;
            }
            String lower = tableName.trim().toLowerCase(Locale.ROOT);
            if ("unnest".equals(lower) || "values".equals(lower)) {
                continue;
            }
            if (!whitelist.contains(lower)) {
                throw new IllegalArgumentException(
                        "Synthesis SQL references unauthorized table: " + tableName);
            }
        }
    }

    private static String stripStringLiteralsAndComments(String sql) {
        StringBuilder sb = new StringBuilder(sql.length());
        int n = sql.length();
        boolean inSingle = false;
        boolean inLineComment = false;
        boolean inBlockComment = false;
        for (int i = 0; i < n; i++) {
            char c = sql.charAt(i);
            char next = i + 1 < n ? sql.charAt(i + 1) : '\0';
            if (inLineComment) {
                if (c == '\n') {
                    inLineComment = false;
                    sb.append('\n');
                }
                continue;
            }
            if (inBlockComment) {
                if (c == '*' && next == '/') {
                    inBlockComment = false;
                    i++;
                    sb.append(' ');
                }
                continue;
            }
            if (inSingle) {
                if (c == '\'') {
                    if (next == '\'') {
                        i++;
                    } else {
                        inSingle = false;
                        sb.append("''");
                    }
                }
                continue;
            }
            if (c == '-' && next == '-') {
                inLineComment = true;
                i++;
                continue;
            }
            if (c == '/' && next == '*') {
                inBlockComment = true;
                i++;
                continue;
            }
            if (c == '\'') {
                inSingle = true;
                continue;
            }
            sb.append(c);
        }
        return sb.toString();
    }
}
