package com.tencent.supersonic.headless.chat.mapper;

import com.alibaba.fastjson.JSONObject;
import com.google.common.collect.Lists;
import com.hankcs.hanlp.seg.common.Term;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.prompt.PromptRegistry;
import com.tencent.supersonic.common.trace.PipelineTrace;
import com.tencent.supersonic.common.util.KeyPipelineLogUtils;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SemanticSchema;
import com.tencent.supersonic.headless.api.pojo.response.S2Term;
import com.tencent.supersonic.headless.chat.ChatQueryContext;
import com.tencent.supersonic.headless.chat.knowledge.EmbeddingResult;
import com.tencent.supersonic.headless.chat.knowledge.MetaEmbeddingService;
import com.tencent.supersonic.headless.chat.knowledge.helper.HanlpHelper;
import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.input.Prompt;
import dev.langchain4j.model.input.PromptTemplate;
import com.tencent.supersonic.common.langchain4j.provider.ModelProvider;
import com.tencent.supersonic.common.langchain4j.store.embedding.Retrieval;
import com.tencent.supersonic.common.langchain4j.store.embedding.RetrieveQuery;
import com.tencent.supersonic.common.langchain4j.store.embedding.RetrieveQueryResult;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.collections.CollectionUtils;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import static com.tencent.supersonic.headless.chat.mapper.MapperConfig.*;

/**
 * EmbeddingMatchStrategy uses vector database to perform similarity search against the embeddings
 * of schema elements.
 */
@Service
@Slf4j
public class EmbeddingMatchStrategy extends BatchMatchStrategy<EmbeddingResult> {

    @Autowired
    protected MapperConfig mapperConfig;

    @Autowired
    private MetaEmbeddingService metaEmbeddingService;

    public static final String PROMPT_EMBEDDING_LLM_FILTER = "EMBEDDING_LLM_FILTER";
    private static final int MAX_AGENT_VALUES_PER_DIMENSION = 3;

    boolean shouldSkipLlmFilter(ChatQueryContext chatQueryContext) {
        if (chatQueryContext == null || !chatQueryContext.isAgentEnabled()) {
            return false;
        }
        String value = mapperConfig.getParameterValue(EMBEDDING_MAPPER_AGENT_SKIP_LLM_FILTER);
        if (StringUtils.isBlank(value)) {
            return true;
        }
        return Boolean.parseBoolean(value.trim());
    }

    @Override
    public List<EmbeddingResult> detect(ChatQueryContext chatQueryContext, List<S2Term> terms,
            Set<Long> detectDataSetIds) {
        if (chatQueryContext == null || CollectionUtils.isEmpty(detectDataSetIds)) {
            log.warn("Invalid input parameters: context={}, dataSetIds={}", chatQueryContext,
                    detectDataSetIds);
            return Collections.emptyList();
        }

        String queryText = chatQueryContext.getRequest().getQueryText();
        if (StringUtils.isBlank(queryText)) {
            return Collections.emptyList();
        }

        boolean useLLMConfig =
                Boolean.parseBoolean(mapperConfig.getParameterValue(EMBEDDING_MAPPER_USE_LLM));
        boolean skipLlmFilter = shouldSkipLlmFilter(chatQueryContext);
        boolean effectiveUseLlm = useLLMConfig && !skipLlmFilter;

        // 1. 收集滑窗切片与（启用 LLM 或 Agent 模式时）HanLP 分词片段，先合并去重再统一向量召回；
        // Agent 模式跳过全量 LLM Filter 时仍须保留 HanLP 完整词段，避免滑窗切碎“人力资源部”等维度值语义。
        Set<String> mergedSegments = extractSlidingWindowSegments(queryText);
        if (useLLMConfig || chatQueryContext.isAgentEnabled()) {
            try {
                Set<String> hanlpSegments = extractValidSegments(queryText);
                if (!CollectionUtils.isEmpty(hanlpSegments)) {
                    mergedSegments.addAll(hanlpSegments);
                }
            } catch (Exception e) {
                log.error("Error extracting HanLP segments for context: {}", chatQueryContext, e);
            }
        }
        if (CollectionUtils.isEmpty(mergedSegments)) {
            return Collections.emptyList();
        }

        List<EmbeddingResult> baseResults =
                detectByBatch(chatQueryContext, detectDataSetIds, mergedSegments, effectiveUseLlm);

        // 2. 去重并择优：同 id 优先保留 LLM 匹配的，否则保留 similarity 更高的
        List<EmbeddingResult> dedupedResults = new ArrayList<>(
                baseResults.stream()
                        .collect(Collectors.toMap(
                                EmbeddingResult::getId,
                                Function.identity(),
                                (existing, replacement) ->
                                        existing.isLlmMatched() != replacement.isLlmMatched()
                                                ? (existing.isLlmMatched() ? existing : replacement)
                                                : (existing.getSimilarity() >= replacement.getSimilarity() ? existing : replacement)
                        ))
                        .values()
        );
        if (skipLlmFilter) {
            return filterAgentResultsWithValueOnlyLlm(
                    chatQueryContext, queryText, dedupedResults, useLLMConfig);
        }
        return dedupedResults;
    }

