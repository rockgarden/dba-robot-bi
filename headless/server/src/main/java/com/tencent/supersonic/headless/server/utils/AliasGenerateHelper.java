package com.tencent.supersonic.headless.server.utils;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONException;
import com.alibaba.fastjson.JSONObject;
import com.tencent.supersonic.common.pojo.DataFormat;
import com.tencent.supersonic.common.pojo.enums.SensitiveLevelEnum;
import com.tencent.supersonic.headless.api.pojo.DimValueMap;
import com.tencent.supersonic.headless.api.pojo.DimensionTimeTypeParams;
import com.tencent.supersonic.headless.api.pojo.Field;
import com.tencent.supersonic.headless.api.pojo.Identify;
import com.tencent.supersonic.headless.api.pojo.Measure;
import com.tencent.supersonic.headless.api.pojo.SchemaItem;
import com.tencent.supersonic.headless.api.pojo.request.ModelDescReq;
import com.tencent.supersonic.headless.api.pojo.response.DimensionResp;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.SystemMessage;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.input.Prompt;
import dev.langchain4j.model.input.PromptTemplate;
import dev.langchain4j.model.output.Response;
import com.tencent.supersonic.common.langchain4j.provider.ModelProvider;
import com.tencent.supersonic.common.prompt.PromptRegistry;
import com.tencent.supersonic.common.prompt.RenderedPrompt;
import com.tencent.supersonic.common.util.KeyPipelineLogUtils;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
@Slf4j
public class AliasGenerateHelper {

    private static final Logger keyPipelineLog = LoggerFactory.getLogger("keyPipeline");

