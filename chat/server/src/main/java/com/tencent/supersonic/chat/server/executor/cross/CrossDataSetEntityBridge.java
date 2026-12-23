package com.tencent.supersonic.chat.server.executor.cross;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.tencent.supersonic.common.langchain4j.provider.ModelProvider;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.prompt.PromptRegistry;
import com.tencent.supersonic.common.prompt.RenderedPrompt;
import com.tencent.supersonic.common.trace.PipelineTrace;
import com.tencent.supersonic.common.util.KeyPipelineLogUtils;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaValueMap;
import dev.langchain4j.model.chat.ChatLanguageModel;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.collections.CollectionUtils;
import org.apache.commons.lang3.StringUtils;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Zero-manual-ontology lightweight cross-dataset entity bridge.
 *
 * <p>Three-stage alignment:
 * <ul>
 *   <li>L1 (0ms deterministic): exact normalized match, bidirectional {@link SchemaValueMap}
 *       (DimValueMaps) alias lookup, and safe entity-category suffix normalization.</li>
 *   <li>L2 (low-cardinality residual only): scoped Caffeine cache + single compact LLM equivalence
 *       confirmation ({@code ENTITY_BRIDGE_MATCH}) guarded by a max cardinality cap. Never relies
 *       on raw vector similarity alone to decide entity equivalence.</li>
 *   <li>L3 (observability): emits structured alignment pairs and unmatched keys for
 *       {@code PipelineTrace} and {@code DataInterpretHelper}.</li>
 * </ul>
 */
@Slf4j
public class CrossDataSetEntityBridge {

    public static final String PROMPT_ENTITY_BRIDGE_MATCH = "ENTITY_BRIDGE_MATCH";
    public static final int DEFAULT_L2_MAX_CARDINALITY = 50;

    private static final Pattern DEPT_SUFFIX_PATTERN = Pattern.compile("(部门|部)$");
    private static final Pattern COMPANY_SUFFIX_PATTERN = Pattern.compile(
            "(股份有限公司|有限责任公司|有限公司|集团公司|集团|\\s+inc\\.?|\\s+corp\\.?|\\s+co\\.,?\\s*ltd\\.?|\\s+ltd\\.?)$",
            Pattern.CASE_INSENSITIVE);

    private static final Cache<String, Map<String, String>> L2_ALIGNMENT_CACHE =
            Caffeine.newBuilder()
                    .expireAfterWrite(30, TimeUnit.MINUTES)
                    .maximumSize(5_000)
                    .build();