    private List<EmbeddingResult> filterAgentResultsWithValueOnlyLlm(
            ChatQueryContext chatQueryContext, String queryText,
            List<EmbeddingResult> dedupedResults, boolean useLLMConfig) {
        List<EmbeddingResult> nonValueResults = new ArrayList<>();
        List<EmbeddingResult> rawValueResults = new ArrayList<>();
        for (EmbeddingResult result : dedupedResults) {
            Map<String, String> meta = result.getMetadata();
            String type = meta == null ? null : meta.get("type");
            if ("VALUE".equalsIgnoreCase(type)) {
                rawValueResults.add(result);
            } else {
                nonValueResults.add(result);
            }
        }
        if (CollectionUtils.isEmpty(rawValueResults)) {
            if (useLLMConfig) {
                PipelineTrace.attr("embeddingLlmFilterSkipped", true);
            }
            return nonValueResults;
        }

        Map<String, Set<String>> schemaTermsByDataSet =
                buildSchemaTermsByDataSet(chatQueryContext.getSemanticSchema());

        // Pass 1: 过滤纯数字/标点噪声和 Schema 同名遮蔽项，并识别原文精确字面值直通
        List<EmbeddingResult> exactValueResults = new ArrayList<>();
        Set<String> exactCoveredDetectKeys = new HashSet<>();
        List<EmbeddingResult> remainingValues = new ArrayList<>();
        for (EmbeddingResult result : rawValueResults) {
            String detectWord = StringUtils.trimToEmpty(result.getDetectWord());
            String detectLower = detectWord.toLowerCase(Locale.ROOT);
            String valueWord = extractValueWord(result);
            String valueLower = valueWord.toLowerCase(Locale.ROOT);
            String dsKey = extractDataSetIdKey(
                    result.getMetadata() == null ? null : result.getMetadata().get("dataSetId"));

            // 规则 1: 单字或纯数字/标点噪声 detectWord 丢弃（除非与维度值本身完全一致）
            boolean isSingleCharNoise =
                    detectWord.length() <= 1 && !valueLower.equals(detectLower);
            boolean isNonLetterNoise =
                    !containsLetterOrCjk(detectWord) && !valueLower.contains(detectLower);
            if (isSingleCharNoise || isNonLetterNoise) {
                continue;
            }
            // 规则 2: Schema 维度/指标/数据集同名遮蔽丢弃
            if (result.getSimilarity() < 1.0
                    && schemaTermsByDataSet.getOrDefault(dsKey, Collections.emptySet())
                            .contains(detectLower)) {
                continue;
            }
            // 规则 3: 原文精确字面值直通（提升 similarity=1.0，避免 2 字符值如 HR/IT/北京 被 MapFilter 误杀）
            if (isLiteralValueMentionedInQuery(queryText, valueWord)) {
                EmbeddingResult exactMatch = new EmbeddingResult();
                BeanUtils.copyProperties(result, exactMatch);
                exactMatch.setSimilarity(1.0);
                exactValueResults.add(exactMatch);
                if (StringUtils.isNotBlank(detectLower)) {
                    exactCoveredDetectKeys.add(dsKey + "|" + detectLower);
                }
                continue;
            }
            remainingValues.add(result);
        }

        // Pass 2: 规则 4 - 同 detectWord 已被精确字面值覆盖的非精确候选丢弃
        List<EmbeddingResult> unverifiedValueResults = new ArrayList<>();
        for (EmbeddingResult result : remainingValues) {
            String detectLower =
                    StringUtils.trimToEmpty(result.getDetectWord()).toLowerCase(Locale.ROOT);
            String dsKey = extractDataSetIdKey(
                    result.getMetadata() == null ? null : result.getMetadata().get("dataSetId"));
            if (StringUtils.isNotBlank(detectLower)
                    && exactCoveredDetectKeys.contains(dsKey + "|" + detectLower)) {
                continue;
            }
            unverifiedValueResults.add(result);
        }

        unverifiedValueResults =
                pruneValueNoisePerDimension(unverifiedValueResults, MAX_AGENT_VALUES_PER_DIMENSION);

        List<EmbeddingResult> finalResults = new ArrayList<>(nonValueResults);
        finalResults.addAll(exactValueResults);

        if (CollectionUtils.isEmpty(unverifiedValueResults)) {
            if (useLLMConfig) {
                PipelineTrace.attr("embeddingLlmFilterSkipped", true);
            }
            return finalResults;
        }

        if (!useLLMConfig) {
            finalResults.addAll(unverifiedValueResults);
            return finalResults;
        }

        PipelineTrace.attr("embeddingLlmFilterSkipped", false);
        PipelineTrace.attr("embeddingLlmFilterValueOnly", true);
        PipelineTrace.attr("embeddingLlmFilterCandidateCount", unverifiedValueResults.size());
        Set<EmbeddingResult> verifiedValues =
                filterCandidatesWithLlm(chatQueryContext, unverifiedValueResults, true);
        finalResults.addAll(verifiedValues);
        return finalResults;
    }

