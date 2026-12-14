package com.tencent.supersonic.headless.server.utils;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONException;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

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
            "^(?:数据集(?:业务)?描述|业务描述|描述|Dataset\\s+Description|Description)\\s*[:：]\\s*",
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
        List<? extends SchemaItem> dedupDims = prioritizeSchemaItems(deduplicateSchemaItems(dimensions));
        List<? extends SchemaItem> dedupMetrics = prioritizeSchemaItems(deduplicateSchemaItems(metrics));
        String metadataJson = buildDataSetDescriptionMetadataJson(
                name, bizName, models, dedupDims, dedupMetrics, desc);

        Map<String, Object> variable = new HashMap<>();
        variable.put("metadata", metadataJson);
        variable.put("customPrompt", formatCustomPromptRule(customPrompt));
        // 兼容外部自定义 v1 覆盖模板的旧变量名（内置 v2 模板仅消费 metadata 与 customPrompt）
        variable.put("name", StringUtils.defaultString(name));
        variable.put("bizName", StringUtils.defaultString(bizName));
        variable.put("desc", StringUtils.defaultString(desc));
        variable.put("dimensions", JSON.toJSONString(toCompactMetadata(dedupDims, MAX_DATASET_DESC_FIELDS)));
        variable.put("metrics", JSON.toJSONString(toCompactMetadata(dedupMetrics, MAX_DATASET_DESC_FIELDS)));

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

        List<? extends SchemaItem> prioritizedDims = prioritizeSchemaItems(deduplicateSchemaItems(dimensions));
        List<? extends SchemaItem> prioritizedMetrics = prioritizeSchemaItems(deduplicateSchemaItems(metrics));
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
            if (StringUtils.isNotBlank(item.getName())) {
                map.put("name", item.getName().trim());
            }
            if (StringUtils.isNotBlank(item.getBizName())
                    && !StringUtils.equals(item.getName(), item.getBizName())) {
                map.put("bizName", item.getBizName().trim());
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
        Map<String, Object> variable = new HashMap<>();
        variable.put("name", StringUtils.defaultString(req.getName()));
        variable.put("bizName", StringUtils.defaultString(req.getBizName()));
        variable.put("description", StringUtils.defaultString(req.getDescription()));
        variable.put("dimensions", JSON.toJSONString(toDescriptionMetadata(req.getDimensions())));
        variable.put("metrics", JSON.toJSONString(toDescriptionMetadata(req.getMetrics())));
        variable.put("customPrompt", formatCustomPromptPrefix(req.getPrompt()));

        Prompt prompt = PromptRegistry.getInstance()
                .render(PROMPT_MODEL_DESC, variable)
                .toLangChainPrompt();
        String response = getChatCompletion(prompt);
        KeyPipelineLogUtils.logModelCall(keyPipelineLog,
                "AliasGenerateHelper.generateModelDescription", null, prompt.text(), response);
        return response != null ? response.trim() : "";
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

    private List<Map<String, String>> toDescriptionMetadata(List<SchemaItem> items) {
        if (items == null) {
            return List.of();
        }
        return items.stream().map(item -> {
            Map<String, String> metadata = new HashMap<>();
            metadata.put("name", StringUtils.defaultString(item.getName()));
            metadata.put("bizName", StringUtils.defaultString(item.getBizName()));
            metadata.put("description", StringUtils.defaultString(item.getDescription()));
            return metadata;
        }).collect(Collectors.toList());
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