    public static void clearCacheForTest() {
        L2_ALIGNMENT_CACHE.invalidateAll();
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TableKeyInput {
        private String tableAlias;
        private Long dataSetId;
        private String joinKeyName;
        private SchemaElement joinDimension;
        @Builder.Default
        private Set<String> distinctValues = new LinkedHashSet<>();
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AlignedPair {
        private String leftTable;
        private String leftValue;
        private String rightTable;
        private String rightValue;
        private String canonicalValue;
        /** EXACT | DIM_VALUE_MAP | SUFFIX_RULE | LLM_CONFIRMED */
        private String source;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AlignmentResult {
        /** Per-table mapping from raw cell string value to normalized canonical _join_key. */
        @Builder.Default
        private Map<String, Map<String, String>> tableValueToCanonical = new LinkedHashMap<>();
        @Builder.Default
        private List<AlignedPair> alignedPairs = new ArrayList<>();
        @Builder.Default
        private Map<String, Set<String>> unmatchedValuesByTable = new LinkedHashMap<>();
        private boolean l2LlmInvoked;
        private boolean l2SkippedHighCardinality;

        public String buildSummaryText() {
            StringBuilder sb = new StringBuilder();
            List<AlignedPair> nonExact = alignedPairs.stream()
                    .filter(p -> !"EXACT".equals(p.getSource()))
                    .collect(Collectors.toList());
            if (!nonExact.isEmpty()) {
                sb.append("自动实体对齐：");
                sb.append(nonExact.stream()
                        .map(p -> p.getLeftValue() + " ↔ " + p.getRightValue()
                                + " (" + p.getSource() + ", 标准键=" + p.getCanonicalValue() + ")")
                        .collect(Collectors.joining("；")));
            } else if (!alignedPairs.isEmpty()) {
                sb.append("实体对齐：全部 ").append(alignedPairs.size()).append(" 个对齐键精确一致。");
            }
            List<String> unmatchedNotes = new ArrayList<>();
            for (Map.Entry<String, Set<String>> entry : unmatchedValuesByTable.entrySet()) {
                if (CollectionUtils.isNotEmpty(entry.getValue())) {
                    unmatchedNotes.add(entry.getKey() + "未对齐值=" + entry.getValue());
                }
            }
            if (!unmatchedNotes.isEmpty()) {
                if (sb.length() > 0) {
                    sb.append(" ");
                }
                sb.append(String.join("；", unmatchedNotes));
            }
            return sb.toString();
        }
    }

    public AlignmentResult align(Integer agentId, String entityCategory,
            List<TableKeyInput> tables, ChatModelConfig chatModelConfig, int l2MaxCardinality) {
        AlignmentResult result = new AlignmentResult();
        if (CollectionUtils.isEmpty(tables)) {
            return result;
        }
        int effectiveMaxCard = l2MaxCardinality > 0 ? l2MaxCardinality : DEFAULT_L2_MAX_CARDINALITY;

        // Anchor table 0: identity mapping initially (canonical = raw trimmed value)
        TableKeyInput anchor = tables.get(0);
        Map<String, String> anchorMap = new LinkedHashMap<>();
        for (String val : safeValues(anchor.getDistinctValues())) {
            anchorMap.put(val, val);
        }
        result.getTableValueToCanonical().put(anchor.getTableAlias(), anchorMap);

        Map<String, String> canonicalByNormalized = new LinkedHashMap<>();
        Map<String, String> canonicalByDimMap = new LinkedHashMap<>();
        Map<String, String> canonicalBySuffix = new LinkedHashMap<>();
        Set<String> activeAnchorValues = new LinkedHashSet<>(anchorMap.values());
        Map<String, Set<String>> anchorAliasIndex = buildDimValueAliasIndex(anchor.getJoinDimension());

        for (String val : activeAnchorValues) {
            String norm = normalizeBasic(val);
            if (StringUtils.isNotBlank(norm)) {
                canonicalByNormalized.putIfAbsent(norm, val);
            }
            String suffixNorm = normalizeBySuffix(val, entityCategory);
            if (StringUtils.isNotBlank(suffixNorm)) {
                canonicalBySuffix.putIfAbsent(suffixNorm, val);
            }
            for (String aliasNorm : anchorAliasIndex.getOrDefault(norm, Collections.emptySet())) {
                canonicalByDimMap.putIfAbsent(aliasNorm, val);
            }
        }

        Set<String> matchedAnchorValues = new HashSet<>();
        for (int i = 1; i < tables.size(); i++) {
            TableKeyInput right = tables.get(i);
            Map<String, String> rightMap = new LinkedHashMap<>();
            Map<String, Set<String>> rightAliasIndex =
                    buildDimValueAliasIndex(right.getJoinDimension());
            Set<String> unmatchedRight = new LinkedHashSet<>();

            for (String rVal : safeValues(right.getDistinctValues())) {
                String rNorm = normalizeBasic(rVal);
                // L1.1: exact / normalized match
                String matchedCanonical = canonicalByNormalized.get(rNorm);
                String source = "EXACT";

                // L1.2: DimValueMaps bidirectional alias lookup
                if (matchedCanonical == null) {
                    matchedCanonical = canonicalByDimMap.get(rNorm);
                    if (matchedCanonical == null) {
                        for (String rAliasNorm : rightAliasIndex.getOrDefault(
                                rNorm, Collections.emptySet())) {
                            matchedCanonical = canonicalByNormalized.get(rAliasNorm);
                            if (matchedCanonical == null) {
                                matchedCanonical = canonicalByDimMap.get(rAliasNorm);
                            }
                            if (matchedCanonical != null) {
                                break;
                            }
                        }
                    }
                    if (matchedCanonical != null) {
                        source = "DIM_VALUE_MAP";
                    }
                }

                // L1.3: safe suffix normalization
                if (matchedCanonical == null) {
                    String rSuffix = normalizeBySuffix(rVal, entityCategory);
                    if (StringUtils.isNotBlank(rSuffix)) {
                        matchedCanonical = canonicalBySuffix.get(rSuffix);
                        if (matchedCanonical != null) {
                            source = "SUFFIX_RULE";
                        }
                    }
                }

                if (matchedCanonical != null) {
                    rightMap.put(rVal, matchedCanonical);
                    matchedAnchorValues.add(matchedCanonical);
                    result.getAlignedPairs().add(AlignedPair.builder()
                            .leftTable(anchor.getTableAlias())
                            .leftValue(matchedCanonical)
                            .rightTable(right.getTableAlias())
                            .rightValue(rVal)
                            .canonicalValue(matchedCanonical)
                            .source(source)
                            .build());
                } else {
                    unmatchedRight.add(rVal);
                }
            }

            Set<String> unmatchedLeft = activeAnchorValues.stream()
                    .filter(v -> !matchedAnchorValues.contains(v))
                    .collect(Collectors.toCollection(LinkedHashSet::new));

            // L2: low-cardinality residual LLM equivalence confirmation
            if (!unmatchedLeft.isEmpty() && !unmatchedRight.isEmpty()) {
                if (unmatchedLeft.size() > effectiveMaxCard
                        || unmatchedRight.size() > effectiveMaxCard) {
                    result.setL2SkippedHighCardinality(true);
                    log.info("EntityBridge L2 skipped due to high cardinality: left={}, right={}, max={}",
                            unmatchedLeft.size(), unmatchedRight.size(), effectiveMaxCard);
                } else {
                    Map<String, String> llmPairs = resolveL2WithCacheAndLlm(
                            agentId, entityCategory, anchor, right,
                            unmatchedLeft, unmatchedRight, chatModelConfig, result);
                    for (Map.Entry<String, String> pair : llmPairs.entrySet()) {
                        String lVal = pair.getKey();
                        String rVal = pair.getValue();
                        if (unmatchedLeft.contains(lVal) && unmatchedRight.contains(rVal)) {
                            rightMap.put(rVal, lVal);
                            matchedAnchorValues.add(lVal);
                            unmatchedRight.remove(rVal);
                            result.getAlignedPairs().add(AlignedPair.builder()
                                    .leftTable(anchor.getTableAlias())
                                    .leftValue(lVal)
                                    .rightTable(right.getTableAlias())
                                    .rightValue(rVal)
                                    .canonicalValue(lVal)
                                    .source("LLM_CONFIRMED")
                                    .build());
                        }
                    }
                }
            }

            // Unmatched right values keep their own value as canonical key (preserved by FULL OUTER JOIN)
            for (String uVal : unmatchedRight) {
                rightMap.put(uVal, uVal);
            }
            result.getTableValueToCanonical().put(right.getTableAlias(), rightMap);
            if (!unmatchedRight.isEmpty()) {
                result.getUnmatchedValuesByTable().put(right.getTableAlias(), unmatchedRight);
            }
        }

        Set<String> remainingAnchorUnmatched = activeAnchorValues.stream()
                .filter(v -> !matchedAnchorValues.contains(v))
                .collect(Collectors.toCollection(LinkedHashSet::new));
        if (!remainingAnchorUnmatched.isEmpty() && tables.size() > 1) {
            result.getUnmatchedValuesByTable().put(anchor.getTableAlias(), remainingAnchorUnmatched);
        }

        if (PipelineTrace.isActive()) {
            PipelineTrace.attr("alignedPairCount", result.getAlignedPairs().size());
            PipelineTrace.attr("l2LlmInvoked", result.isL2LlmInvoked());
            PipelineTrace.attr("l2SkippedHighCardinality", result.isL2SkippedHighCardinality());
            PipelineTrace.artifact("实体对齐映射明细", "json", result.getAlignedPairs());
        }
        return result;
    }

    private Map<String, String> resolveL2WithCacheAndLlm(Integer agentId, String entityCategory,
            TableKeyInput left, TableKeyInput right,
            Set<String> unmatchedLeft, Set<String> unmatchedRight,
            ChatModelConfig chatModelConfig, AlignmentResult result) {
        List<String> sortedLeft = new ArrayList<>(unmatchedLeft);
        List<String> sortedRight = new ArrayList<>(unmatchedRight);
        Collections.sort(sortedLeft);
        Collections.sort(sortedRight);

        String cacheKey = buildCacheKey(agentId, entityCategory, left, right,
                sortedLeft, sortedRight);
        Map<String, String> cached = L2_ALIGNMENT_CACHE.getIfPresent(cacheKey);
        if (cached != null) {
            return cached;
        }

        Map<String, Object> variables = new HashMap<>();
        variables.put("entityCategory", StringUtils.defaultIfBlank(entityCategory, "GENERIC"));
        variables.put("leftValues", JSON.toJSONString(sortedLeft));
        variables.put("rightValues", JSON.toJSONString(sortedRight));
        RenderedPrompt rendered = PromptRegistry.getInstance()
                .render(PROMPT_ENTITY_BRIDGE_MATCH, variables);

        result.setL2LlmInvoked(true);
        try {
            ChatLanguageModel model = ModelProvider.getChatModel(chatModelConfig);
            String rawResp = KeyPipelineLogUtils.timedCall(log, "EntityBridgeMatch",
                    StringUtils.defaultIfBlank(entityCategory, "GENERIC"),
                    rendered.getText(),
                    () -> model.generate(rendered.toLangChainPrompt().toUserMessage().singleText()));
            Map<String, String> parsed = parseStrictOneToOneMapping(
                    rawResp, unmatchedLeft, unmatchedRight);
            L2_ALIGNMENT_CACHE.put(cacheKey, parsed);
            return parsed;
        } catch (Exception e) {
            log.warn("EntityBridge L2 LLM confirmation failed; keeping L1 results only", e);
            return Collections.emptyMap();
        }
    }

    static Map<String, String> parseStrictOneToOneMapping(String rawResp,
            Set<String> allowedLeft, Set<String> allowedRight) {
        if (StringUtils.isBlank(rawResp)) {
            return Collections.emptyMap();
        }
        String trimmed = rawResp.trim();
        int start = trimmed.indexOf('{');
        int end = trimmed.lastIndexOf('}');
        if (start < 0 || end <= start) {
            return Collections.emptyMap();
        }
        String jsonStr = trimmed.substring(start, end + 1);
        try {
            JSONObject obj = JSON.parseObject(jsonStr);
            if (obj == null || obj.isEmpty()) {
                return Collections.emptyMap();
            }
            Map<String, String> out = new LinkedHashMap<>();
            Set<String> usedRight = new HashSet<>();
            for (Map.Entry<String, Object> entry : obj.entrySet()) {
                String l = entry.getKey();
                String r = entry.getValue() == null ? null : String.valueOf(entry.getValue());
                if (l != null && r != null && allowedLeft.contains(l)
                        && allowedRight.contains(r) && usedRight.add(r)) {
                    out.put(l, r);
                }
            }
            return out;
        } catch (Exception e) {
            log.warn("Failed to parse EntityBridge LLM JSON: {}", rawResp, e);
            return Collections.emptyMap();
        }
    }

    private static String buildCacheKey(Integer agentId, String entityCategory,
            TableKeyInput left, TableKeyInput right,
            List<String> sortedLeft, List<String> sortedRight) {
        return String.valueOf(agentId) + "|" + StringUtils.defaultString(entityCategory)
                + "|" + left.getDataSetId() + ":" + StringUtils.defaultString(left.getJoinKeyName())
                + "|" + right.getDataSetId() + ":" + StringUtils.defaultString(right.getJoinKeyName())
                + "|" + String.join(",", sortedLeft)
                + "=>" + String.join(",", sortedRight);
    }

    private static Set<String> safeValues(Set<String> values) {
        if (CollectionUtils.isEmpty(values)) {
            return Collections.emptySet();
        }
        Set<String> out = new LinkedHashSet<>();
        for (String v : values) {
            if (v != null && StringUtils.isNotBlank(v)) {
                out.add(v.trim());
            }
        }
        return out;
    }

    static String normalizeBasic(String raw) {
        if (StringUtils.isBlank(raw)) {
            return "";
        }
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (c == '\u3000') {
                sb.append(' ');
            } else if (c >= '\uFF01' && c <= '\uFF5E') {
                sb.append((char) (c - 0xFEE0));
            } else {
                sb.append(c);
            }
        }
        return sb.toString().replaceAll("\\s+", " ").trim().toLowerCase(Locale.ROOT);
    }

    static String normalizeBySuffix(String raw, String entityCategory) {
        String norm = normalizeBasic(raw);
        if (StringUtils.isBlank(norm) || StringUtils.isBlank(entityCategory)) {
            return "";
        }
        String stripped = null;
        if ("DEPARTMENT".equalsIgnoreCase(entityCategory)) {
            stripped = DEPT_SUFFIX_PATTERN.matcher(norm).replaceFirst("").trim();
        } else if ("COMPANY".equalsIgnoreCase(entityCategory)) {
            stripped = COMPANY_SUFFIX_PATTERN.matcher(norm).replaceFirst("").trim();
        }
        if (StringUtils.isBlank(stripped) || stripped.length() < 2 || stripped.equals(norm)) {
            return "";
        }
        return stripped;
    }

    private static Map<String, Set<String>> buildDimValueAliasIndex(SchemaElement dimension) {
        if (dimension == null || CollectionUtils.isEmpty(dimension.getSchemaValueMaps())) {
            return Collections.emptyMap();
        }
        Map<String, Set<String>> index = new HashMap<>();
        for (SchemaValueMap vm : dimension.getSchemaValueMaps()) {
            if (vm == null) {
                continue;
            }
            Set<String> group = new LinkedHashSet<>();
            addNorm(group, vm.getTechName());
            addNorm(group, vm.getBizName());
            if (CollectionUtils.isNotEmpty(vm.getAlias())) {
                for (String a : vm.getAlias()) {
                    addNorm(group, a);
                }
            }
            for (String term : group) {
                index.computeIfAbsent(term, k -> new LinkedHashSet<>()).addAll(group);
            }
        }
        return index;
    }

    private static void addNorm(Set<String> group, String raw) {
        String norm = normalizeBasic(raw);
        if (StringUtils.isNotBlank(norm)) {
            group.add(norm);
        }
    }
}