    private Map<String, Set<String>> buildSchemaTermsByDataSet(SemanticSchema semanticSchema) {
        if (semanticSchema == null || semanticSchema.getDataSetSchemaMap() == null
                || semanticSchema.getDataSetSchemaMap().isEmpty()) {
            return Collections.emptyMap();
        }
        Map<String, Set<String>> termsByDataSet = new HashMap<>();
        for (Map.Entry<Long, DataSetSchema> entry : semanticSchema.getDataSetSchemaMap().entrySet()) {
            DataSetSchema dataSetSchema = entry.getValue();
            if (dataSetSchema == null) {
                continue;
            }
            Long dataSetId = entry.getKey();
            if (dataSetId == null) {
                dataSetId = dataSetSchema.getDataSetId();
            }
            if (dataSetId == null && dataSetSchema.getDataSet() != null) {
                dataSetId = dataSetSchema.getDataSet().getDataSetId();
            }
            if (dataSetId == null) {
                continue;
            }
            Set<String> terms =
                    termsByDataSet.computeIfAbsent(String.valueOf(dataSetId), k -> new HashSet<>());
            addElementTerms(terms, dataSetSchema.getDataSet());
            if (CollectionUtils.isNotEmpty(dataSetSchema.getMetrics())) {
                for (SchemaElement metric : dataSetSchema.getMetrics()) {
                    addElementTerms(terms, metric);
                }
            }
            if (CollectionUtils.isNotEmpty(dataSetSchema.getDimensions())) {
                for (SchemaElement dim : dataSetSchema.getDimensions()) {
                    addElementTerms(terms, dim);
                }
            }
        }
        return termsByDataSet;
    }

    private void addElementTerms(Set<String> terms, SchemaElement element) {
        if (element == null) {
            return;
        }
        if (StringUtils.isNotBlank(element.getName())) {
            terms.add(element.getName().trim().toLowerCase(Locale.ROOT));
        }
        if (CollectionUtils.isNotEmpty(element.getAlias())) {
            for (String alias : element.getAlias()) {
                if (StringUtils.isNotBlank(alias)) {
                    terms.add(alias.trim().toLowerCase(Locale.ROOT));
                }
            }
        }
    }