    public static final String PROMPT_DIMENSION_DESC = "DIMENSION_DESC";
    public static final String PROMPT_METRIC_DESC = "METRIC_DESC";
    public static final String PROMPT_DATASET_DESC = "DATASET_DESC";
    public static final String PROMPT_MODEL_DESC = "MODEL_DESC";
    public static final String PROMPT_MODEL_FIELD_NAME = "MODEL_FIELD_NAME";
    public static final String PROMPT_NAME_ALIAS = "NAME_ALIAS";
    public static final String PROMPT_VALUE_ALIAS = "VALUE_ALIAS";
    static final int MAX_DATASET_DESC_FIELDS = 40;
    static final int MAX_DIM_VALUE_EXAMPLES = 10;
    static final int MAX_METRIC_REF_ITEMS = 20;
    public static final int MAX_SAMPLE_VALUES = 5;
    static final int MAX_FIELD_NAME_BATCH = 25;
    private static final int MAX_COMMENT_SHORT_NAME_LEN = 16;
    private static final int MAX_SAMPLE_VALUE_LEN = 64;
    private static final Pattern CN_MOBILE_PATTERN = Pattern.compile("^1[3-9]\\d{9}$");
    private static final Pattern CN_ID_CARD_PATTERN =
            Pattern.compile("^\\d{17}[\\dXx]$");
    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^([a-zA-Z0-9._%+-])([a-zA-Z0-9._%+-]*)(@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})$");
    private static final Pattern COMMENT_SPLIT_PATTERN =
            Pattern.compile("[：:（(，,。;；\\r\\n]+");
    private static final Pattern CODE_FENCE_PATTERN =
            Pattern.compile("^```[a-zA-Z0-9_-]*\\s*\\n?([\\s\\S]*?)\\n?```$");
    private static final Pattern LEADING_DESC_PREFIX_PATTERN = Pattern.compile(
            "^(?:(?:数据集|模型|指标|维度)(?:业务)?(?:描述|口径)|业务(?:描述|口径)|描述|口径|(?:(?:Dataset|Model|Metric|Dimension)\\s+)?(?:Business\\s+)?(?:Description|Definition))\\s*[:：]\\s*",
            Pattern.CASE_INSENSITIVE);

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class FieldNameCandidate {
        private String bizName;
        private String dataType;
        private String semanticRole;
        private String agg;
        private List<String> sampleValues;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class MetricDescContext {
        private String name;
        private String bizName;
        private String alias;
        private String description;
        private String customPrompt;
        private String modelName;
        private String modelBizName;
        private String modelDescription;
        private String tableName;
        private String metricType;
        private String defineType;
        private String expr;
        private String filterSql;
        private List<Measure> measures;
        private List<SchemaItem> referencedMetrics;
        private List<Field> fields;
        private String dataFormatType;
        private DataFormat dataFormat;
        private String classifications;
        private Integer sensitiveLevel;
        private Integer isTag;
        private String rawComment;
        private List<String> sampleValues;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DimensionDescContext {
        private String name;
        private String bizName;
        private String alias;
        private String description;
        private String customPrompt;
        private String modelName;
        private String modelBizName;
        private String modelDescription;
        private String tableName;
        private String type;
        private String semanticType;
        private String expr;
        private String dataType;
        private String timeFormat;
        private DimensionTimeTypeParams typeParams;
        private Integer sensitiveLevel;
        private Integer isTag;
        private List<DimValueMap> dimValueMaps;
        private List<String> defaultValues;
        private String rawComment;
        private List<String> sampleValues;
    }

    public String generateAlias(String mockType, String name, String bizName, String table,
            String desc) {
        Map<String, Object> variable = new HashMap<>();
        variable.put("table", table);
        variable.put("name", name);
        variable.put("field", bizName);
        variable.put("type", mockType);
        variable.put("desc", desc);
        variable.put("siblingFields", "");

        Prompt prompt = PromptRegistry.getInstance()
                .render(PROMPT_NAME_ALIAS, variable)
                .toLangChainPrompt();
        String response = getChatCompletion(prompt);
        KeyPipelineLogUtils.logModelCall(keyPipelineLog, "AliasGenerateHelper.generateAlias", null,
                prompt.text(), response);
        return response;
    }

    public String generateDimensionValueAlias(String json) {
        Map<String, Object> variable = new HashMap<>();
        variable.put("values", json);

        Prompt prompt = PromptRegistry.getInstance()
                .render(PROMPT_VALUE_ALIAS, variable)
                .toLangChainPrompt();
        String response = getChatCompletion(prompt);
        KeyPipelineLogUtils.logModelCall(keyPipelineLog, "AliasGenerateHelper.generateValueAlias",
                null, prompt.text(), response);


        return response;
    }

    public String generateDimensionDescription(String name, String bizName, String alias,
            String type, Integer sensitiveLevel, String desc, String customPrompt) {
        return generateDimensionDescription(DimensionDescContext.builder()
                .name(name)
                .bizName(bizName)
                .alias(alias)
                .type(type)
                .sensitiveLevel(sensitiveLevel)
                .description(desc)
                .customPrompt(customPrompt)
                .build());
    }

    public String generateDimensionDescription(DimensionDescContext context) {
        if (context == null) {
            return "";
        }
        String metadataJson = buildDimensionDescriptionMetadataJson(context);

        Map<String, Object> variable = new HashMap<>();
        variable.put("metadata", metadataJson);
        variable.put("customPrompt", formatCustomPromptRule(context.getCustomPrompt()));
        // 兼容外部自定义 v1 覆盖模板的旧变量名（内置 v2 模板仅消费 metadata 与 customPrompt）
        variable.put("name", StringUtils.defaultString(context.getName()));
        variable.put("field", StringUtils.defaultString(context.getBizName()));
        variable.put("alias", StringUtils.defaultString(context.getAlias()));
        variable.put("type", StringUtils.defaultString(context.getType()));
        variable.put("sensitiveLevel",
                StringUtils.defaultString(formatSensitiveLevel(context.getSensitiveLevel()), "LOW"));
        variable.put("desc", StringUtils.defaultString(context.getDescription()));

        RenderedPrompt renderedPrompt = PromptRegistry.getInstance()
                .render(PROMPT_DIMENSION_DESC, variable);
        Prompt prompt = renderedPrompt.toLangChainPrompt();
        String response = KeyPipelineLogUtils.timedCall(keyPipelineLog,
                "AliasGenerateHelper.generateDimensionDescription",
                StringUtils.defaultIfBlank(context.getName(), context.getBizName()),
                renderedPrompt, () -> getChatCompletion(prompt));
        return cleanPlainDescription(response);
    }

    String buildDimensionDescriptionMetadataJson(DimensionDescContext context) {
        Map<String, Object> metadata = new LinkedHashMap<>();
        if (StringUtils.isNotBlank(context.getName())) {
            metadata.put("name", context.getName().trim());
        }
        if (StringUtils.isNotBlank(context.getBizName())) {
            metadata.put("bizName", context.getBizName().trim());
        }
        if (StringUtils.isNotBlank(context.getAlias())) {
            metadata.put("alias", context.getAlias().trim());
        }
        Map<String, Object> modelContext = buildParentModelContext(
                context.getModelName(), context.getModelBizName(),
                context.getTableName(), context.getModelDescription());
        if (!modelContext.isEmpty()) {
            metadata.put("model", modelContext);
        }
        if (StringUtils.isNotBlank(context.getType())) {
            metadata.put("type", context.getType().trim());
        }
        boolean isTimeDim = isTimeTypeString(context.getType());
        if (StringUtils.isNotBlank(context.getSemanticType())
                && !(isTimeDim && "CATEGORY".equalsIgnoreCase(context.getSemanticType().trim()))) {
            metadata.put("semanticType", context.getSemanticType().trim());
        }
        if (StringUtils.isNotBlank(context.getExpr())) {
            metadata.put("expr", context.getExpr().trim());
        }
        if (StringUtils.isNotBlank(context.getDataType())) {
            metadata.put("dataType", context.getDataType().trim());
        }
        if (isTimeDim) {
            if (StringUtils.isNotBlank(context.getTimeFormat())) {
                metadata.put("timeFormat", context.getTimeFormat().trim());
            }
            if (context.getTypeParams() != null) {
                if (StringUtils.isNotBlank(context.getTypeParams().getTimeGranularity())) {
                    metadata.put("timeGranularity",
                            context.getTypeParams().getTimeGranularity().trim());
                }
                if ("true".equalsIgnoreCase(context.getTypeParams().getIsPrimary())) {
                    metadata.put("isPrimaryTime", true);
                }
            }
        }
        String sensitiveLabel = formatSensitiveLevel(context.getSensitiveLevel());
        if (sensitiveLabel != null) {
            metadata.put("sensitiveLevel", sensitiveLabel);
        }
        if (Integer.valueOf(1).equals(context.getIsTag())) {
            metadata.put("isTag", true);
        }
        List<Map<String, Object>> valueExamples = toCompactDimValueExamples(
                context.getDimValueMaps(), MAX_DIM_VALUE_EXAMPLES);
        if (!valueExamples.isEmpty()) {
            metadata.put("valueExamples", valueExamples);
        }
        List<String> defaultValues = toCompactStrings(
                context.getDefaultValues(), MAX_DIM_VALUE_EXAMPLES);
        if (!defaultValues.isEmpty()) {
            metadata.put("defaultValues", defaultValues);
        }
        if (StringUtils.isNotBlank(context.getRawComment())) {
            metadata.put("columnComment", context.getRawComment().trim());
        }
        List<String> sampleValues = toCompactStrings(context.getSampleValues(), MAX_SAMPLE_VALUES);
        if (!sampleValues.isEmpty()) {
            metadata.put("sampleValues", sampleValues);
        }
        if (StringUtils.isNotBlank(context.getDescription())) {
            metadata.put("currentDesc", context.getDescription().trim());
        }
        return JSON.toJSONString(metadata);
    }

    public String generateMetricDescription(String name, String bizName, String alias,
            String desc, String customPrompt) {
        return generateMetricDescription(MetricDescContext.builder()
                .name(name)
                .bizName(bizName)
                .alias(alias)
                .description(desc)
                .customPrompt(customPrompt)
                .build());
    }

    public String generateMetricDescription(MetricDescContext context) {
        if (context == null) {
            return "";
        }
        String metadataJson = buildMetricDescriptionMetadataJson(context);

        Map<String, Object> variable = new HashMap<>();
        variable.put("metadata", metadataJson);
        variable.put("customPrompt", formatCustomPromptRule(context.getCustomPrompt()));
        // 兼容外部自定义 v1 覆盖模板的旧变量名（内置 v2 模板仅消费 metadata 与 customPrompt）
        variable.put("name", StringUtils.defaultString(context.getName()));
        variable.put("bizName", StringUtils.defaultString(context.getBizName()));
        variable.put("alias", StringUtils.defaultString(context.getAlias()));
        variable.put("desc", StringUtils.defaultString(context.getDescription()));

        RenderedPrompt renderedPrompt = PromptRegistry.getInstance()
                .render(PROMPT_METRIC_DESC, variable);
        Prompt prompt = renderedPrompt.toLangChainPrompt();
        String response = KeyPipelineLogUtils.timedCall(keyPipelineLog,
                "AliasGenerateHelper.generateMetricDescription",
                StringUtils.defaultIfBlank(context.getName(), context.getBizName()),
                renderedPrompt, () -> getChatCompletion(prompt));
        return cleanPlainDescription(response);
    }

    String buildMetricDescriptionMetadataJson(MetricDescContext context) {
        Map<String, Object> metadata = new LinkedHashMap<>();
        if (StringUtils.isNotBlank(context.getName())) {
            metadata.put("name", context.getName().trim());
        }
        if (StringUtils.isNotBlank(context.getBizName())) {
            metadata.put("bizName", context.getBizName().trim());
        }
        if (StringUtils.isNotBlank(context.getAlias())) {
            metadata.put("alias", context.getAlias().trim());
        }
        Map<String, Object> modelContext = buildParentModelContext(
                context.getModelName(), context.getModelBizName(),
                context.getTableName(), context.getModelDescription());
        if (!modelContext.isEmpty()) {
            metadata.put("model", modelContext);
        }
        if (StringUtils.isNotBlank(context.getMetricType())) {
            metadata.put("metricType", context.getMetricType().trim());
        }
        if (StringUtils.isNotBlank(context.getDefineType())) {
            metadata.put("defineType", context.getDefineType().trim());
        }
        if (StringUtils.isNotBlank(context.getExpr())) {
            metadata.put("expr", context.getExpr().trim());
        }
        if (StringUtils.isNotBlank(context.getFilterSql())) {
            metadata.put("filterSql", context.getFilterSql().trim());
        }
        List<Map<String, Object>> measureItems = toCompactReferencedMeasures(
                context.getMeasures(), MAX_METRIC_REF_ITEMS);
        if (!measureItems.isEmpty()) {
            metadata.put("measures", measureItems);
        }
        List<Map<String, Object>> metricItems = toCompactMetadata(
                deduplicateSchemaItems(context.getReferencedMetrics()), MAX_METRIC_REF_ITEMS);
        if (!metricItems.isEmpty()) {
            metadata.put("referencedMetrics", metricItems);
        }
        List<Map<String, Object>> fieldItems = toCompactFields(
                context.getFields(), MAX_METRIC_REF_ITEMS);
        if (!fieldItems.isEmpty()) {
            metadata.put("fields", fieldItems);
        }
        if (StringUtils.isNotBlank(context.getDataFormatType())) {
            metadata.put("dataFormatType", context.getDataFormatType().trim());
            if (context.getDataFormat() != null) {
                Map<String, Object> fmt = new LinkedHashMap<>();
                if (context.getDataFormat().getDecimalPlaces() != null) {
                    fmt.put("decimalPlaces", context.getDataFormat().getDecimalPlaces());
                }
                if (context.getDataFormat().isNeedMultiply100()) {
                    fmt.put("needMultiply100", true);
                }
                if (!fmt.isEmpty()) {
                    metadata.put("dataFormat", fmt);
                }
            }
        }
        if (StringUtils.isNotBlank(context.getClassifications())) {
            metadata.put("classifications", context.getClassifications().trim());
        }
        String sensitiveLabel = formatSensitiveLevel(context.getSensitiveLevel());
        if (sensitiveLabel != null) {
            metadata.put("sensitiveLevel", sensitiveLabel);
        }
        if (Integer.valueOf(1).equals(context.getIsTag())) {
            metadata.put("isTag", true);
        }
        if (StringUtils.isNotBlank(context.getRawComment())) {
            metadata.put("columnComment", context.getRawComment().trim());
        }
        List<String> sampleValues = toCompactStrings(context.getSampleValues(), MAX_SAMPLE_VALUES);
        if (!sampleValues.isEmpty()) {
            metadata.put("sampleValues", sampleValues);
        }
        if (StringUtils.isNotBlank(context.getDescription())) {
            metadata.put("currentDesc", context.getDescription().trim());
        }
        return JSON.toJSONString(metadata);
    }

    /**
     * L1 确定性规则：从数据库列注释中提取简洁的展示名称（完整注释仍保留为 rawComment 供后续描述生成）。
     */
    public static String extractShortNameFromComment(String comment) {
        if (StringUtils.isBlank(comment)) {
            return null;
        }
        String cleaned = comment.trim();
        cleaned = stripSymmetricQuotes(cleaned);
        if (StringUtils.isBlank(cleaned)) {
            return null;
        }
        String[] parts = COMMENT_SPLIT_PATTERN.split(cleaned, 2);
        String candidate = parts.length > 0 ? parts[0].trim() : cleaned;
        if (StringUtils.isBlank(candidate)) {
            candidate = cleaned;
        }
        if (candidate.length() > MAX_COMMENT_SHORT_NAME_LEN) {
            candidate = candidate.substring(0, MAX_COMMENT_SHORT_NAME_LEN).trim();
        }
        return StringUtils.isNotBlank(candidate) ? candidate : null;
    }

    /**
     * 对数据库抽样值做单行化、截断与基础 PII 脱敏，避免向大模型发送明文敏感数据或超长文本。
     */
    public static String sanitizeSampleValue(Object raw) {
        if (raw == null) {
            return null;
        }
        String text = String.valueOf(raw).replaceAll("[\\r\\n\\t]+", " ").trim();
        if (StringUtils.isBlank(text)) {
            return null;
        }
        if (CN_MOBILE_PATTERN.matcher(text).matches()) {
            return text.substring(0, 3) + "****" + text.substring(7);
        }
        if (CN_ID_CARD_PATTERN.matcher(text).matches()) {
            return text.substring(0, 4) + "**********" + text.substring(14);
        }
        Matcher emailMatcher = EMAIL_PATTERN.matcher(text);
        if (emailMatcher.matches()) {
            return emailMatcher.group(1) + "***" + emailMatcher.group(3);
        }
        if (text.length() > MAX_SAMPLE_VALUE_LEN) {
            return text.substring(0, MAX_SAMPLE_VALUE_LEN) + "...";
        }
        return text;
    }

    /**
     * L2 批量字段命名：结合字段英文名、数据类型、语义角色与真实抽样值，分批调用 MODEL_FIELD_NAME 推测中文名称。
     */
    public Map<String, String> inferFieldNames(String modelName, String tableName,
            List<FieldNameCandidate> candidates) {
        Map<String, String> result = new LinkedHashMap<>();
        if (candidates == null || candidates.isEmpty()) {
            return result;
        }
        for (int start = 0; start < candidates.size(); start += MAX_FIELD_NAME_BATCH) {
            int end = Math.min(start + MAX_FIELD_NAME_BATCH, candidates.size());
            List<FieldNameCandidate> batch = candidates.subList(start, end);
            Map<String, Object> metadata = new LinkedHashMap<>();
            if (StringUtils.isNotBlank(modelName)) {
                metadata.put("modelName", modelName.trim());
            }
            if (StringUtils.isNotBlank(tableName)) {
                metadata.put("tableName", tableName.trim());
            }
            List<Map<String, Object>> fieldItems = new ArrayList<>(batch.size());
            for (FieldNameCandidate c : batch) {
                if (c == null || StringUtils.isBlank(c.getBizName())) {
                    continue;
                }
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("bizName", c.getBizName().trim());
                if (StringUtils.isNotBlank(c.getDataType())) {
                    item.put("dataType", c.getDataType().trim());
                }
                if (StringUtils.isNotBlank(c.getSemanticRole())) {
                    item.put("semanticRole", c.getSemanticRole().trim());
                }
                if (StringUtils.isNotBlank(c.getAgg())) {
                    item.put("agg", c.getAgg().trim());
                }
                List<String> samples = toCompactStrings(c.getSampleValues(), MAX_SAMPLE_VALUES);
                if (!samples.isEmpty()) {
                    item.put("sampleValues", samples);
                }
                fieldItems.add(item);
            }
            if (fieldItems.isEmpty()) {
                continue;
            }
            metadata.put("fields", fieldItems);

            Map<String, Object> vars = new HashMap<>();
            vars.put("metadata", JSON.toJSONString(metadata));
            RenderedPrompt renderedPrompt = PromptRegistry.getInstance()
                    .render(PROMPT_MODEL_FIELD_NAME, vars);
            Prompt prompt = renderedPrompt.toLangChainPrompt();
            String response = KeyPipelineLogUtils.timedCall(keyPipelineLog,
                    "AliasGenerateHelper.inferFieldNames",
                    StringUtils.defaultIfBlank(modelName, tableName),
                    renderedPrompt, () -> getChatCompletion(prompt));
            parseFieldNameBatchResponse(response, result);
        }
        return result;
    }

    private void parseFieldNameBatchResponse(String response, Map<String, String> target) {
        if (StringUtils.isBlank(response)) {
            return;
        }
        try {
            String json = extractJsonStringFromAiMessage(response);
            JSONArray array = JSON.parseArray(json);
            if (array == null) {
                return;
            }
            for (int i = 0; i < array.size(); i++) {
                JSONObject obj = array.getJSONObject(i);
                if (obj == null) {
                    continue;
                }
                String bizName = StringUtils.trimToNull(obj.getString("bizName"));
                String name = StringUtils.trimToNull(obj.getString("name"));
                if (bizName != null && name != null) {
                    target.put(bizName, stripSymmetricQuotes(name));
                }
            }
        } catch (Exception e) {
            log.warn("Failed to parse MODEL_FIELD_NAME response: {}", response, e);
        }
    }

    /**
     * 生成去重且过滤掉原始名称/英文名的逗号分隔别名串。
     */
    public String generateCleanAliases(String mockType, String name, String bizName, String table,
            String desc) {
        return generateCleanAliases(mockType, name, bizName, table, desc, Collections.emptyList());
    }

    /**
     * 生成去重且过滤掉原始名称/英文名及同模型兄弟字段名的逗号分隔别名串。
     */
    public String generateCleanAliases(String mockType, String name, String bizName, String table,
            String desc, Collection<String> siblingFieldNames) {
        Map<String, Object> variable = new HashMap<>();
        variable.put("table", StringUtils.defaultString(table));
        variable.put("name", StringUtils.defaultString(name));
        variable.put("field", StringUtils.defaultString(bizName));
        variable.put("type", StringUtils.defaultString(mockType));
        variable.put("desc", StringUtils.defaultString(desc));
        variable.put("siblingFields", formatSiblingFieldsMetadata(siblingFieldNames, name, bizName));

        RenderedPrompt renderedPrompt = PromptRegistry.getInstance()
                .render(PROMPT_NAME_ALIAS, variable);
        Prompt prompt = renderedPrompt.toLangChainPrompt();
        String response = KeyPipelineLogUtils.timedCall(keyPipelineLog,
                "AliasGenerateHelper.generateCleanAliases",
                StringUtils.defaultIfBlank(name, bizName),
                renderedPrompt, () -> getChatCompletion(prompt));
        if (StringUtils.isBlank(response)) {
            return "";
        }
        try {
            String json = extractJsonStringFromAiMessage(response);
            JSONArray array = JSON.parseArray(json);
            if (array == null || array.isEmpty()) {
                return "";
            }
            Set<String> forbidden = new HashSet<>();
            String trimmedName = StringUtils.trimToEmpty(name);
            String trimmedBiz = StringUtils.trimToEmpty(bizName);
            if (StringUtils.isNotBlank(trimmedName)) {
                forbidden.add(trimmedName.toLowerCase());
            }
            if (StringUtils.isNotBlank(trimmedBiz)) {
                forbidden.add(trimmedBiz.toLowerCase());
            }
            if (siblingFieldNames != null) {
                for (String sibling : siblingFieldNames) {
                    if (StringUtils.isNotBlank(sibling)) {
                        forbidden.add(sibling.trim().toLowerCase());
                    }
                }
            }
            Set<String> seen = new HashSet<>();
            List<String> cleaned = new ArrayList<>();
            for (int i = 0; i < array.size(); i++) {
                String rawItem = StringUtils.trimToNull(array.getString(i));
                if (rawItem == null) {
                    continue;
                }
                String item = stripSymmetricQuotes(rawItem);
                if (StringUtils.isBlank(item) || forbidden.contains(item.toLowerCase())) {
                    continue;
                }
                if (seen.add(item.toLowerCase())) {
                    cleaned.add(item);
                }
                if (cleaned.size() >= 4) {
                    break;
                }
            }
            return String.join(",", cleaned);
        } catch (Exception e) {
            log.warn("Failed to parse alias JSON for name={}, bizName={}: {}", name, bizName,
                    response, e);
            return "";
        }
    }

    private static final int MAX_SIBLING_FIELDS_IN_ALIAS_PROMPT = 20;

    static String formatSiblingFieldsMetadata(Collection<String> siblingFieldNames,
            String selfName, String selfBizName) {
        if (siblingFieldNames == null || siblingFieldNames.isEmpty()) {
            return "";
        }
        String normSelfName = StringUtils.trimToEmpty(selfName).toLowerCase();
        String normSelfBiz = StringUtils.trimToEmpty(selfBizName).toLowerCase();
        LinkedHashSet<String> siblings = new LinkedHashSet<>();
        for (String raw : siblingFieldNames) {
            String trimmed = StringUtils.trimToNull(raw);
            if (trimmed == null) {
                continue;
            }
            String lower = trimmed.toLowerCase();
            if (lower.equals(normSelfName) || lower.equals(normSelfBiz)) {
                continue;
            }
            siblings.add(trimmed);
            if (siblings.size() >= MAX_SIBLING_FIELDS_IN_ALIAS_PROMPT) {
                break;
            }
        }
        if (siblings.isEmpty()) {
            return "";
        }
        return "\n#SameModelOtherFields: " + JSON.toJSONString(new ArrayList<>(siblings));
    }

    private static String stripSymmetricQuotes(String text) {
        if (text == null || text.length() < 2) {
            return text;
        }
        String cleaned = text.trim();
        if (cleaned.length() >= 2) {
            char first = cleaned.charAt(0);
            char last = cleaned.charAt(cleaned.length() - 1);
            boolean symmetricPair = (first == '"' && last == '"')
                    || (first == '\'' && last == '\'')
                    || (first == '“' && last == '”');
            if (symmetricPair && cleaned.indexOf(last, 1) == cleaned.length() - 1) {
                return cleaned.substring(1, cleaned.length() - 1).trim();
            }
        }
        return cleaned;
    }

    static String formatSensitiveLevel(Integer sensitiveLevel) {
        if (sensitiveLevel == null) {
            return null;
        }
        for (SensitiveLevelEnum level : SensitiveLevelEnum.values()) {
            if (level.getCode().equals(sensitiveLevel)) {
                return level.name();
            }
        }
        return String.valueOf(sensitiveLevel);
    }

    private boolean isTimeTypeString(String type) {
        if (StringUtils.isBlank(type)) {
            return false;
        }
        String normalized = type.trim();
        return "time".equalsIgnoreCase(normalized) || "partition_time".equalsIgnoreCase(normalized);
    }

    private Map<String, Object> buildParentModelContext(String modelName, String modelBizName,
            String tableName, String modelDescription) {
        Map<String, Object> model = new LinkedHashMap<>();
        String trimmedName = StringUtils.trimToNull(modelName);
        String trimmedBizName = StringUtils.trimToNull(modelBizName);
        if (trimmedName != null) {
            model.put("name", trimmedName);
        }
        if (trimmedBizName != null && !StringUtils.equals(trimmedName, trimmedBizName)) {
            model.put("bizName", trimmedBizName);
        }
        if (StringUtils.isNotBlank(tableName)) {
            model.put("tableName", tableName.trim());
        }
        if (StringUtils.isNotBlank(modelDescription)) {
            model.put("description", modelDescription.trim());
        }
        return model;
    }

    private List<Map<String, Object>> toCompactReferencedMeasures(List<Measure> measures,
            int limit) {
        if (measures == null || measures.isEmpty()) {
            return List.of();
        }
        Set<String> seen = new HashSet<>();
        List<Map<String, Object>> result = new ArrayList<>();
        for (Measure m : measures) {
            if (m == null) {
                continue;
            }
            if (result.size() >= limit) {
                break;
            }
            String trimmedName = StringUtils.trimToNull(m.getName());
            String trimmedBizName = StringUtils.trimToNull(m.getBizName());
            String key = trimmedBizName != null ? trimmedBizName.toLowerCase()
                    : StringUtils.defaultString(trimmedName).toLowerCase();
            if (StringUtils.isBlank(key) || !seen.add(key)) {
                continue;
            }
            Map<String, Object> map = new LinkedHashMap<>();
            if (trimmedName != null) {
                map.put("name", trimmedName);
            }
            if (trimmedBizName != null && !StringUtils.equals(trimmedName, trimmedBizName)) {
                map.put("bizName", trimmedBizName);
            }
            if (StringUtils.isNotBlank(m.getAgg())) {
                map.put("agg", m.getAgg().trim());
            }
            if (StringUtils.isNotBlank(m.getExpr())
                    && !StringUtils.equals(m.getExpr().trim(), trimmedBizName)) {
                map.put("expr", m.getExpr().trim());
            }
            if (StringUtils.isNotBlank(m.getUnit())) {
                map.put("unit", m.getUnit().trim());
            }
            if (StringUtils.isNotBlank(m.getConstraint())) {
                map.put("constraint", m.getConstraint().trim());
            }
            if (StringUtils.isNotBlank(m.getDescription())) {
                map.put("description", m.getDescription().trim());
            }
            if (!map.isEmpty()) {
                result.add(map);
            }
        }
        return result;
    }

    private List<Map<String, Object>> toCompactFields(List<Field> fields, int limit) {
        if (fields == null || fields.isEmpty()) {
            return List.of();
        }
        Set<String> seen = new HashSet<>();
        List<Map<String, Object>> result = new ArrayList<>();
        for (Field f : fields) {
            if (f == null || StringUtils.isBlank(f.getFieldName())) {
                continue;
            }
            if (result.size() >= limit) {
                break;
            }
            String fieldName = f.getFieldName().trim();
            if (!seen.add(fieldName.toLowerCase())) {
                continue;
            }
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("fieldName", fieldName);
            if (StringUtils.isNotBlank(f.getDataType())) {
                map.put("dataType", f.getDataType().trim());
            }
            result.add(map);
        }
        return result;
    }

    private List<Map<String, Object>> toCompactDimValueExamples(List<DimValueMap> maps,
            int limit) {
        if (maps == null || maps.isEmpty()) {
            return List.of();
        }
        List<Map<String, Object>> result = new ArrayList<>();
        for (DimValueMap item : maps) {
            if (item == null) {
                continue;
            }
            if (result.size() >= limit) {
                break;
            }
            Map<String, Object> entry = new LinkedHashMap<>();
            if (StringUtils.isNotBlank(item.getTechName())) {
                entry.put("techName", item.getTechName().trim());
            }
            if (StringUtils.isNotBlank(item.getBizName())) {
                entry.put("bizName", item.getBizName().trim());
            } else if (StringUtils.isNotBlank(item.getValue())) {
                entry.put("value", item.getValue().trim());
            }
            if (!entry.isEmpty()) {
                result.add(entry);
            }
        }
        return result;
    }

    private List<String> toCompactStrings(List<String> values, int limit) {
        if (values == null || values.isEmpty()) {
            return List.of();
        }
        Set<String> seen = new HashSet<>();
        List<String> result = new ArrayList<>();
        for (String v : values) {
            if (StringUtils.isBlank(v)) {
                continue;
            }
            if (result.size() >= limit) {
                break;
            }
            String trimmed = v.trim();
            if (seen.add(trimmed)) {
                result.add(trimmed);
            }
        }
        return result;
    }

    public String generateDataSetDescription(String name, String bizName, List<String> dimensions,
            List<String> metrics, String desc, String customPrompt) {
        return generateDataSetDescription(
                name,
                bizName,
                List.of(),
                toNameOnlyItems(dimensions),
                toNameOnlyItems(metrics),
                desc,
                customPrompt);
    }

    public String generateDataSetDescription(String name, String bizName,
            List<? extends SchemaItem> models, List<? extends SchemaItem> dimensions,
            List<? extends SchemaItem> metrics, String desc, String customPrompt) {
        List<SchemaItem> prioritizedDims = prioritizeSchemaItems(deduplicateSchemaItems(dimensions));
        List<SchemaItem> prioritizedMetrics = prioritizeSchemaItems(deduplicateSchemaItems(metrics));
        String metadataJson = serializeDataSetDescriptionMetadataJson(
                name, bizName, models, prioritizedDims, prioritizedMetrics, desc);

        Map<String, Object> variable = new HashMap<>();
        variable.put("metadata", metadataJson);
        variable.put("customPrompt", formatCustomPromptRule(customPrompt));
        // 兼容外部自定义 v1 覆盖模板的旧变量名（内置 v2 模板仅消费 metadata 与 customPrompt）
        variable.put("name", StringUtils.defaultString(name));
        variable.put("bizName", StringUtils.defaultString(bizName));
        variable.put("desc", StringUtils.defaultString(desc));
        variable.put("dimensions", JSON.toJSONString(toCompactMetadata(prioritizedDims, MAX_DATASET_DESC_FIELDS)));
        variable.put("metrics", JSON.toJSONString(toCompactMetadata(prioritizedMetrics, MAX_DATASET_DESC_FIELDS)));

        RenderedPrompt renderedPrompt = PromptRegistry.getInstance()
                .render(PROMPT_DATASET_DESC, variable);
        Prompt prompt = renderedPrompt.toLangChainPrompt();
        String response = KeyPipelineLogUtils.timedCall(keyPipelineLog,
                "AliasGenerateHelper.generateDataSetDescription", name, renderedPrompt,
                () -> getChatCompletion(prompt));
        return cleanPlainDescription(response);
    }

    String buildDataSetDescriptionMetadataJson(String name, String bizName,
            List<? extends SchemaItem> models, List<? extends SchemaItem> dimensions,
            List<? extends SchemaItem> metrics, String desc) {
        List<SchemaItem> prioritizedDims = prioritizeSchemaItems(deduplicateSchemaItems(dimensions));
        List<SchemaItem> prioritizedMetrics = prioritizeSchemaItems(deduplicateSchemaItems(metrics));
        return serializeDataSetDescriptionMetadataJson(
                name, bizName, models, prioritizedDims, prioritizedMetrics, desc);
    }

    private String serializeDataSetDescriptionMetadataJson(String name, String bizName,
            List<? extends SchemaItem> models, List<SchemaItem> prioritizedDims,
            List<SchemaItem> prioritizedMetrics, String desc) {
        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("name", StringUtils.defaultString(name));
        if (StringUtils.isNotBlank(bizName)) {
            metadata.put("bizName", bizName.trim());
        }
        if (StringUtils.isNotBlank(desc)) {
            metadata.put("currentDesc", desc.trim());
        }

        List<Map<String, Object>> modelItems = toCompactMetadata(
                deduplicateSchemaItems(models), MAX_DATASET_DESC_FIELDS);
        if (!modelItems.isEmpty()) {
            metadata.put("models", modelItems);
        }

        metadata.put("dimensions", toCompactMetadata(prioritizedDims, MAX_DATASET_DESC_FIELDS));
        if (prioritizedDims.size() > MAX_DATASET_DESC_FIELDS) {
            metadata.put("totalDimensions", prioritizedDims.size());
        }
        metadata.put("metrics", toCompactMetadata(prioritizedMetrics, MAX_DATASET_DESC_FIELDS));
        if (prioritizedMetrics.size() > MAX_DATASET_DESC_FIELDS) {
            metadata.put("totalMetrics", prioritizedMetrics.size());
        }
        return JSON.toJSONString(metadata);
    }

    /**
     * 稳定优先级排序（用于宽表截断前保护高价值字段）：时间维度优先 → 有业务描述的字段优先 → 其余保持原顺序。
     */
    private List<SchemaItem> prioritizeSchemaItems(List<? extends SchemaItem> items) {
        if (items == null || items.size() <= 1) {
            return items == null ? List.of() : new ArrayList<>(items);
        }
        List<SchemaItem> timeItems = new ArrayList<>();
        List<SchemaItem> describedItems = new ArrayList<>();
        List<SchemaItem> otherItems = new ArrayList<>();
        for (SchemaItem item : items) {
            if (isTimeDimension(item)) {
                timeItems.add(item);
            } else if (StringUtils.isNotBlank(item.getDescription())) {
                describedItems.add(item);
            } else {
                otherItems.add(item);
            }
        }
        List<SchemaItem> ordered = new ArrayList<>(items.size());
        ordered.addAll(timeItems);
        ordered.addAll(describedItems);
        ordered.addAll(otherItems);
        return ordered;
    }

    private boolean isTimeDimension(SchemaItem item) {
        if (item instanceof DimensionResp dim && dim.getType() != null) {
            String typeName = dim.getType().name();
            return "time".equalsIgnoreCase(typeName) || "partition_time".equalsIgnoreCase(typeName);
        }
        return false;
    }

    private List<SchemaItem> toNameOnlyItems(List<String> names) {
        if (names == null || names.isEmpty()) {
            return List.of();
        }
        List<SchemaItem> items = new ArrayList<>();
        for (String n : names) {
            if (StringUtils.isNotBlank(n)) {
                SchemaItem item = new SchemaItem();
                item.setName(n.trim());
                items.add(item);
            }
        }
        return items;
    }

    private List<? extends SchemaItem> deduplicateSchemaItems(List<? extends SchemaItem> items) {
        if (items == null || items.isEmpty()) {
            return List.of();
        }
        Map<String, SchemaItem> unique = new LinkedHashMap<>();
        for (SchemaItem item : items) {
            if (item == null) {
                continue;
            }
            String key = StringUtils.isNotBlank(item.getBizName())
                    ? item.getBizName().trim().toLowerCase()
                    : StringUtils.defaultString(item.getName()).trim().toLowerCase();
            if (StringUtils.isBlank(key)) {
                continue;
            }
            SchemaItem existing = unique.get(key);
            if (existing == null
                    || (StringUtils.isBlank(existing.getDescription())
                    && StringUtils.isNotBlank(item.getDescription()))) {
                unique.put(key, item);
            }
        }
        return new ArrayList<>(unique.values());
    }

    private List<Map<String, Object>> toCompactMetadata(List<? extends SchemaItem> items, int limit) {
        if (items == null || items.isEmpty()) {
            return List.of();
        }
        List<Map<String, Object>> result = new ArrayList<>();
        for (SchemaItem item : items) {
            if (item == null) {
                continue;
            }
            if (result.size() >= limit) {
                break;
            }
            Map<String, Object> map = new LinkedHashMap<>();
            String trimmedName = StringUtils.trimToNull(item.getName());
            String trimmedBizName = StringUtils.trimToNull(item.getBizName());
            if (trimmedName != null) {
                map.put("name", trimmedName);
            }
            if (trimmedBizName != null && !StringUtils.equals(trimmedName, trimmedBizName)) {
                map.put("bizName", trimmedBizName);
            }
            if (item instanceof DimensionResp dim && dim.getType() != null) {
                String typeName = dim.getType().name();
                if ("time".equalsIgnoreCase(typeName) || "partition_time".equalsIgnoreCase(typeName)) {
                    map.put("type", typeName);
                }
            }
            if (StringUtils.isNotBlank(item.getDescription())) {
                map.put("description", item.getDescription().trim());
            }
            if (!map.isEmpty()) {
                result.add(map);
            }
        }
        return result;
    }

    private String formatCustomPromptRule(String customPrompt) {
        if (StringUtils.isBlank(customPrompt)) {
            return "";
        }
        String profile = PromptRegistry.getInstance().getActiveProfile();
        if (profile != null && profile.toLowerCase().startsWith("en")) {
            return "\n7. Additional requirement: " + customPrompt.trim();
        }
        return "\n7. 补充要求：" + customPrompt.trim();
    }

    static String cleanPlainDescription(String raw) {
        if (StringUtils.isBlank(raw)) {
            return "";
        }
        String cleaned = raw.trim();
        cleaned = LEADING_DESC_PREFIX_PATTERN.matcher(cleaned).replaceFirst("").trim();
        Matcher fenceMatcher = CODE_FENCE_PATTERN.matcher(cleaned);
        if (fenceMatcher.matches()) {
            cleaned = fenceMatcher.group(1).trim();
        }
        cleaned = LEADING_DESC_PREFIX_PATTERN.matcher(cleaned).replaceFirst("").trim();
        if (cleaned.length() >= 2) {
            char first = cleaned.charAt(0);
            char last = cleaned.charAt(cleaned.length() - 1);
            boolean symmetricPair = (first == '"' && last == '"')
                    || (first == '\'' && last == '\'')
                    || (first == '“' && last == '”');
            if (symmetricPair && cleaned.indexOf(last, 1) == cleaned.length() - 1) {
                cleaned = cleaned.substring(1, cleaned.length() - 1).trim();
            }
        }
        return cleaned;
    }

    public String generateModelDescription(ModelDescReq req) {
        if (req == null) {
            return "";
        }
        List<SchemaItem> prioritizedDims =
                prioritizeSchemaItems(deduplicateSchemaItems(req.getDimensions()));
        List<SchemaItem> prioritizedMetrics =
                prioritizeSchemaItems(deduplicateSchemaItems(req.getMetrics()));
        String metadataJson = buildModelDescriptionMetadataJson(req, prioritizedDims, prioritizedMetrics);

        Map<String, Object> variable = new HashMap<>();
        variable.put("metadata", metadataJson);
        variable.put("customPrompt", formatCustomPromptRule(req.getPrompt()));
        // 兼容外部自定义 v1 覆盖模板的旧变量名（内置 v2 模板仅消费 metadata 与 customPrompt）
        variable.put("name", StringUtils.defaultString(req.getName()));
        variable.put("bizName", StringUtils.defaultString(req.getBizName()));
        variable.put("description", StringUtils.defaultString(req.getDescription()));
        variable.put("dimensions",
                JSON.toJSONString(toCompactMetadata(prioritizedDims, MAX_DATASET_DESC_FIELDS)));
        variable.put("metrics",
                JSON.toJSONString(toCompactMetadata(prioritizedMetrics, MAX_DATASET_DESC_FIELDS)));

        RenderedPrompt renderedPrompt = PromptRegistry.getInstance()
                .render(PROMPT_MODEL_DESC, variable);
        Prompt prompt = renderedPrompt.toLangChainPrompt();
        String response = KeyPipelineLogUtils.timedCall(keyPipelineLog,
                "AliasGenerateHelper.generateModelDescription", req.getName(), renderedPrompt,
                () -> getChatCompletion(prompt));
        return cleanPlainDescription(response);
    }

    String buildModelDescriptionMetadataJson(ModelDescReq req) {
        List<SchemaItem> prioritizedDims =
                prioritizeSchemaItems(deduplicateSchemaItems(req.getDimensions()));
        List<SchemaItem> prioritizedMetrics =
                prioritizeSchemaItems(deduplicateSchemaItems(req.getMetrics()));
        return buildModelDescriptionMetadataJson(req, prioritizedDims, prioritizedMetrics);
    }

    private String buildModelDescriptionMetadataJson(ModelDescReq req,
            List<SchemaItem> prioritizedDims, List<SchemaItem> prioritizedMetrics) {
        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("name", StringUtils.defaultString(req.getName()));
        if (StringUtils.isNotBlank(req.getBizName())) {
            metadata.put("bizName", req.getBizName().trim());
        }
        if (StringUtils.isNotBlank(req.getTableName())) {
            metadata.put("tableName", req.getTableName().trim());
        }
        if (StringUtils.isNotBlank(req.getDescription())) {
            metadata.put("currentDesc", req.getDescription().trim());
        }

        List<Map<String, Object>> identifierItems =
                toCompactIdentifiers(req.getIdentifiers(), MAX_DATASET_DESC_FIELDS);
        if (!identifierItems.isEmpty()) {
            metadata.put("identifiers", identifierItems);
        }

        metadata.put("dimensions", toCompactMetadata(prioritizedDims, MAX_DATASET_DESC_FIELDS));
        if (prioritizedDims.size() > MAX_DATASET_DESC_FIELDS) {
            metadata.put("totalDimensions", prioritizedDims.size());
        }

        metadata.put("metrics", toCompactMetadata(prioritizedMetrics, MAX_DATASET_DESC_FIELDS));
        if (prioritizedMetrics.size() > MAX_DATASET_DESC_FIELDS) {
            metadata.put("totalMetrics", prioritizedMetrics.size());
        }

        List<Map<String, Object>> allUnpublishedMeasures =
                toCompactUnpublishedMeasures(req.getMeasures(), prioritizedMetrics);
        if (!allUnpublishedMeasures.isEmpty()) {
            metadata.put("measures", allUnpublishedMeasures.size() > MAX_DATASET_DESC_FIELDS
                    ? allUnpublishedMeasures.subList(0, MAX_DATASET_DESC_FIELDS)
                    : allUnpublishedMeasures);
            if (allUnpublishedMeasures.size() > MAX_DATASET_DESC_FIELDS) {
                metadata.put("totalMeasures", allUnpublishedMeasures.size());
            }
        }
        return JSON.toJSONString(metadata);
    }

    private List<Map<String, Object>> toCompactIdentifiers(List<Identify> identifiers, int limit) {
        if (identifiers == null || identifiers.isEmpty()) {
            return List.of();
        }
        List<Identify> ordered = new ArrayList<>(identifiers.size());
        List<Identify> secondary = new ArrayList<>();
        for (Identify id : identifiers) {
            if (id == null) {
                continue;
            }
            if ("primary".equalsIgnoreCase(id.getType())) {
                ordered.add(id);
            } else {
                secondary.add(id);
            }
        }
        ordered.addAll(secondary);

        Set<String> seen = new HashSet<>();
        List<Map<String, Object>> result = new ArrayList<>();
        for (Identify id : ordered) {
            if (result.size() >= limit) {
                break;
            }
            String trimmedName = StringUtils.trimToNull(id.getName());
            String trimmedBizName = StringUtils.trimToNull(id.getBizName());
            String key = trimmedBizName != null
                    ? trimmedBizName.toLowerCase()
                    : StringUtils.defaultString(trimmedName).toLowerCase();
            if (StringUtils.isBlank(key) || !seen.add(key)) {
                continue;
            }
            Map<String, Object> map = new LinkedHashMap<>();
            if (trimmedName != null) {
                map.put("name", trimmedName);
            }
            if (trimmedBizName != null && !StringUtils.equals(trimmedName, trimmedBizName)) {
                map.put("bizName", trimmedBizName);
            }
            if (StringUtils.isNotBlank(id.getType())) {
                map.put("type", id.getType().trim());
            }
            if (!map.isEmpty()) {
                result.add(map);
            }
        }
        return result;
    }

    private List<Map<String, Object>> toCompactUnpublishedMeasures(List<Measure> measures,
            List<SchemaItem> publishedMetrics) {
        if (measures == null || measures.isEmpty()) {
            return List.of();
        }
        Set<String> publishedKeys = new HashSet<>();
        if (publishedMetrics != null) {
            for (SchemaItem metric : publishedMetrics) {
                if (metric == null) {
                    continue;
                }
                if (StringUtils.isNotBlank(metric.getBizName())) {
                    publishedKeys.add(metric.getBizName().trim().toLowerCase());
                }
                if (StringUtils.isNotBlank(metric.getName())) {
                    publishedKeys.add(metric.getName().trim().toLowerCase());
                }
            }
        }
        // 优先保留带业务描述的未发布度量，再保留其余度量；已创建为指标(isCreateMetric=1)的度量由指标表统一控制上下线，避免已下线指标借由 measures 回流
        List<Measure> described = new ArrayList<>();
        List<Measure> others = new ArrayList<>();
        for (Measure m : measures) {
            if (m == null || Integer.valueOf(1).equals(m.getIsCreateMetric())) {
                continue;
            }
            if (StringUtils.isNotBlank(m.getDescription())) {
                described.add(m);
            } else {
                others.add(m);
            }
        }
        List<Measure> ordered = new ArrayList<>(described.size() + others.size());
        ordered.addAll(described);
        ordered.addAll(others);

        Set<String> seen = new HashSet<>();
        List<Map<String, Object>> result = new ArrayList<>();
        for (Measure measure : ordered) {
            String trimmedName = StringUtils.trimToNull(measure.getName());
            String trimmedBizName = StringUtils.trimToNull(measure.getBizName());
            String bizKey = trimmedBizName != null ? trimmedBizName.toLowerCase() : "";
            String nameKey = trimmedName != null ? trimmedName.toLowerCase() : "";
            String dedupKey = StringUtils.isNotBlank(bizKey) ? bizKey : nameKey;
            if (StringUtils.isBlank(dedupKey)
                    || (StringUtils.isNotBlank(bizKey) && publishedKeys.contains(bizKey))
                    || (StringUtils.isNotBlank(nameKey) && publishedKeys.contains(nameKey))
                    || !seen.add(dedupKey)) {
                continue;
            }
            Map<String, Object> map = new LinkedHashMap<>();
            if (trimmedName != null) {
                map.put("name", trimmedName);
            }
            if (trimmedBizName != null && !StringUtils.equals(trimmedName, trimmedBizName)) {
                map.put("bizName", trimmedBizName);
            }
            if (StringUtils.isNotBlank(measure.getAgg())) {
                map.put("agg", measure.getAgg().trim());
            }
            if (StringUtils.isNotBlank(measure.getUnit())) {
                map.put("unit", measure.getUnit().trim());
            }
            if (StringUtils.isNotBlank(measure.getDescription())) {
                map.put("description", measure.getDescription().trim());
            }
            if (!map.isEmpty()) {
                result.add(map);
            }
        }
        return result;
    }

    protected String getChatCompletion(Prompt prompt) {
        UserMessage from = prompt.toUserMessage();

        ChatLanguageModel chatLanguageModel = ModelProvider.getChatModel();
        Response<AiMessage> response = chatLanguageModel.generate(from);
        return response != null && response.content() != null ? response.content().text() : "";
    }

    private static String extractString(String targetString, String left, String right,
            Boolean exclusionFlag) {
        if (targetString == null || left == null || right == null || exclusionFlag == null) {
            return targetString;
        }
        if (left.equals(right)) {
            int firstIndex = targetString.indexOf(left);
            if (firstIndex == -1) {
                return null;
            }
            int secondIndex = targetString.indexOf(left, firstIndex + left.length());
            if (secondIndex == -1) {
                return null;
            }
            String extractedString =
                    targetString.substring(firstIndex + left.length(), secondIndex);
            if (!exclusionFlag) {
                extractedString = left + extractedString + right;
            }
            return extractedString;
        } else {
            int leftIndex = targetString.indexOf(left);
            if (leftIndex == -1) {
                return null;
            }
            int start = leftIndex + left.length();
            int rightIndex = targetString.indexOf(right, start);
            if (rightIndex == -1) {
                return null;
            }
            String extractedString = targetString.substring(start, rightIndex);
            if (!exclusionFlag) {
                extractedString = left + extractedString + right;
            }
            return extractedString;
        }
    }

    public static String extractJsonStringFromAiMessage(String aiMessage) {
        class BoundaryPattern {
            final String left;
            final String right;
            final Boolean exclusionFlag;

            public BoundaryPattern(String start, String end, Boolean includeMarkers) {
                this.left = start;
                this.right = end;
                this.exclusionFlag = includeMarkers;
            }
        }
        BoundaryPattern[] patterns = {
                        // 不做任何匹配
                        new BoundaryPattern(null, null, null),
                        // ```{"name":"Alice","age":25,"city":"NewYork"}```
                        new BoundaryPattern("```", "```", true),
                        // ```json {"name":"Alice","age":25,"city":"NewYork"}```
                        new BoundaryPattern("```json", "```", true),
                        // ```JSON {"name":"Alice","age":25,"city":"NewYork"}```
                        new BoundaryPattern("```JSON", "```", true),
                        // {"name":"Alice","age":25,"city":"NewYork"}
                        new BoundaryPattern("{", "}", false),
                        // ["Alice", "Bob"]
                        new BoundaryPattern("[", "]", false)};
        for (BoundaryPattern pattern : patterns) {
            String extracted =
                    extractString(aiMessage, pattern.left, pattern.right, pattern.exclusionFlag);
            if (extracted == null) {
                continue;
            }
            // 判断是否能解析为Object或者Array
            try {
                JSON.parseObject(extracted);
                return extracted;
            } catch (JSONException ignored) {
                // ignored
            }
            try {
                JSON.parseArray(extracted);
                return extracted;
            } catch (JSONException ignored) {
                // ignored
            }
        }
        throw new JSONException("json extract failed");
    }
}
