package com.tencent.supersonic.headless.server.utils;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONException;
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
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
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
    public static final String PROMPT_NAME_ALIAS = "NAME_ALIAS";
    public static final String PROMPT_VALUE_ALIAS = "VALUE_ALIAS";
    static final int MAX_DATASET_DESC_FIELDS = 40;
    private static final Pattern CODE_FENCE_PATTERN =
            Pattern.compile("^```[a-zA-Z0-9_-]*\\s*\\n?([\\s\\S]*?)\\n?```$");
    private static final Pattern LEADING_DESC_PREFIX_PATTERN = Pattern.compile(
            "^(?:(?:数据集|模型)(?:业务)?描述|业务描述|描述|(?:Dataset|Model)\\s+Description|Description)\\s*[:：]\\s*",
            Pattern.CASE_INSENSITIVE);

    public String generateAlias(String mockType, String name, String bizName, String table,
            String desc) {
        Map<String, Object> variable = new HashMap<>();
        variable.put("table", table);
        variable.put("name", name);
        variable.put("field", bizName);
        variable.put("type", mockType);
        variable.put("desc", desc);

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
        Map<String, Object> variable = new HashMap<>();
        variable.put("name", name != null ? name : "");
        variable.put("field", bizName != null ? bizName : "");
        variable.put("alias", alias != null ? alias : "");
        variable.put("type", type != null ? type : "");
        variable.put("sensitiveLevel", sensitiveLevel != null ? sensitiveLevel : 0);
        variable.put("desc", desc != null ? desc : "");

        variable.put("customPrompt", formatCustomPromptPrefix(customPrompt));

        Prompt prompt = PromptRegistry.getInstance()
                .render(PROMPT_DIMENSION_DESC, variable)
                .toLangChainPrompt();
        String response = getChatCompletion(prompt);
        KeyPipelineLogUtils.logModelCall(keyPipelineLog,
                "AliasGenerateHelper.generateDimensionDescription", null, prompt.text(), response);
        return response != null ? response.trim() : "";
    }

    public String generateMetricDescription(String name, String bizName, String alias,
            String desc, String customPrompt) {
        Map<String, Object> variable = new HashMap<>();
        variable.put("name", name != null ? name : "");
        variable.put("bizName", bizName != null ? bizName : "");
        variable.put("alias", alias != null ? alias : "");
        variable.put("desc", desc != null ? desc : "");

        variable.put("customPrompt", formatCustomPromptPrefix(customPrompt));

        Prompt prompt = PromptRegistry.getInstance()
                .render(PROMPT_METRIC_DESC, variable)
                .toLangChainPrompt();
        String response = getChatCompletion(prompt);
        KeyPipelineLogUtils.logModelCall(keyPipelineLog,
                "AliasGenerateHelper.generateMetricDescription", null, prompt.text(), response);
        return response != null ? response.trim() : "";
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

    private String formatCustomPromptPrefix(String customPrompt) {
        if (StringUtils.isBlank(customPrompt)) {
            return "";
        }
        String profile = PromptRegistry.getInstance().getActiveProfile();
        if (profile != null && profile.toLowerCase().startsWith("en")) {
            return "Additional requirement: " + customPrompt + "; ";
        }
        return "补充提示词要求: " + customPrompt + "；";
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