    private String extractDataSetIdKey(String rawDataSetId) {
        if (StringUtils.isBlank(rawDataSetId)) {
            return "";
        }
        String trimmed = rawDataSetId.trim();
        Long longId = Retrieval.getLongId(trimmed);
        if (longId != null) {
            return String.valueOf(longId);
        }
        while (trimmed.endsWith("_")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed;
    }

    private String extractValueWord(EmbeddingResult result) {
        Map<String, String> meta = result.getMetadata();
        if (meta != null) {
            String bizName = meta.get("bizName");
            if (StringUtils.isNotBlank(bizName)) {
                return bizName.trim();
            }
            String metaName = meta.get("name");
            if (StringUtils.isNotBlank(metaName)) {
                int colonIdx = metaName.indexOf(':');
                String rawVal = (colonIdx >= 0 && colonIdx + 1 < metaName.length())
                        ? metaName.substring(colonIdx + 1)
                        : metaName;
                return deduplicateRepeatedValueText(rawVal);
            }
        }
        String name = StringUtils.defaultString(result.getName());
        int colonIdx = name.indexOf(':');
        String rawVal = (colonIdx >= 0 && colonIdx + 1 < name.length())
                ? name.substring(colonIdx + 1)
                : name;
        return deduplicateRepeatedValueText(rawVal);
    }

    private String deduplicateRepeatedValueText(String raw) {
        String trimmed = StringUtils.trimToEmpty(raw);
        int len = trimmed.length();
        if (len >= 3 && (len % 2 == 1) && Character.isWhitespace(trimmed.charAt(len / 2))) {
            String firstHalf = trimmed.substring(0, len / 2);
            String secondHalf = trimmed.substring(len / 2 + 1);
            if (firstHalf.equalsIgnoreCase(secondHalf)) {
                return firstHalf;
            }
        }
        return trimmed;
    }

    private boolean containsLetterOrCjk(String text) {
        if (StringUtils.isBlank(text)) {
            return false;
        }
        return text.codePoints().anyMatch(Character::isLetter);
    }

    private boolean isLiteralValueMentionedInQuery(String queryText, String valueWord) {
        if (StringUtils.isBlank(queryText) || StringUtils.isBlank(valueWord)) {
            return false;
        }
        boolean isAscii = valueWord.codePoints().allMatch(cp -> cp < 128);
        if (isAscii) {
            int valLen = valueWord.length();
            int queryLen = queryText.length();
            int fromIndex = 0;
            while (fromIndex <= queryLen - valLen) {
                int idx = StringUtils.indexOfIgnoreCase(queryText, valueWord, fromIndex);
                if (idx < 0) {
                    return false;
                }
                int end = idx + valLen;
                boolean leftOk = idx == 0 || !isAsciiWordChar(queryText.charAt(idx - 1));
                boolean rightOk = end >= queryLen || !isAsciiWordChar(queryText.charAt(end));
                if (leftOk && rightOk) {
                    return true;
                }
                fromIndex = idx + 1;
            }
            return false;
        }
        return StringUtils.containsIgnoreCase(queryText, valueWord);
    }

    private boolean isAsciiWordChar(char c) {
        return (c >= 'a' && c <= 'z')
                || (c >= 'A' && c <= 'Z')
                || (c >= '0' && c <= '9')
                || c == '_';
    }

    private List<EmbeddingResult> pruneValueNoisePerDimension(
            List<EmbeddingResult> results, int maxPerDimension) {
        if (CollectionUtils.isEmpty(results) || maxPerDimension <= 0) {
            return results;
        }
        List<EmbeddingResult> nonValues = new ArrayList<>();
        Map<String, List<EmbeddingResult>> valuesByDimension = new LinkedHashMap<>();
        for (EmbeddingResult result : results) {
            Map<String, String> meta = result.getMetadata();
            String type = meta == null ? null : meta.get("type");
            if (!"VALUE".equalsIgnoreCase(type)) {
                nonValues.add(result);
                continue;
            }
            String dataSetId = extractDataSetIdKey(meta.get("dataSetId"));
            String dimKey = extractValueDimensionKey(result);
            valuesByDimension.computeIfAbsent(dataSetId + "|" + dimKey, k -> new ArrayList<>())
                    .add(result);
        }
        for (List<EmbeddingResult> group : valuesByDimension.values()) {
            group.sort(Comparator.comparingDouble(EmbeddingResult::getSimilarity).reversed()
                    .thenComparing(r -> StringUtils.defaultString(r.getId())));
            int keep = Math.min(maxPerDimension, group.size());
            nonValues.addAll(group.subList(0, keep));
        }
        return nonValues;
    }

    private String extractValueDimensionKey(EmbeddingResult result) {
        Map<String, String> meta = result.getMetadata();
        if (meta != null) {
            String metaName = meta.get("name");
            if (StringUtils.isNotBlank(metaName)) {
                int colonIdx = metaName.indexOf(':');
                if (colonIdx > 0) {
                    return metaName.substring(0, colonIdx).trim();
                }
            }
        }
        String id = result.getId();
        if (StringUtils.isNotBlank(id)) {
            int underscoreIdx = id.indexOf('_');
            if (underscoreIdx > 0) {
                return id.substring(0, underscoreIdx);
            }
        }
        return StringUtils.defaultString(result.getName());
    }

    Set<String> extractSlidingWindowSegments(String text) {
        Set<String> detectSegments = new LinkedHashSet<>();
        if (StringUtils.isBlank(text)) {
            return detectSegments;
        }
        int embeddingTextSize =
                Math.max(1, parseIntConfig(MapperConfig.EMBEDDING_MAPPER_TEXT_SIZE, 3));
        int embeddingTextStep =
                Math.max(1, parseIntConfig(MapperConfig.EMBEDDING_MAPPER_TEXT_STEP, 2));

        int len = text.length();
        int i = 0;
        while (i < len) {
            char ch = text.charAt(i);
            if (isSegmentDelimiter(ch)) {
                i++;
                continue;
            }
            if (isAsciiWordChar(ch)) {
                int start = i;
                while (i < len && isAsciiWordChar(text.charAt(i))) {
                    i++;
                }
                String asciiToken = text.substring(start, i);
                if (asciiToken.length() >= 2) {
                    detectSegments.add(asciiToken);
                }
                continue;
            }
            int start = i;
            while (i < len && !isSegmentDelimiter(text.charAt(i))
                    && !isAsciiWordChar(text.charAt(i))) {
                i++;
            }
            String nonAsciiChunk = text.substring(start, i).trim();
            if (StringUtils.isBlank(nonAsciiChunk)) {
                continue;
            }
            if (nonAsciiChunk.length() <= embeddingTextSize) {
                detectSegments.add(nonAsciiChunk);
            } else {
                for (int startIndex = 0; startIndex < nonAsciiChunk.length();
                        startIndex += embeddingTextStep) {
                    int endIndex = Math.min(startIndex + embeddingTextSize, nonAsciiChunk.length());
                    String detectSegment = nonAsciiChunk.substring(startIndex, endIndex).trim();
                    if (StringUtils.isNotBlank(detectSegment)) {
                        detectSegments.add(detectSegment);
                    }
                    if (endIndex == nonAsciiChunk.length()) {
                        break;
                    }
                }
            }
        }
        return detectSegments;
    }

    private int parseIntConfig(com.tencent.supersonic.common.pojo.Parameter parameter,
            int defaultValue) {
        if (mapperConfig == null) {
            return defaultValue;
        }
        try {
            String value = mapperConfig.getParameterValue(parameter);
            if (StringUtils.isBlank(value)) {
                return defaultValue;
            }
            return Integer.parseInt(value.trim());
        } catch (Exception e) {
            return defaultValue;
        }
    }

    private boolean isSegmentDelimiter(char c) {
        if (Character.isWhitespace(c)) {
            return true;
        }
        if (c < 128) {
            return !isAsciiWordChar(c);
        }
        if ("，。？！、；：（）【】《》“”‘’·—…～｜「」『』".indexOf(c) >= 0) {
            return true;
        }
        int type = Character.getType(c);
        return type == Character.DASH_PUNCTUATION
                || type == Character.START_PUNCTUATION
                || type == Character.END_PUNCTUATION
                || type == Character.OTHER_PUNCTUATION
                || type == Character.INITIAL_QUOTE_PUNCTUATION
                || type == Character.FINAL_QUOTE_PUNCTUATION;
    }

    /**
     * Extract valid word segments by filtering out unwanted word natures
     */
    private Set<String> extractValidSegments(String text) {
        List<String> natureList = Arrays.asList(StringUtils.split(
                mapperConfig.getParameterValue(EMBEDDING_MAPPER_ALLOWED_SEGMENT_NATURE), ","));
        return HanlpHelper.getSegment().seg(text).stream()
                .filter(t -> natureList.stream().noneMatch(nature -> t.nature.startsWith(nature)))
                .map(Term::getWord).collect(Collectors.toSet());
    }

    @Override
    public List<EmbeddingResult> detectByBatch(ChatQueryContext chatQueryContext,
            Set<Long> detectDataSetIds, Set<String> detectSegments) {
        boolean useLLM =
                Boolean.parseBoolean(mapperConfig.getParameterValue(EMBEDDING_MAPPER_USE_LLM));
        return detectByBatch(chatQueryContext, detectDataSetIds, detectSegments, useLLM);
    }

    /**
     * Process detection in batches with LLM option
     *
     * @param chatQueryContext The context of the chat query
     * @param detectDataSetIds Target dataset IDs for detection
     * @param detectSegments Segments to be detected
     * @param useLlm Whether to use LLM for filtering results
     * @return List of embedding results
     */
    public List<EmbeddingResult> detectByBatch(ChatQueryContext chatQueryContext,
            Set<Long> detectDataSetIds, Set<String> detectSegments, boolean useLlm) {
        int embeddingMapperBatch = Integer
                .valueOf(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_BATCH));

        // Process and filter query texts
        List<String> queryTextsList = detectSegments.stream().map(String::trim)
                .filter(StringUtils::isNotBlank).collect(Collectors.toList());

        // Partition queries into sub-lists for batch processing
        List<List<String>> queryTextsSubList =
                Lists.partition(queryTextsList, embeddingMapperBatch);

        // Create and execute tasks for each batch
        List<Supplier<List<EmbeddingResult>>> tasks = new ArrayList<>();
        for (List<String> queryTextsSub : queryTextsSubList) {
            tasks.add(createTask(chatQueryContext, detectDataSetIds, queryTextsSub, useLlm));
        }
        Set<EmbeddingResult> results = executeTasks(tasks);
        log.info("dataset:{},results: {}", detectDataSetIds, results.size());

        //不进行向量匹配，把当前数据集的所有结果都放进去
       /* Set<EmbeddingResult> results = new HashSet<>();
        SemanticSchema semanticSchema = chatQueryContext.getSemanticSchema();
        if (semanticSchema != null) {
            for (Long dataSetId : detectDataSetIds) {
                DataSetSchema dataSetSchema = semanticSchema.getDataSetSchema(dataSetId);
                if (dataSetSchema == null) continue;
                for (SchemaElement metric : dataSetSchema.getMetrics())      results.add(buildEmbeddingResult(metric, "METRIC"));
                for (SchemaElement dimension : dataSetSchema.getDimensions()) results.add(buildEmbeddingResult(dimension, "DIMENSION"));
                for (SchemaElement value : dataSetSchema.getDimensionValues()) results.add(buildEmbeddingResult(value, "DIMENSION_VALUE"));
            }
        }*/
      //  log.info("dataset:{},results: {}", detectDataSetIds, results);


        // Apply LLM filtering if enabled and candidates are non-empty
        if (useLlm && CollectionUtils.isNotEmpty(results)) {
            results = filterCandidatesWithLlm(chatQueryContext, results);
        }

        return new ArrayList<>(results);
    }

    private Set<EmbeddingResult> filterCandidatesWithLlm(
            ChatQueryContext chatQueryContext, Collection<EmbeddingResult> candidates) {
        return filterCandidatesWithLlm(chatQueryContext, candidates, false);
    }

    private Set<EmbeddingResult> filterCandidatesWithLlm(
            ChatQueryContext chatQueryContext, Collection<EmbeddingResult> candidates,
            boolean valueOnly) {
        if (CollectionUtils.isEmpty(candidates)) {
            return Collections.emptySet();
        }
        String retrievedInfo = valueOnly
                ? JSONObject.toJSONString(toCompactValueCandidates(candidates))
                : JSONObject.toJSONString(candidates);
        Map<String, Object> variable = new HashMap<>();
        variable.put("userText", chatQueryContext.getRequest().getQueryText());
        variable.put("retrievedInfo", retrievedInfo);
        log.info("LLM filter input: {}", variable);
        Prompt prompt = PromptRegistry.getInstance()
                .render(PROMPT_EMBEDDING_LLM_FILTER, variable)
                .toLangChainPrompt();
        ChatModelConfig chatModelConfig = null;
        if (chatQueryContext.getRequest().getChatAppConfig() != null && chatQueryContext
                .getRequest().getChatAppConfig().containsKey("REWRITE_MULTI_TURN")) {
            chatModelConfig = chatQueryContext.getRequest().getChatAppConfig()
                    .get("REWRITE_MULTI_TURN").getChatModelConfig();
        }
        ChatLanguageModel chatLanguageModel = ModelProvider.getChatModel(chatModelConfig);
        String response = KeyPipelineLogUtils.timedCall(log, "EmbeddingLlmFilter",
                chatQueryContext.getRequest().getQueryText(), prompt.text(),
                () -> chatLanguageModel.generate(prompt.toUserMessage().singleText()));
        log.info("LLM filter response: {}", response);

        List<String> retrievedIds = parseLlmFilterIds(response);
        if (CollectionUtils.isEmpty(retrievedIds)) {
            return Collections.emptySet();
        }
        Set<String> idSet = new HashSet<>(retrievedIds);
        Set<EmbeddingResult> filtered = candidates.stream()
                .filter(t -> idSet.contains(t.getId()))
                .collect(Collectors.toSet());
        filtered.forEach(r -> r.setLlmMatched(true));
        return filtered;
    }

    private List<Map<String, Object>> toCompactValueCandidates(
            Collection<EmbeddingResult> candidates) {
        List<Map<String, Object>> compactList = new ArrayList<>(candidates.size());
        for (EmbeddingResult candidate : candidates) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", candidate.getId());
            item.put("type", "VALUE");
            item.put("dimension", extractValueDimensionKey(candidate));
            item.put("value", extractValueWord(candidate));
            item.put("detectWord", candidate.getDetectWord());
            item.put("similarity", candidate.getSimilarity());
            compactList.add(item);
        }
        return compactList;
    }

    private List<String> parseLlmFilterIds(String response) {
        if (StringUtils.isBlank(response)) {
            return Collections.emptyList();
        }
        String candidate = response.trim();
        int start = candidate.indexOf('[');
        int end = candidate.lastIndexOf(']');
        if (start < 0 || end < start) {
            log.warn("EmbeddingLlmFilter response is not a JSON array: {}", response);
            return Collections.emptyList();
        }
        String arrayJson = candidate.substring(start, end + 1);
        try {
            List<String> parsed = JSONObject.parseArray(arrayJson, String.class);
            return parsed == null ? Collections.emptyList() : parsed;
        } catch (Exception e) {
            log.warn("Failed to parse EmbeddingLlmFilter JSON array: {}", response, e);
            return Collections.emptyList();
        }
    }

    /**
     * Create a task for batch processing
     *
     * @param chatQueryContext The context of the chat query
     * @param detectDataSetIds Target dataset IDs
     * @param queryTextsSub Sub-list of query texts to process
     * @param useLlm Whether to use LLM
     * @return Supplier task
     */
    private Supplier<List<EmbeddingResult>> createTask(ChatQueryContext chatQueryContext,
            Set<Long> detectDataSetIds, List<String> queryTextsSub, boolean useLlm) {
        return () -> detectByQueryTextsSub(detectDataSetIds, queryTextsSub, chatQueryContext,
                useLlm);
    }

    /**
     * Process a sub-list of query texts
     *
     * @param detectDataSetIds Target dataset IDs
     * @param queryTextsSub Sub-list of query texts
     * @param chatQueryContext Chat query context
     * @param useLlm Whether to use LLM
     * @return List of embedding results for this batch
     */
    private List<EmbeddingResult> detectByQueryTextsSub(Set<Long> detectDataSetIds,
            List<String> queryTextsSub, ChatQueryContext chatQueryContext, boolean useLlm) {
        Map<Long, List<Long>> modelIdToDataSetIds = chatQueryContext.getModelIdToDataSetIds();

        // Get configuration parameters
        double threshold =
                Double.parseDouble(mapperConfig.getParameterValue(EMBEDDING_MAPPER_THRESHOLD));
        int embeddingNumber =
                Integer.parseInt(mapperConfig.getParameterValue(EMBEDDING_MAPPER_NUMBER));
        int embeddingRoundNumber =
                Integer.parseInt(mapperConfig.getParameterValue(EMBEDDING_MAPPER_ROUND_NUMBER));

        // Build and execute query
        RetrieveQuery retrieveQuery = RetrieveQuery.builder().queryTextsList(queryTextsSub).build();
        List<RetrieveQueryResult> retrieveQueryResults = metaEmbeddingService.retrieveQuery(
                retrieveQuery, embeddingNumber, modelIdToDataSetIds, detectDataSetIds);

        if (CollectionUtils.isEmpty(retrieveQueryResults)) {
            return Collections.emptyList();
        }

        // Process results
        List<EmbeddingResult> collect = retrieveQueryResults.stream().peek(result -> {
            if (!useLlm && CollectionUtils.isNotEmpty(result.getRetrieval())) {
                result.getRetrieval()
                        .removeIf(retrieval -> !result.getQuery().contains(retrieval.getQuery())
                                && retrieval.getSimilarity() < threshold);
            }
        }).filter(result -> CollectionUtils.isNotEmpty(result.getRetrieval()))
                .flatMap(result -> result.getRetrieval().stream()
                        .map(retrieval -> convertToEmbeddingResult(result, retrieval)))
                .collect(Collectors.toList());

        // Sort and limit results
        return collect.stream()
                .sorted(Comparator.comparingDouble(EmbeddingResult::getSimilarity).reversed())
                .limit(embeddingRoundNumber * queryTextsSub.size()).collect(Collectors.toList());
    }

    /**
     * Convert RetrieveQueryResult and Retrieval to EmbeddingResult
     *
     * @param queryResult The query result containing retrieval information
     * @param retrieval The retrieval data to be converted
     * @return Converted EmbeddingResult
     */
    private EmbeddingResult convertToEmbeddingResult(RetrieveQueryResult queryResult,
            Retrieval retrieval) {
        EmbeddingResult embeddingResult = new EmbeddingResult();
        BeanUtils.copyProperties(retrieval, embeddingResult);
        embeddingResult.setDetectWord(queryResult.getQuery());
        embeddingResult.setName(retrieval.getQuery());

        // Convert metadata to string values
        Map<String, String> metadata = retrieval.getMetadata().entrySet().stream().collect(
                Collectors.toMap(Map.Entry::getKey, entry -> String.valueOf(entry.getValue())));
        embeddingResult.setMetadata(metadata);

        return embeddingResult;
    }

    private EmbeddingResult buildEmbeddingResult(SchemaElement element, String type) {
        EmbeddingResult result = new EmbeddingResult();
        result.setId(element.getId().toString());
        result.setName(element.getName());
        result.setDetectWord(element.getBizName());
        result.setSimilarity(1.0);
        Map<String, String> metadata = new HashMap<>();
        metadata.put("type", type);
        metadata.put("dataSetId", String.valueOf(element.getDataSetId()));
        result.setMetadata(metadata);
        return result;
    }
}
