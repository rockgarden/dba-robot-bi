package com.tencent.supersonic.chat.server.parser;

import com.tencent.supersonic.common.pojo.enums.FilterOperatorEnum;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.request.QueryFilter;
import com.tencent.supersonic.headless.api.pojo.request.QueryFilters;
import java.util.HashSet;
import java.util.Objects;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONException;
import com.alibaba.fastjson.JSONObject;
import com.tencent.supersonic.chat.api.pojo.IntentDecision;
import com.tencent.supersonic.chat.api.pojo.QueryPlan;
import com.tencent.supersonic.chat.api.pojo.response.QueryResp;
import com.tencent.supersonic.chat.api.pojo.response.QueryResult;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.executor.PlainTextExecutor;
import com.tencent.supersonic.headless.api.pojo.DataSetCandidateInfo;
import com.tencent.supersonic.headless.api.pojo.request.QueryNLReq;
import com.tencent.supersonic.headless.api.pojo.enums.DataSetMatchFailureReason;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.prompt.PromptRegistry;
import com.tencent.supersonic.common.prompt.PromptScopeContext;
import com.tencent.supersonic.common.prompt.PromptTraceContext;
import com.tencent.supersonic.common.prompt.RenderedPrompt;
import com.tencent.supersonic.common.trace.PipelineTrace;
import com.tencent.supersonic.common.trace.TraceNode;
import com.tencent.supersonic.common.langchain4j.provider.ModelProvider;
import com.tencent.supersonic.common.util.ContextUtils;
import com.tencent.supersonic.common.util.KeyPipelineLogUtils;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElementMatch;
import com.tencent.supersonic.headless.api.pojo.SemanticParseInfo;
import com.tencent.supersonic.headless.api.pojo.SchemaMapInfo;
import com.tencent.supersonic.headless.api.pojo.SubQuestion;
import com.tencent.supersonic.headless.api.pojo.response.MapResp;
import com.tencent.supersonic.headless.api.pojo.response.ParseResp;
import com.tencent.supersonic.headless.chat.parser.ParserConfig;
import com.tencent.supersonic.headless.server.facade.service.ChatLayerService;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.input.Prompt;
import dev.langchain4j.model.input.PromptTemplate;
import dev.langchain4j.model.output.Response;
import com.tencent.supersonic.chat.server.pojo.ParseContext;
import com.tencent.supersonic.chat.server.util.QueryReqConverter;
import java.util.Arrays;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import java.util.function.Predicate;
import java.util.function.Supplier;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.apache.commons.collections.CollectionUtils;
import org.apache.commons.lang3.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.BeanUtils;

/** 把意图分析与拆解准备编排为一次规划，子问题解析仍由调用方执行。 */
class QueryPlanner {
    private static final Logger LOGGER = LoggerFactory.getLogger(QueryPlanner.class);
    private static final Logger PLANNER_LOG = LoggerFactory.getLogger("keyPipeline");
    private static final Pattern URL_PATTERN =
            Pattern.compile("(?i)\\bhttps?://[a-z0-9._~:/?#\\[\\]@!$&'()*+,;=%-]+");
    private static final int MAX_DECOMPOSE_DEPENDENCY_REPAIR_ATTEMPTS = 1;
    private static final String VALIDATION_ERROR_INVALID_DEPENDENCY_PLACEHOLDER =
            "invalid dependency placeholder";
    private static final String VALIDATION_ERROR_INVALID_DEPENDENCY_REFERENCE =
            "invalid dependency or slot reference";
    private static final String VALIDATION_ERROR_DEPENDENCY_SLOT_MISMATCH =
            "dependency slot does not match the upstream and dependent fields";
    private static final String VALIDATION_ERROR_SLOT_WITHOUT_DEPENDENCY =
            "slot specified without a dependency";
    private static final double INTENT_LOW_SCORE_THRESHOLD = 60.0;
    private static final double INTENT_NO_MATCH_SCORE_THRESHOLD = 20.0;
    private static final double FAST_GATE_HIGH_SCORE_THRESHOLD = 75.0;
    private static final Pattern SEQUENTIAL_STEP_MARKER_PATTERN = Pattern.compile(
            "(?:先.{1,30}(?:再|然后|接着)|再(?:查|看|统计|计算|分析)|然后(?:再)?(?:查|看|统计|计算|分析)|接着(?:查|看|统计|计算|分析)|顺便|基于.{0,12}(?:结果|数据).{0,10}(?:查|统计|分析))");
    private static final Pattern TIME_NAME_PATTERN =
            Pattern.compile("日期|时间|财年|年份|月份");
    private static final Pattern TIME_BIZ_NAME_PATTERN =
            Pattern.compile("(?i)(?:date|time|year|month)");
    private static final Pattern QUESTION_TIME_REF_PATTERN = Pattern.compile(
            "(?i)(?:(?:19|20)\\d{2}|去年|前年|今年|上月|上个月|本月|上周|本周|上季度|本季度"
                    + "|上半年|下半年|第[一二三四1-4]季度|(?<![A-Za-z0-9])q[1-4](?![A-Za-z0-9])"
                    + "|(?:近|过去)\\s*\\d+|最近|昨天|今天|前天|\\d{1,2}\\s*月"
                    + "|时间|日期|(?:last|this)\\s+(?:year|month|week|quarter)|yesterday"
                    + "|(?<![A-Za-z])ytd(?![A-Za-z]))");
    private static final Pattern CJK_TWO_CHAR_SUFFIX_PATTERN =
            Pattern.compile("[\\u4e00-\\u9fff]{2}$");
    private static final Set<String> ALLOWED_AMBIGUITY_TYPES = new HashSet<>(Arrays.asList(
            "METRIC_CONFLICT", "DIMENSION_CONFLICT", "TIME_CALIBER",
            "DATASET_CONFLICT", "MISSING_SLOT", "OTHER"));
    static final int DEFAULT_SUBQUESTION_MAX_CONCURRENCY = 3;
    private final Consumer<ParseContext> followUpPreparer;
    private final Predicate<ParseContext> intentAnalysis;
    private final Predicate<ParseContext> clarification;
    private final Predicate<ParseContext> decomposition;

    static void linkDependentSubQuestions(List<SubQuestion> subQuestions) {
        for (SubQuestion subQuestion : subQuestions) {
            if (subQuestion.getDependsOn() == null
                    || StringUtils.isNotBlank(subQuestion.getCannotAnswerReason())) {
                continue;
            }
            SubQuestion upstream = subQuestions.get(subQuestion.getDependsOn() - 1);
            if (upstream.getPendingSubQuestions() == null) {
                upstream.setPendingSubQuestions(new ArrayList<>());
            }
            upstream.getPendingSubQuestions().add(subQuestion);
        }
    }

    static List<DataSetCandidateInfo> filterCoverageCandidates(
            List<DataSetCandidateInfo> candidates, Set<Long> allowedDataSetIds,
            boolean recallFailed, IntentDecision.IntentAnalysisResult result) {
        if (CollectionUtils.isEmpty(candidates)) {
            // 只有"召回真的失败"才标记不确定；LLM 明确返回 [] 时为真实无匹配，交给覆盖判定判 UNSUPPORTED。
            result.setUncertain(result.isUncertain() || recallFailed);
            return Collections.emptyList();
        }
        if (recallFailed) {
            result.setUncertain(true);
        }
        List<DataSetCandidateInfo> filtered = candidates.stream()
                .filter(candidate -> candidate != null && candidate.getDataSetId() != null
                        && (CollectionUtils.isEmpty(allowedDataSetIds)
                                || allowedDataSetIds.contains(candidate.getDataSetId()))
                        && candidate.getDataSetSchema() != null
                        && candidate.getDataSetSchema().getDataSet() != null)
                .sorted(Comparator.comparingDouble(DataSetCandidateInfo::getScore).reversed()
                        .thenComparing(DataSetCandidateInfo::getDataSetId))
                .collect(Collectors.toList());
        if (filtered.isEmpty()) {
            result.setUncertain(true);
        }
        return filtered;
    }

    static boolean isFilteredByAuthorization(List<DataSetCandidateInfo> candidates,
            Set<Long> allowedDataSetIds) {
        if (CollectionUtils.isEmpty(candidates) || CollectionUtils.isEmpty(allowedDataSetIds)) {
            return false;
        }
        boolean sawCandidate = false;
        for (DataSetCandidateInfo candidate : candidates) {
            if (candidate == null) {
                continue;
            }
            sawCandidate = true;
            if (candidate.getDataSetId() == null
                    || allowedDataSetIds.contains(candidate.getDataSetId())) {
                return false;
            }
        }
        return sawCandidate;
    }

    static List<IntentDecision.RequirementCoverage> judgeCoverage(
            List<IntentDecision.Requirement> requirements,
            List<DataSetCandidateInfo> candidates, boolean recallFailed,
            Set<Long> allowedDataSetIds) {
        return judgeCoverage(requirements, candidates, recallFailed, allowedDataSetIds,
                DataSetMatchFailureReason.NONE);
    }

    static List<IntentDecision.RequirementCoverage> judgeCoverage(
            List<IntentDecision.Requirement> requirements,
            List<DataSetCandidateInfo> candidates, boolean recallFailed,
            Set<Long> allowedDataSetIds, DataSetMatchFailureReason failureReason) {
        List<IntentDecision.RequirementCoverage> coverages = new ArrayList<>();
        if (CollectionUtils.isEmpty(requirements)) {
            return coverages;
        }
        boolean multiDataSetScope = candidates != null && candidates.size() > 1;
        for (IntentDecision.Requirement requirement : requirements) {
            coverages.add(judgeSingleRequirementCoverage(
                    requirement, candidates, recallFailed, multiDataSetScope, failureReason));
        }
        return coverages;
    }

    static boolean isPlannerEnabled(Agent agent) {
        ChatApp planner = agent == null || agent.getChatAppConfig() == null ? null
                : agent.getChatAppConfig().get(NL2SQLParser.APP_KEY_QUERY_PLANNER);
        return planner != null && planner.isEnable();
    }

    static boolean isSmallTalkEnabled(Agent agent) {
        if (agent == null || agent.getChatAppConfig() == null) {
            return false;
        }
        ChatApp smallTalkApp = agent.getChatAppConfig().get(PlainTextExecutor.APP_KEY);
        return smallTalkApp != null && smallTalkApp.isEnable() && hasConfiguredModel(smallTalkApp);
    }

    private static boolean hasConfiguredModel(ChatApp app) {
        return app != null && (app.getChatModelId() != null
                || hasValidModelConfig(app.getChatModelConfig()));
    }

    /** 新主场景启用时按字段继承模型，旧场景保持各自的开关语义。 */
    static ChatApp resolveStepApp(Agent agent, String key) {
        if (agent == null || agent.getChatAppConfig() == null) {
            return null;
        }
        Map<String, ChatApp> config = agent.getChatAppConfig();
        ChatApp override = config.get(key);
        if (!isPlannerEnabled(agent)) {
            return override;
        }
        ChatApp planner = config.get(NL2SQLParser.APP_KEY_QUERY_PLANNER);
        ChatApp effective = new ChatApp();
        BeanUtils.copyProperties(planner, effective);
        // 每个内部步骤使用自己的内置模板，而非将主场景模板错误用于所有步骤。
        effective.setPrompt(null);
        if (override != null && override.isEnable()) {
            if (StringUtils.isNotBlank(override.getPrompt())) {
                effective.setPrompt(override.getPrompt());
            }
            if (override.getChatModelId() != null) {
                effective.setChatModelId(override.getChatModelId());
                effective.setChatModelConfig(override.getChatModelConfig());
            }
        }
        return effective;
    }

    static IntentDecision.RequirementCoverage judgeSingleRequirementCoverage(
            IntentDecision.Requirement requirement,
            List<DataSetCandidateInfo> candidates, boolean recallFailed,
            boolean multiDataSetScope) {
        return judgeSingleRequirementCoverage(requirement, candidates, recallFailed,
                multiDataSetScope, DataSetMatchFailureReason.NONE);
    }

    static IntentDecision.RequirementCoverage judgeSingleRequirementCoverage(
            IntentDecision.Requirement requirement,
            List<DataSetCandidateInfo> candidates, boolean recallFailed,
            boolean multiDataSetScope, DataSetMatchFailureReason failureReason) {
        IntentDecision.RequirementCoverage coverage =
                new IntentDecision.RequirementCoverage();
        coverage.setRequirementId(requirement.getId());
        coverage.setSource(requirement.getSource());
        coverage.setDescription(requirement.getDescription());
        if (recallFailed) {
            if (failureReason == null || failureReason == DataSetMatchFailureReason.NONE) {
                failureReason = DataSetMatchFailureReason.UNRESOLVED_CANDIDATES;
            }
            coverage.setState(IntentDecision.CoverageState.UNCERTAIN);
            coverage.setEvidence("数据集路由失败（" + describeMatchFailure(failureReason)
                    + "），无法确认覆盖");
            return coverage;
        }
        if (CollectionUtils.isEmpty(candidates)) {
            boolean genuinelyNoMatch = !recallFailed;
            coverage.setState(genuinelyNoMatch
                    ? IntentDecision.CoverageState.UNSUPPORTED
                    : IntentDecision.CoverageState.UNCERTAIN);
            coverage.setEvidence(genuinelyNoMatch
                    ? "数据集召回无任何匹配结果，判定为数据范围外"
                    : "数据集召回失败（无候选），无法确认覆盖");
            return coverage;
        }
        boolean crossDataSet = multiDataSetScope
                && hasCrossDataSetRequirement(requirement.getDescription());
        boolean anyFallback = candidates.stream()
                .anyMatch(DataSetCandidateInfo::isFallback);
        List<DataSetCandidateInfo> normalCandidates = candidates.stream()
                .filter(candidate -> !candidate.isFallback())
                .collect(Collectors.toList());
        List<DataSetCandidateInfo> strongCandidates = normalCandidates.stream()
                .filter(candidate -> candidate.getScore()
                        >= INTENT_LOW_SCORE_THRESHOLD)
                .collect(Collectors.toList());
        if (crossDataSet) {
            if (isCrossDataSetSynthesisEnabled()) {
                String reqText = StringUtils.defaultString(requirement.getSource()) + " "
                        + StringUtils.defaultString(requirement.getDescription());
                String alignCategory = detectAlignableEntityCategory(reqText, strongCandidates);
                if (StringUtils.isNotBlank(alignCategory)) {
                    coverage.setState(IntentDecision.CoverageState.SUPPORTED);
                    coverage.setSupportedDataSetIds(strongCandidates.stream()
                            .map(DataSetCandidateInfo::getDataSetId)
                            .collect(Collectors.toList()));
                    coverage.setEvidence("命中跨数据集可对齐关联计算（category=" + alignCategory
                            + "，候选数=" + strongCandidates.size() + "）");
                    return coverage;
                }
            }
            coverage.setState(IntentDecision.CoverageState.UNSUPPORTED);
            coverage.setEvidence("需求需要跨数据集关联计算，当前执行器不支持，无法在一次请求内完成");
            return coverage;
        }
        // 无明确匹配依据带：所有真实候选（非 fallback）都低于"没有明确相关依据"上限时，
        // 判定为授权范围内无可用数据集；伪造的兜底候选不能算作匹配证据。
        if (CollectionUtils.isNotEmpty(normalCandidates)
                && normalCandidates.stream()
                        .mapToDouble(DataSetCandidateInfo::getScore)
                        .max().orElse(0.0) <= INTENT_NO_MATCH_SCORE_THRESHOLD) {
            coverage.setState(IntentDecision.CoverageState.UNSUPPORTED);
            coverage.setEvidence("候选数据集最高分不高于"
                    + INTENT_NO_MATCH_SCORE_THRESHOLD + "，无明确匹配依据，判定为数据范围外");
            return coverage;
        }
        if (!strongCandidates.isEmpty()) {
            coverage.setState(IntentDecision.CoverageState.SUPPORTED);
            coverage.setSupportedDataSetIds(strongCandidates.stream()
                    .map(DataSetCandidateInfo::getDataSetId)
                    .collect(Collectors.toList()));
            coverage.setEvidence("候选数据集满足需求（score="
                    + strongCandidates.get(0).getScore() + "）");
        } else if (anyFallback) {
            coverage.setState(IntentDecision.CoverageState.UNCERTAIN);
            coverage.setFallback(true);
            coverage.setEvidence(CollectionUtils.isEmpty(normalCandidates)
                    ? "仅命中代码层兜底候选（fallback），无法确认真实覆盖"
                    : "包含代码层兜底候选（fallback）或低分候选，无法确认真实覆盖");
        } else {
            coverage.setState(IntentDecision.CoverageState.UNCERTAIN);
            coverage.setEvidence("候选分数低于阈值，无法确认覆盖");
        }
        return coverage;
    }

    private static String describeMatchFailure(DataSetMatchFailureReason failureReason) {
        if (failureReason == null || failureReason == DataSetMatchFailureReason.NONE) {
            return "UNKNOWN";
        }
        switch (failureReason) {
            case MODEL_CALL_FAILED:
                return "MODEL_CALL_FAILED：模型调用失败";
            case EMPTY_RESPONSE:
                return "EMPTY_RESPONSE：模型返回空响应";
            case INVALID_JSON:
                return "INVALID_JSON：模型输出不是合法 JSON";
            case OUTPUT_SCHEMA_INVALID:
                return "OUTPUT_SCHEMA_INVALID：模型输出结构不符合数据集路由格式";
            case UNRESOLVED_CANDIDATES:
                return "UNRESOLVED_CANDIDATES：候选数据集无法解析";
            case AUTHORIZATION_FILTERED:
                return "AUTHORIZATION_FILTERED：候选数据集均不在当前助手的数据授权范围内";
            default:
                return failureReason.name();
        }
    }

    private static boolean hasCrossDataSetRequirement(String description) {
        if (StringUtils.isBlank(description)) {
            return false;
        }
        String text = description.trim().toLowerCase(Locale.ROOT);
        if (text.contains("对比") || text.contains("比例") || text.contains("交叉")
                || text.contains("关联计算") || text.contains("join")
                || text.contains("之比") || text.contains("对比分析")
                || text.contains("除以")) {
            return true;
        }
        return Pattern.compile("(每一个|每个).{0,8}(和|与).{0,8}之比").matcher(text).find()
                || Pattern.compile("(和|与).{0,8}之比").matcher(text).find();
    }

    public static boolean isCrossDataSetSynthesisEnabled() {
        try {
            ParserConfig config = ContextUtils.getBean(ParserConfig.class);
            if (config != null) {
                String value = config.getParameterValue(
                        ParserConfig.PLANNER_CROSS_DATASET_SYNTHESIS_ENABLE);
                if (StringUtils.isNotBlank(value)) {
                    return Boolean.parseBoolean(value.trim());
                }
            }
        } catch (Exception e) {
            LOGGER.debug("ParserConfig unavailable when checking cross-dataset synthesis switch");
        }
        return true;
    }

    /**
     * 0ms 跨数据集可对齐维度门禁：仅当至少 2 个不同高分候选数据集共享同一实体/时间语义维度家族，
     * 且与用户需求中的实体指向不冲突时返回该类别；否则返回 null（防无关库乱 JOIN）。
     */
    public static String detectAlignableEntityCategory(String requirementText,
            List<DataSetCandidateInfo> candidates) {
        if (CollectionUtils.isEmpty(candidates) || candidates.size() < 2) {
            return null;
        }
        Map<String, Set<Long>> categoryToDataSetIds = new LinkedHashMap<>();
        Map<String, Set<Long>> exactDimToDataSetIds = new LinkedHashMap<>();
        Set<Long> distinctDataSetIds = new LinkedHashSet<>();
        for (DataSetCandidateInfo candidate : candidates) {
            if (candidate == null || candidate.getDataSetId() == null
                    || candidate.getDataSetSchema() == null) {
                continue;
            }
            Long dsId = candidate.getDataSetId();
            distinctDataSetIds.add(dsId);
            List<SchemaElement> elements = dependencyElements(candidate.getDataSetSchema());
            for (SchemaElement element : elements) {
                String category = classifyEntityCategory(element);
                if (category != null) {
                    categoryToDataSetIds.computeIfAbsent(category, k -> new LinkedHashSet<>())
                            .add(dsId);
                }
                for (String term : dependencyNames(element)) {
                    if (term.length() >= 2) {
                        exactDimToDataSetIds.computeIfAbsent(term, k -> new LinkedHashSet<>())
                                .add(dsId);
                    }
                }
            }
        }
        if (distinctDataSetIds.size() < 2) {
            return null;
        }
        String textLower = StringUtils.defaultString(requirementText).toLowerCase(Locale.ROOT);
        // 优先命中需求中显式提及的共享实体类别
        List<String> priorityOrder = Arrays.asList(
                "DEPARTMENT", "COMPANY", "BRAND", "USER", "REGION", "TIME");
        for (String cat : priorityOrder) {
            Set<Long> dsIds = categoryToDataSetIds.get(cat);
            if (dsIds != null && dsIds.size() >= 2 && isCategoryMentionedInText(cat, textLower)) {
                return cat;
            }
        }
        // 次优：若两个数据集共享精确同名维度且需求提及该维度
        for (Map.Entry<String, Set<Long>> entry : exactDimToDataSetIds.entrySet()) {
            if (entry.getValue().size() >= 2 && textLower.contains(entry.getKey())) {
                return "GENERIC";
            }
        }
        // 若需求未显式写出分组维度，但跨数据集共享核心业务实体且不涉及跨异类实体强拼（如公司 vs 歌手/流派），才放行
        boolean mentionsUnrelatedPair = (textLower.contains("公司") || textLower.contains("企业"))
                && (textLower.contains("歌手") || textLower.contains("流派") || textLower.contains("艺人"));
        if (!mentionsUnrelatedPair) {
            for (String cat : Arrays.asList("DEPARTMENT", "COMPANY", "BRAND", "USER")) {
                Set<Long> dsIds = categoryToDataSetIds.get(cat);
                if (dsIds != null && dsIds.size() >= 2) {
                    return cat;
                }
            }
        }
        return null;
    }

    public static String classifyEntityCategory(SchemaElement element) {
        if (element == null) {
            return null;
        }
        if (element.isPartitionTime()) {
            return "TIME";
        }
        return classifyEntityCategoryByText(
                StringUtils.defaultString(element.getName()) + " "
                        + StringUtils.defaultString(element.getBizName()) + " "
                        + (element.getAlias() == null ? "" : String.join(" ", element.getAlias())));
    }

    public static String classifyEntityCategoryByText(String text) {
        if (StringUtils.isBlank(text)) {
            return null;
        }
        String lower = text.toLowerCase(Locale.ROOT);
        if (lower.contains("部门") || lower.contains("department") || lower.contains("dept")) {
            return "DEPARTMENT";
        }
        if (lower.contains("公司") || lower.contains("企业")
                || lower.contains("company") || lower.contains("corp")) {
            return "COMPANY";
        }
        if (lower.contains("品牌") || lower.contains("brand")) {
            return "BRAND";
        }
        if (lower.contains("用户") || lower.contains("员工")
                || lower.contains("user_name") || lower.contains("username")
                || lower.contains("employee")) {
            return "USER";
        }
        if (lower.contains("地区") || lower.contains("区域") || lower.contains("省份")
                || lower.contains("城市") || lower.contains("region")
                || lower.contains("area") || lower.contains("city")) {
            return "REGION";
        }
        if (TIME_NAME_PATTERN.matcher(lower).find() || TIME_BIZ_NAME_PATTERN.matcher(lower).find()) {
            return "TIME";
        }
        return null;
    }

    private static boolean isCategoryMentionedInText(String category, String textLower) {
        if (StringUtils.isBlank(textLower)) {
            return false;
        }
        switch (category) {
            case "DEPARTMENT":
                return textLower.contains("部门") || textLower.contains("department")
                        || textLower.contains("dept");
            case "COMPANY":
                return textLower.contains("公司") || textLower.contains("企业")
                        || textLower.contains("company");
            case "BRAND":
                return textLower.contains("品牌") || textLower.contains("brand");
            case "USER":
                return textLower.contains("用户") || textLower.contains("员工")
                        || textLower.contains("user") || textLower.contains("employee");
            case "REGION":
                return textLower.contains("按地区") || textLower.contains("各地区")
                        || textLower.contains("按区域") || textLower.contains("各区域")
                        || textLower.contains("城市") || textLower.contains("省份")
                        || textLower.contains("region");
            case "TIME":
                return textLower.contains("按年") || textLower.contains("各年")
                        || textLower.contains("按月") || textLower.contains("各月")
                        || textLower.contains("按日") || textLower.contains("每天")
                        || textLower.contains("趋势");
            default:
                return false;
        }
    }

    static String unwrapJsonPayload(String raw) {
        if (StringUtils.isBlank(raw)) {
            return "";
        }
        String text = raw.trim();
        String lower = text.toLowerCase(Locale.ROOT);
        int thinkEnd = lower.lastIndexOf("</think>");
        if (thinkEnd >= 0) {
            text = text.substring(thinkEnd + "</think>".length()).trim();
        }
        if (text.startsWith("```")) {
            int firstNewline = text.indexOf('\n');
            int lastFence = text.lastIndexOf("```");
            if (firstNewline > 0 && lastFence > firstNewline) {
                text = text.substring(firstNewline + 1, lastFence).trim();
            } else {
                text = text.replace("```json", "").replace("```", "").trim();
            }
        }
        return text;
    }

    static String resolveUniqueSourceSpan(String question, String rawSource) {
        if (StringUtils.isBlank(question) || StringUtils.isBlank(rawSource)) {
            return null;
        }
        int rawCount = StringUtils.countMatches(question, rawSource);
        if (rawCount == 1) {
            int idx = question.indexOf(rawSource);
            return hasValidAsciiBoundaries(question, idx, idx + rawSource.length())
                    ? rawSource : null;
        }
        if (rawCount > 1) {
            return null;
        }
        String trimmedSource = rawSource.trim();
        if (!trimmedSource.equals(rawSource)) {
            int trimmedCount = StringUtils.countMatches(question, trimmedSource);
            if (trimmedCount == 1) {
                int idx = question.indexOf(trimmedSource);
                return hasValidAsciiBoundaries(question, idx, idx + trimmedSource.length())
                        ? trimmedSource : null;
            }
            if (trimmedCount > 1) {
                return null;
            }
        }
        List<Integer> origIndices = new ArrayList<>();
        String normQ = normalizeForSpanMatch(question, origIndices);
        String normS = normalizeForSpanMatch(trimmedSource, null);
        if (StringUtils.isEmpty(normQ) || StringUtils.isEmpty(normS)) {
            return null;
        }
        int[] matchResult = findUniqueSpanIndices(question, normQ, origIndices, normS);
        if (matchResult != null) {
            return matchResult[0] >= 0
                    ? question.substring(matchResult[0], matchResult[1]) : null;
        }
        String strippedNormS = stripTrailingSpanPunctuation(normS);
        if (!strippedNormS.equals(normS) && StringUtils.isNotEmpty(strippedNormS)) {
            int[] retryResult = findUniqueSpanIndices(question, normQ, origIndices, strippedNormS);
            if (retryResult != null && retryResult[0] >= 0) {
                return question.substring(retryResult[0], retryResult[1]);
            }
        }
        return null;
    }

    private static int[] findUniqueSpanIndices(String question, String normQ,
            List<Integer> origIndices, String normS) {
        int foundStart = -1;
        int foundEnd = -1;
        int from = 0;
        while (from <= normQ.length() - normS.length()) {
            int idx = normQ.indexOf(normS, from);
            if (idx < 0) {
                break;
            }
            from = idx + 1;
            int startInQ = origIndices.get(idx);
            int endInQExclusive = origIndices.get(idx + normS.length() - 1) + 1;
            if (!hasValidAsciiBoundaries(question, startInQ, endInQExclusive)) {
                continue;
            }
            if (foundStart >= 0) {
                // 重复出现：返回 {-1, -1} 表示明确歧义，禁止后续退化重试
                return new int[] {-1, -1};
            }
            foundStart = startInQ;
            foundEnd = endInQExclusive;
        }
        return foundStart >= 0 ? new int[] {foundStart, foundEnd} : null;
    }

    private static boolean hasValidAsciiBoundaries(String question, int startInQ,
            int endInQExclusive) {
        if (isAsciiAlnum(question.charAt(startInQ))
                && startInQ > 0 && isAsciiAlnum(question.charAt(startInQ - 1))) {
            return false;
        }
        if (isAsciiAlnum(question.charAt(endInQExclusive - 1))
                && endInQExclusive < question.length()
                && isAsciiAlnum(question.charAt(endInQExclusive))) {
            return false;
        }
        return true;
    }

    private static String normalizeForSpanMatch(String text, List<Integer> origIndices) {
        StringBuilder sb = new StringBuilder(text.length());
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (Character.isWhitespace(ch) || ch == '\u00A0' || ch == '\u3000') {
                continue;
            }
            if (ch >= '\uFF01' && ch <= '\uFF5E') {
                ch = (char) (ch - 0xFEE0);
            } else if (ch == '、') {
                ch = ',';
            } else if (ch == '。') {
                ch = '.';
            } else if (ch == '“' || ch == '”') {
                ch = '"';
            } else if (ch == '‘' || ch == '’') {
                ch = '\'';
            }
            if (ch >= 'A' && ch <= 'Z') {
                ch = (char) (ch + ('a' - 'A'));
            }
            sb.append(ch);
            if (origIndices != null) {
                origIndices.add(i);
            }
        }
        return sb.toString();
    }

    private static String stripTrailingSpanPunctuation(String normS) {
        int end = normS.length();
        while (end > 0) {
            char ch = normS.charAt(end - 1);
            if (ch == '?' || ch == ',' || ch == '.' || ch == ';' || ch == ':' || ch == '!') {
                end--;
            } else {
                break;
            }
        }
        return normS.substring(0, end);
    }

    private static boolean isAsciiAlnum(char ch) {
        return (ch >= 'a' && ch <= 'z')
                || (ch >= 'A' && ch <= 'Z')
                || (ch >= '0' && ch <= '9');
    }

    /**
     * 构造一次性的 source 原文锚点修复 Prompt。只给出未通过连续子串校验的需求，
     * 要求模型仅回填可原文定位的 source，不允许改变需求语义、数量或 id。
     */
    static String buildSourceAnchorRepairPrompt(String question,
            IntentDecision.IntentAnalysisResult result) {
        StringBuilder prompt = new StringBuilder();
        prompt.append("# 任务：校对用户需求的原文溯源锚点（source）。\n")
                .append("以下需求的 source 未通过校验：它必须是用户原问题中恰好出现一次的连续子串。\n")
                .append("请只修正这些需求的 source，不要改变需求的含义、id 或 description。\n\n")
                .append("# 规则：\n")
                .append("1. source 必须从「用户原问题」中逐字连续复制，不得改写、拼接、换序、省略或补充内容。\n")
                .append("2. source 必须在原问题中恰好出现一次；优先选择能唯一标识该需求且较短的原文片段。\n")
                .append("3. 不得修改 description 或 id，不得新增或删除需求。\n")
                .append("4. 若找不到满足条件的原文片段，不要为该 id 编造 source（可省略该 id 或输出 null）。\n")
                .append("5. 只输出合法 JSON 数组，不要输出 Markdown 或任何解释，格式：")
                .append("[{\"id\":2,\"source\":\"原文连续子串\"}]。\n\n")
                .append("# 用户原问题\n")
                .append(StringUtils.defaultString(question)).append("\n\n")
                .append("# 待修复需求\n");
        Set<Integer> invalidIds = new LinkedHashSet<>(
                result.getInvalidSourceRequirementIds());
        for (IntentDecision.Requirement requirement : result.getRequirements()) {
            if (requirement == null || requirement.getId() == null
                    || !invalidIds.contains(requirement.getId())) {
                continue;
            }
            prompt.append("id=").append(requirement.getId()).append("\n")
                    .append("description=")
                    .append(StringUtils.defaultString(requirement.getDescription()))
                    .append("\n")
                    .append("invalid_source=")
                    .append(StringUtils.defaultString(requirement.getSource()))
                    .append("\n");
        }
        return prompt.toString();
    }

    /**
     * 解析并原子应用 source 锚点修复结果。任何 id 覆盖不完整、重复、越权或新 source 仍然
     * 无法通过原连续唯一子串校验的情况都整体拒绝，不产生部分修改。
     */
    static boolean applySourceAnchorRepairs(String question,
            IntentDecision.IntentAnalysisResult result, String output) {
        if (result == null
                || CollectionUtils.isEmpty(result.getInvalidSourceRequirementIds())) {
            return false;
        }
        JSONArray repairs;
        try {
            repairs = JSON.parseArray(unwrapJsonPayload(output));
        } catch (Exception e) {
            LOGGER.warn("INTENT_SOURCE_REPAIR output is not a valid JSON array: {}",
                    e.getMessage());
            return false;
        }
        if (repairs == null || repairs.isEmpty()) {
            return false;
        }
        Set<Integer> expectedIds = new LinkedHashSet<>(
                result.getInvalidSourceRequirementIds());
        Map<Integer, String> repairedSources = new LinkedHashMap<>();
        for (int i = 0; i < repairs.size(); i++) {
            Object item = repairs.get(i);
            if (!(item instanceof JSONObject)) {
                return false;
            }
            JSONObject repair = (JSONObject) item;
            Integer id = repair.getInteger("id");
            String source = repair.getString("source");
            if (id == null || StringUtils.isBlank(source) || !expectedIds.contains(id)
                    || repairedSources.containsKey(id)) {
                return false;
            }
            repairedSources.put(id, source);
        }
        if (!repairedSources.keySet().equals(expectedIds)) {
            return false;
        }
        Map<Integer, IntentDecision.Requirement> requirementById = new HashMap<>();
        for (IntentDecision.Requirement requirement : result.getRequirements()) {
            if (requirement == null || requirement.getId() == null
                    || !expectedIds.contains(requirement.getId())) {
                continue;
            }
            if (requirementById.put(requirement.getId(), requirement) != null) {
                return false;
            }
        }
        if (!requirementById.keySet().equals(expectedIds)) {
            return false;
        }
        Map<Integer, String> resolvedSources = new LinkedHashMap<>();
        for (Map.Entry<Integer, String> entry : repairedSources.entrySet()) {
            String resolved = resolveUniqueSourceSpan(question, entry.getValue());
            if (StringUtils.isBlank(resolved)
                    || resolved.codePoints().noneMatch(Character::isLetterOrDigit)) {
                return false;
            }
            resolvedSources.put(entry.getKey(), resolved);
        }
        for (Map.Entry<Integer, String> entry : resolvedSources.entrySet()) {
            requirementById.get(entry.getKey()).setSource(entry.getValue());
        }
        result.getInvalidSourceRequirementIds().clear();
        result.setSourceAnchorOnlyUncertain(false);
        result.setUncertain(false);
        return true;
    }

    /**
     * 对仅因 source 锚点校验失败而 uncertain 的意图做一次有界修复。调用失败、超时、
     * 输出非法或仍无法通过原锚点校验时保持原结果不变，由原有保守链路处理。
     */
    static boolean attemptSourceAnchorRepair(ChatLanguageModel model, String question,
            IntentDecision.IntentAnalysisResult result, String logTag) {
        if (model == null || result == null
                || CollectionUtils.isEmpty(result.getInvalidSourceRequirementIds())) {
            return false;
        }
        List<Integer> invalidIds = new ArrayList<>(result.getInvalidSourceRequirementIds());
        PipelineTrace.attr("invalidSourceRequirementIds", invalidIds);
        String promptText = buildSourceAnchorRepairPrompt(question, result);
        if (StringUtils.isBlank(promptText)
                || promptText.length() > NL2SQLParser.MAX_INTENT_ANALYSIS_PROMPT_LENGTH) {
            PipelineTrace.attr("intentSourceAnchorRepairSucceeded", false);
            PipelineTrace.attr("intentSourceAnchorRepairSkipReason", "prompt_too_long");
            LOGGER.warn("INTENT_SOURCE_REPAIR skipped: prompt is empty or exceeds length limit");
            return false;
        }
        PipelineTrace.attr("intentSourceAnchorRepairAttempted", true);
        long startTime = System.currentTimeMillis();
        String output;
        try {
            Response<AiMessage> response =
                    model.generate(Prompt.from(promptText).toUserMessage());
            output = response == null || response.content() == null
                    ? null : response.content().text();
            KeyPipelineLogUtils.logTimedCall(PLANNER_LOG, logTag, question, promptText, output,
                    startTime);
        } catch (Exception e) {
            KeyPipelineLogUtils.logTimedCall(PLANNER_LOG, logTag, question, promptText,
                    "EXCEPTION: " + e.getClass().getSimpleName() + ": " + e.getMessage(),
                    startTime);
            LOGGER.warn("INTENT_SOURCE_REPAIR failed; keeping the original uncertainty", e);
            PipelineTrace.attr("intentSourceAnchorRepairSucceeded", false);
            return false;
        }
        boolean repaired = applySourceAnchorRepairs(question, result, output);
        PipelineTrace.attr("intentSourceAnchorRepairSucceeded", repaired);
        if (repaired) {
            LOGGER.info("INTENT_SOURCE_REPAIR fixed source anchors: ids={}", invalidIds);
        } else {
            LOGGER.warn("INTENT_SOURCE_REPAIR did not fix all invalid source anchors: ids={}",
                    invalidIds);
        }
        return repaired;
    }

    static Boolean parseNecessityDecision(String output) {
        if (StringUtils.isBlank(output)) {
            return null;
        }
        String text = unwrapJsonPayload(output);
        if ("true".equalsIgnoreCase(text)) {
            return Boolean.TRUE;
        }
        if ("false".equalsIgnoreCase(text)) {
            return Boolean.FALSE;
        }
        try {
            Object value = JSON.parse(text);
            if (value instanceof JSONArray) {
                JSONArray array = (JSONArray) value;
                value = array.size() == 1 ? array.get(0) : null;
            }
            if (value instanceof JSONObject) {
                Object decision = ((JSONObject) value).get("needs_decompose");
                return decision instanceof Boolean ? (Boolean) decision : null;
            }
        } catch (JSONException e) {
            LOGGER.warn("QUERY_DECOMPOSE necessity output is not valid JSON: {}", e.getMessage());
        }
        return null;
    }

    static IntentDecision.IntentAnalysisResult parseIntentOutput(String question, String output) {
        IntentDecision.IntentAnalysisResult result =
                new IntentDecision.IntentAnalysisResult();
        if (StringUtils.isBlank(output)) {
            result.setIntent(IntentDecision.IntentType.UNCERTAIN);
            result.setReason("model returned no output");
            result.setUncertain(true);
            return result;
        }
        String text;
        try {
            text = unwrapJsonPayload(output);
            JSONObject json = JSON.parseObject(text);
            if (json == null) {
                throw new JSONException("not a JSON object");
            }
            boolean otherUncertain = false;
            boolean anchorInvalid = false;
            String intentValue = json.getString("intent");
            if (StringUtils.isBlank(intentValue)) {
                result.setIntent(IntentDecision.IntentType.UNCERTAIN);
                result.setReason("intent field is missing");
                result.setUncertain(true);
                return result;
            }
            IntentDecision.IntentType intent =
                    parseIntentType(intentValue);
            result.setIntent(intent);
            result.setReason(json.getString("reason"));
            JSONArray array = json.getJSONArray("requirements");
            if (array != null) {
                for (int i = 0; i < array.size(); i++) {
                    Object item = array.get(i);
                    if (item == null) {
                        continue;
                    }
                    IntentDecision.Requirement requirement = JSON.parseObject(
                            item.toString(), IntentDecision.Requirement.class);
                    if (requirement == null || requirement.getId() == null
                            || StringUtils.isBlank(requirement.getDescription())) {
                        result.setUncertain(true);
                        otherUncertain = true;
                        continue;
                    }
                    String source = StringUtils.defaultIfBlank(requirement.getSource(), "");
                    String resolvedSource = resolveUniqueSourceSpan(question, source);
                    if (resolvedSource == null) {
                        // source 必须是原文中唯一出现的一次连续子串（仅容忍空白、大小写与全半角差异）
                        result.setUncertain(true);
                        anchorInvalid = true;
                        if (!result.getInvalidSourceRequirementIds()
                                .contains(requirement.getId())) {
                            result.getInvalidSourceRequirementIds().add(requirement.getId());
                        }
                    } else {
                        requirement.setSource(resolvedSource);
                    }
                    result.getRequirements().add(requirement);
                }
            }
            result.getRequirements()
                    .sort(Comparator.comparing(IntentDecision.Requirement::getId,
                            Comparator.nullsLast(Comparator.naturalOrder())));
            if (intent == IntentDecision.IntentType.NON_DATA_QUERY) {
                // 非数据查询允许空需求清单；有需求也不影响拒答
                return result;
            }
            if (CollectionUtils.isEmpty(result.getRequirements())) {
                result.setUncertain(true);
                otherUncertain = true;
                result.setReason("DATA_QUERY but model returned no requirements");
            }
            if (intent == IntentDecision.IntentType.DATA_QUERY
                    && CollectionUtils.isNotEmpty(result.getRequirements())
                    && anchorInvalid && !otherUncertain) {
                // 仅 source 溯源锚点校验失败时，保留一次定向修复机会；
                // 其余任何结构性不确定都不进入修复，维持原有保守行为。
                result.setSourceAnchorOnlyUncertain(true);
            }
            return result;
        } catch (Exception e) {
            LOGGER.warn("INTENT_ANALYSIS output is not valid JSON: {}", e.getMessage());
            result.setIntent(IntentDecision.IntentType.UNCERTAIN);
            result.setReason("invalid model output: " + e.getMessage());
            result.setUncertain(true);
            return result;
        }
    }

    private static IntentDecision.IntentType parseIntentType(String value) {
        try {
            return IntentDecision.IntentType.valueOf(
                    StringUtils.trim(value).toUpperCase(Locale.ROOT));
        } catch (Exception e) {
            return IntentDecision.IntentType.UNCERTAIN;
        }
    }

    static IntentDecision.BizStatus toBizStatus(
            IntentDecision.IntentAnalysisResult result) {
        if (result.isUncertain()) {
            result.setBlocked(false);
            return IntentDecision.BizStatus.NEED_CLARIFICATION;
        }
        if (result.getIntent() == IntentDecision.IntentType.NON_DATA_QUERY) {
            result.setBlocked(true);
            return IntentDecision.BizStatus.NON_DATA_QUERY;
        }
        if (result.getIntent() == IntentDecision.IntentType.UNCERTAIN) {
            result.setBlocked(false);
            return IntentDecision.BizStatus.NEED_CLARIFICATION;
        }
        List<IntentDecision.RequirementCoverage> coverages =
                result.getCoverages();
        if (CollectionUtils.isEmpty(coverages)) {
            result.setBlocked(false);
            return IntentDecision.BizStatus.NEED_CLARIFICATION;
        }
        long supported = coverages.stream().filter(coverage ->
                coverage.getState() == IntentDecision.CoverageState.SUPPORTED).count();
        long unsupported = coverages.stream().filter(coverage ->
                coverage.getState() == IntentDecision.CoverageState.UNSUPPORTED).count();
        long uncertain = coverages.stream().filter(coverage ->
                coverage.getState() == IntentDecision.CoverageState.UNCERTAIN).count();
        if (unsupported == coverages.size()) {
            result.setBlocked(true);
            return IntentDecision.BizStatus.OUT_OF_SCOPE;
        }
        if (supported == coverages.size()) {
            result.setBlocked(false);
            return IntentDecision.BizStatus.NONE;
        }
        result.setBlocked(false);
        if (uncertain > 0) {
            return IntentDecision.BizStatus.NEED_CLARIFICATION;
        }
        return IntentDecision.BizStatus.PARTIAL;
    }

    static String resolveRequirementQueryText(IntentDecision.Requirement requirement) {
        if (requirement == null) {
            return "";
        }
        return StringUtils.defaultIfBlank(requirement.getDescription(),
                StringUtils.defaultString(requirement.getSource())).trim();
    }

    static Prompt buildDecomposePrompt(String instruction, String question, String candidateSummary) {
        return buildDecomposePrompt(instruction, question, candidateSummary, null);
    }

    /**
     * 带覆盖清单的拆解 Prompt 构造：在 instruction 后动态附加已确认可覆盖的需求清单，
     * 要求拆解结果必须完整覆盖这些需求。requirementCoverageSummary 为空时退化为 3 参行为，
     * 不改动既有 NL2SQLParser.QUERY_DECOMPOSE_INSTRUCTION 常量。
     */
    static Prompt buildDecomposePrompt(String instruction, String question,
            String candidateSummary, String requirementCoverageSummary) {
        return buildDecomposePrompt(instruction, question, candidateSummary,
                requirementCoverageSummary, null);
    }

    static Prompt buildDecomposePrompt(String instruction, String question,
            String candidateSummary, String requirementCoverageSummary,
            String unsupportedRequirementSummary) {
        Map<String, Object> variables = new HashMap<>();
        variables.put("question", question);
        variables.put("candidate_datasets", candidateSummary);
        RenderedPrompt rendered = PromptRegistry.getInstance().render(
                NL2SQLParser.APP_KEY_QUERY_DECOMPOSE, null, instruction, variables);
        String text = rendered.getText();
        if (StringUtils.isNotBlank(requirementCoverageSummary)) {
            String coverageSuffix = PromptRegistry.getInstance()
                    .render("DECOMPOSE_COVERAGE_SUFFIX",
                            Collections.singletonMap("requirements", requirementCoverageSummary))
                    .getText();
            text = text + "\n" + coverageSuffix;
        }
        if (StringUtils.isNotBlank(unsupportedRequirementSummary)) {
            String unsupportedSuffix = PromptRegistry.getInstance()
                    .render("DECOMPOSE_UNSUPPORTED_SUFFIX",
                            Collections.singletonMap("requirements", unsupportedRequirementSummary))
                    .getText();
            text = text + "\n" + unsupportedSuffix;
        }
        rendered.setText(text);
        PromptTraceContext.record(rendered);
        return rendered.toLangChainPrompt();
    }

    /** 汇总意图分析中 UNSUPPORTED 的需求清单文本，避免拆解模型把超范围需求强行塞进现有数据集。 */
    static String buildUnsupportedRequirementSummary(
            IntentDecision.IntentAnalysisResult intentResult) {
        if (intentResult == null || CollectionUtils.isEmpty(intentResult.getCoverages())) {
            return "";
        }
        Map<Integer, IntentDecision.Requirement> byId = new HashMap<>();
        for (IntentDecision.Requirement requirement : intentResult.getRequirements()) {
            byId.put(requirement.getId(), requirement);
        }
        StringBuilder summary = new StringBuilder();
        for (IntentDecision.RequirementCoverage coverage : intentResult.getCoverages()) {
            if (coverage.getState() != IntentDecision.CoverageState.UNSUPPORTED) {
                continue;
            }
            IntentDecision.Requirement requirement = byId.get(coverage.getRequirementId());
            String description = requirement == null
                    ? String.valueOf(coverage.getRequirementId())
                    : resolveRequirementQueryText(requirement);
            summary.append("- ").append(coverage.getRequirementId())
                    .append(": ").append(description).append("\n");
        }
        return summary.toString();
    }

    /** 汇总意图分析中 SUPPORTED 的需求为覆盖清单文本，供拆解 prompt 校验需求覆盖率。 */
    static String buildRequirementCoverageSummary(
            IntentDecision.IntentAnalysisResult intentResult) {
        if (intentResult == null || CollectionUtils.isEmpty(intentResult.getCoverages())) {
            return "";
        }
        Map<Integer, IntentDecision.Requirement> byId = new HashMap<>();
        for (IntentDecision.Requirement requirement : intentResult.getRequirements()) {
            byId.put(requirement.getId(), requirement);
        }
        StringBuilder summary = new StringBuilder();
        for (IntentDecision.RequirementCoverage coverage : intentResult.getCoverages()) {
            if (coverage.getState() != IntentDecision.CoverageState.SUPPORTED) {
                continue;
            }
            IntentDecision.Requirement requirement = byId.get(coverage.getRequirementId());
            String description = requirement == null
                    ? String.valueOf(coverage.getRequirementId())
                    : requirement.getDescription();
            summary.append("- ").append(coverage.getRequirementId())
                    .append(": ").append(description)
                    .append("（候选数据集 ").append(coverage.getSupportedDataSetIds())
                    .append("）\n");
        }
        return summary.toString();
    }

    static String buildCandidateSummary(List<DataSetCandidateInfo> candidates) {
        StringBuilder summary = new StringBuilder();
        for (DataSetCandidateInfo candidate : candidates) {
            DataSetSchema schema = candidate.getDataSetSchema();
            String dataSetName = StringUtils.defaultIfBlank(candidate.getDataSetName(),
                    schema.getDataSet().getName());
            summary.append("dataSetId=").append(candidate.getDataSetId())
                    .append(", name=").append(dataSetName)
                    .append(", score=").append(candidate.getScore());
            if (StringUtils.isNotBlank(schema.getDataSet().getDescription())) {
                summary.append(", description=").append(schema.getDataSet().getDescription());
            }
            summary.append("\nMetrics:");
            deduplicateElementsForSummary(schema.getMetrics())
                    .forEach(element -> appendElement(summary, element));
            summary.append("\nDimensions:");
            deduplicateElementsForSummary(schema.getDimensions())
                    .forEach(element -> appendElement(summary, element));
            summary.append("\n");
        }
        return summary.toString();
    }

    private static List<SchemaElement> deduplicateElementsForSummary(
            Collection<SchemaElement> elements) {
        if (CollectionUtils.isEmpty(elements)) {
            return Collections.emptyList();
        }
        Map<String, SchemaElement> merged = new LinkedHashMap<>();
        elements.stream()
                .filter(Objects::nonNull)
                .filter(e -> StringUtils.isNotBlank(e.getName()))
                .sorted(Comparator.comparing(SchemaElement::getName)
                        .thenComparing(e -> StringUtils.defaultString(e.getBizName())))
                .forEach(element -> {
                    String key = element.getName() + "::"
                            + StringUtils.defaultString(element.getBizName());
                    SchemaElement existing = merged.get(key);
                    if (existing == null) {
                        SchemaElement copy = SchemaElement.builder()
                                .name(element.getName())
                                .bizName(element.getBizName())
                                .description(element.getDescription())
                                .alias(CollectionUtils.isEmpty(element.getAlias())
                                        ? null : new ArrayList<>(new LinkedHashSet<>(element.getAlias())))
                                .build();
                        merged.put(key, copy);
                    } else {
                        if (StringUtils.isBlank(existing.getDescription())
                                && StringUtils.isNotBlank(element.getDescription())) {
                            existing.setDescription(element.getDescription());
                        }
                        if (!CollectionUtils.isEmpty(element.getAlias())) {
                            LinkedHashSet<String> aliases = new LinkedHashSet<>();
                            if (!CollectionUtils.isEmpty(existing.getAlias())) {
                                aliases.addAll(existing.getAlias());
                            }
                            aliases.addAll(element.getAlias());
                            existing.setAlias(new ArrayList<>(aliases));
                        }
                    }
                });
        return new ArrayList<>(merged.values());
    }

    private static void appendElement(StringBuilder summary, SchemaElement element) {
        summary.append(" [").append(element.getName()).append("]");
        if (StringUtils.isNotBlank(element.getBizName())) {
            summary.append(" (").append(element.getBizName()).append(")");
        }
        if (!CollectionUtils.isEmpty(element.getAlias())) {
            summary.append(" alias=").append(String.join(",", element.getAlias()));
        }
        if (StringUtils.isNotBlank(element.getDescription())) {
            summary.append(" - ").append(element.getDescription());
        }
    }

    static void normalizeSubQuestions(List<SubQuestion> subQuestions) {
        if (CollectionUtils.isEmpty(subQuestions)) {
            return;
        }
        for (SubQuestion subQuestion : subQuestions) {
            if (subQuestion == null) {
                continue;
            }
            if (StringUtils.isNotBlank(subQuestion.getRole())) {
                String trimmedRole = subQuestion.getRole().trim().toUpperCase(Locale.ROOT);
                subQuestion.setRole("FETCH".equals(trimmedRole) ? "FETCH" : null);
            }
            if (StringUtils.isNotBlank(subQuestion.getJoinKey())) {
                subQuestion.setJoinKey(subQuestion.getJoinKey().trim());
            } else {
                subQuestion.setJoinKey(null);
            }
            if (subQuestion.getDependsOn() != null
                    && StringUtils.isNotBlank(subQuestion.getRewrittenQuestion())) {
                subQuestion.setRewrittenQuestion(
                        subQuestion.getRewrittenQuestion()
                                .replace("{{" + subQuestion.getDependsOn() + "}}", "{{slot}}"));
            }
            if (subQuestion.getDependsOn() == null) {
                continue;
            }
            String slot = subQuestion.getDependencySlot();
            if (StringUtils.isBlank(slot)
                    || slot.matches("\\{\\{.*\\}\\}")
                    || slot.matches("\\d+")) {
                SubQuestion upstream = subQuestions.stream()
                        .filter(candidate -> candidate != null
                                && Objects.equals(candidate.getId(),
                                        subQuestion.getDependsOn()))
                        .findFirst()
                        .orElse(null);
                slot = inferDependencySlot(upstream);
            }
            subQuestion.setDependencySlot(slot);
        }
    }

    /**
     * 只接受“完整等于已声明 dependencySlot”的命名占位符，例如 dependencySlot=用户名 时的 {{用户名}}。
     * 这是拆解模型常见的格式偏差，不改变任何字段绑定含义；其他命名占位符仍由完整校验拒绝。
     */
    static int normalizeDeclaredDependencySlotPlaceholders(List<SubQuestion> subQuestions) {
        if (CollectionUtils.isEmpty(subQuestions)) {
            return 0;
        }
        int normalizedCount = 0;
        for (SubQuestion subQuestion : subQuestions) {
            if (subQuestion == null || subQuestion.getDependsOn() == null
                    || StringUtils.isBlank(subQuestion.getDependencySlot())
                    || StringUtils.isBlank(subQuestion.getRewrittenQuestion())) {
                continue;
            }
            String slot = subQuestion.getDependencySlot().trim();
            if (StringUtils.isBlank(slot) || slot.contains("{{") || slot.contains("}}")) {
                continue;
            }
            Pattern declaredSlotToken = Pattern.compile(
                    Pattern.quote("{{" + slot + "}}"),
                    Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
            Matcher matcher = declaredSlotToken.matcher(subQuestion.getRewrittenQuestion());
            int replaced = 0;
            while (matcher.find()) {
                replaced++;
            }
            if (replaced == 0) {
                continue;
            }
            subQuestion.setRewrittenQuestion(matcher.replaceAll(
                    Matcher.quoteReplacement("{{slot}}")));
            normalizedCount += replaced;
        }
        return normalizedCount;
    }

    private static boolean isDependencyContractValidationError(String validationError) {
        return VALIDATION_ERROR_INVALID_DEPENDENCY_PLACEHOLDER.equals(validationError)
                || VALIDATION_ERROR_INVALID_DEPENDENCY_REFERENCE.equals(validationError)
                || VALIDATION_ERROR_DEPENDENCY_SLOT_MISMATCH.equals(validationError)
                || VALIDATION_ERROR_SLOT_WITHOUT_DEPENDENCY.equals(validationError);
    }

    private static String inferDependencySlot(SubQuestion upstream) {
        if (upstream == null || StringUtils.isBlank(upstream.getRewrittenQuestion())) {
            return null;
        }
        String upstreamQuestion = upstream.getRewrittenQuestion().toLowerCase(Locale.ROOT);
        if (upstreamQuestion.contains("页面") || upstreamQuestion.contains("page")) {
            return "页面";
        }
        if (upstreamQuestion.contains("部门") || upstreamQuestion.contains("department")) {
            return "部门";
        }
        if (upstreamQuestion.contains("用户名") || upstreamQuestion.contains("user_name")
                || upstreamQuestion.contains("username")) {
            return "用户名";
        }
        if (upstreamQuestion.contains("日期") || upstreamQuestion.contains("date")) {
            return "数据日期";
        }
        return null;
    }

    static String validateSubQuestions(List<SubQuestion> subQuestions,
            List<DataSetCandidateInfo> candidates) {
        if (CollectionUtils.isEmpty(subQuestions)
                || subQuestions.size() > NL2SQLParser.MAX_DECOMPOSE_SUBQUESTIONS) {
            return "empty or oversized subquestion list";
        }
        Set<Long> allowedDataSetIds = candidates.stream().map(DataSetCandidateInfo::getDataSetId)
                .collect(Collectors.toSet());
        Set<String> uniqueQuestions = new HashSet<>();
        for (int i = 0; i < subQuestions.size(); i++) {
            SubQuestion subQuestion = subQuestions.get(i);
            if (subQuestion == null || !Objects.equals(subQuestion.getId(), i + 1)
                    || subQuestion.getDataSetId() == null
                    || !allowedDataSetIds.contains(subQuestion.getDataSetId())
                    || StringUtils.isBlank(subQuestion.getRewrittenQuestion())
                    || subQuestion.getRewrittenQuestion().length()
                            > NL2SQLParser.MAX_DECOMPOSE_QUESTION_LENGTH) {
                return "missing, invalid, or unauthorized subquestion fields";
            }
            String deduplicationKey = subQuestion.getDataSetId() + "\n"
                    + subQuestion.getRewrittenQuestion().trim();
            if (!uniqueQuestions.add(deduplicationKey)) {
                return "duplicate subquestion";
            }
            String questionWithoutSlot = subQuestion.getRewrittenQuestion().replace("{{slot}}", "");
            if (questionWithoutSlot.contains("{{") || questionWithoutSlot.contains("}}")) {
                return VALIDATION_ERROR_INVALID_DEPENDENCY_PLACEHOLDER;
            }
            if (subQuestion.getDependsOn() != null) {
                if (subQuestion.getDependsOn() < 1
                        || subQuestion.getDependsOn() >= subQuestion.getId()
                        || StringUtils.isBlank(subQuestion.getDependencySlot())
                        || !subQuestion.getRewrittenQuestion().contains("{{slot}}")) {
                    return VALIDATION_ERROR_INVALID_DEPENDENCY_REFERENCE;
                }
                SubQuestion upstream = subQuestions.get(subQuestion.getDependsOn() - 1);
                DataSetSchema upstreamSchema = candidates.stream()
                        .filter(candidate -> Objects.equals(candidate.getDataSetId(),
                                upstream.getDataSetId()) && candidate.getDataSetSchema() != null)
                        .map(DataSetCandidateInfo::getDataSetSchema).findFirst().orElse(null);
                DataSetSchema dependentSchema = candidates.stream()
                        .filter(candidate -> Objects.equals(candidate.getDataSetId(),
                                subQuestion.getDataSetId()) && candidate.getDataSetSchema() != null)
                        .map(DataSetCandidateInfo::getDataSetSchema).findFirst().orElse(null);
                if (!hasCompatibleDependency(upstream, upstreamSchema, subQuestion,
                        dependentSchema)) {
                    return VALIDATION_ERROR_DEPENDENCY_SLOT_MISMATCH;
                }
            } else if (StringUtils.isNotBlank(subQuestion.getDependencySlot())
                    || subQuestion.getRewrittenQuestion().contains("{{slot}}")) {
                return VALIDATION_ERROR_SLOT_WITHOUT_DEPENDENCY;
            }
            if ("FETCH".equalsIgnoreCase(subQuestion.getRole())) {
                if (subQuestion.getDependsOn() != null) {
                    subQuestion.setRole(null);
                    subQuestion.setJoinKey(null);
                } else {
                    DataSetSchema fetchSchema = candidates.stream()
                            .filter(candidate -> Objects.equals(candidate.getDataSetId(),
                                    subQuestion.getDataSetId()) && candidate.getDataSetSchema() != null)
                            .map(DataSetCandidateInfo::getDataSetSchema).findFirst().orElse(null);
                    String resolvedJoinKey = resolveValidFetchJoinKey(
                            subQuestion.getJoinKey(), fetchSchema);
                    if (StringUtils.isNotBlank(resolvedJoinKey)) {
                        subQuestion.setJoinKey(resolvedJoinKey);
                    } else if (fetchSchema != null
                            && !CollectionUtils.isEmpty(dependencyElements(fetchSchema))) {
                        subQuestion.setRole(null);
                        subQuestion.setJoinKey(null);
                    }
                }
            }
        }
        return null;
    }

    private static String resolveValidFetchJoinKey(String rawJoinKey, DataSetSchema schema) {
        if (StringUtils.isBlank(rawJoinKey) || schema == null) {
            return rawJoinKey;
        }
        List<SchemaElement> elements = dependencyElements(schema);
        if (CollectionUtils.isEmpty(elements)) {
            return rawJoinKey;
        }
        String keyLower = rawJoinKey.trim().toLowerCase(Locale.ROOT);
        for (SchemaElement element : elements) {
            if (dependencyNames(element).contains(keyLower)) {
                return StringUtils.defaultIfBlank(element.getName(), rawJoinKey);
            }
        }
        String category = classifyEntityCategoryByText(rawJoinKey);
        if (category != null) {
            for (SchemaElement element : elements) {
                if (category.equals(classifyEntityCategory(element))) {
                    return StringUtils.defaultIfBlank(element.getName(), rawJoinKey);
                }
            }
        }
        return null;
    }

    private static boolean hasCompatibleDependency(SubQuestion upstream, DataSetSchema upstreamSchema,
            SubQuestion dependent, DataSetSchema dependentSchema) {
        List<SchemaElement> upstreamElements = dependencyElements(upstreamSchema);
        List<SchemaElement> dependentElements = dependencyElements(dependentSchema);
        String slot = dependent.getDependencySlot().toLowerCase(Locale.ROOT);
        String upstreamQuestion = upstream.getRewrittenQuestion().toLowerCase(Locale.ROOT);
        String dependentQuestion = dependent.getRewrittenQuestion().toLowerCase(Locale.ROOT);
        for (SchemaElement upstreamElement : upstreamElements) {
            Set<String> upstreamNames = dependencyNames(upstreamElement);
            if (!upstreamNames.contains(slot)
                    || upstreamNames.stream().noneMatch(upstreamQuestion::contains)) {
                continue;
            }
            for (SchemaElement dependentElement : dependentElements) {
                Set<String> dependentNames = dependencyNames(dependentElement);
                if (dependentNames.stream().anyMatch(upstreamNames::contains)
                        && isSlotCompatibleWithDependentQuestion(dependentQuestion,
                                dependentNames, dependentElements)) {
                    return true;
                }
            }
        }
        return false;
    }

    private static final Pattern SLOT_BINDING_SUFFIX_PATTERN = Pattern.compile(
            "(?:为|是|等于|=|:|：|\\bis\\b|\\bequals\\b|\\bin\\b)\\s*$");

    private static boolean isSlotCompatibleWithDependentQuestion(String dependentQuestion,
            Set<String> matchingDependentNames, List<SchemaElement> dependentElements) {
        if (matchingDependentNames.stream().anyMatch(dependentQuestion::contains)) {
            return true;
        }
        if (!dependentQuestion.contains("{{slot}}")) {
            return false;
        }
        Set<String> incompatibleFieldNames = new HashSet<>();
        for (SchemaElement element : dependentElements) {
            Set<String> names = dependencyNames(element);
            if (Collections.disjoint(names, matchingDependentNames)) {
                incompatibleFieldNames.addAll(names);
            }
        }
        if (incompatibleFieldNames.isEmpty()) {
            return true;
        }
        int fromIndex = 0;
        while (true) {
            int slotPos = dependentQuestion.indexOf("{{slot}}", fromIndex);
            if (slotPos < 0) {
                break;
            }
            String prefix = dependentQuestion.substring(0, slotPos)
                    .replaceAll("[\\s'\"`‘’“”()（）]+$", "");
            java.util.regex.Matcher matcher = SLOT_BINDING_SUFFIX_PATTERN.matcher(prefix);
            if (matcher.find()) {
                String beforeBinding = prefix.substring(0, matcher.start())
                        .replaceAll("[\\s'\"`‘’“”()（）]+$", "");
                for (String otherName : incompatibleFieldNames) {
                    if (StringUtils.isNotBlank(otherName) && beforeBinding.endsWith(otherName)) {
                        return false;
                    }
                }
            }
            fromIndex = slotPos + "{{slot}}".length();
        }
        return true;
    }

    private static List<SchemaElement> dependencyElements(DataSetSchema schema) {
        List<SchemaElement> elements = new ArrayList<>();
        if (schema != null) {
            if (schema.getDimensions() != null) {
                elements.addAll(schema.getDimensions());
            }
            if (schema.getMetrics() != null) {
                elements.addAll(schema.getMetrics());
            }
        }
        elements.removeIf(Objects::isNull);
        return elements;
    }

    private static Set<String> dependencyNames(SchemaElement element) {
        Set<String> names = new HashSet<>();
        if (StringUtils.isNotBlank(element.getName())) {
            names.add(element.getName().toLowerCase(Locale.ROOT));
        }
        if (StringUtils.isNotBlank(element.getBizName())) {
            names.add(element.getBizName().toLowerCase(Locale.ROOT));
        }
        if (element.getAlias() != null) {
            element.getAlias().stream().filter(StringUtils::isNotBlank)
                    .map(name -> name.toLowerCase(Locale.ROOT)).forEach(names::add);
        }
        return names;
    }

    static String validateChildFilters(QueryFilters filters, DataSetSchema schema) {
        if (filters == null || CollectionUtils.isEmpty(filters.getFilters())) {
            return null;
        }
        List<SchemaElement> elements = new ArrayList<>();
        if (schema != null) {
            if (schema.getMetrics() != null) {
                elements.addAll(schema.getMetrics());
            }
            if (schema.getDimensions() != null) {
                elements.addAll(schema.getDimensions());
            }
        }
        for (QueryFilter filter : filters.getFilters()) {
            if (filter == null || StringUtils.isBlank(filter.getName())
                    || filter.getOperator() == FilterOperatorEnum.SQL_PART
                    || filter.getOperator() == FilterOperatorEnum.EXISTS) {
                return "无法确定筛选条件是否适用于该数据集";
            }
            boolean matched = elements.stream().filter(Objects::nonNull).anyMatch(element ->
                    (filter.getElementID() == null
                            || filter.getElementID().equals(element.getId()))
                    && (StringUtils.equalsIgnoreCase(filter.getName(), element.getName())
                            || StringUtils.equalsIgnoreCase(filter.getName(), element.getBizName())
                            || (element.getAlias() != null && element.getAlias().stream()
                                    .anyMatch(alias -> StringUtils.equalsIgnoreCase(
                                            filter.getName(), alias)))));
            if (!matched) {
                return "筛选条件无法应用于该数据集: " + filter.getName();
            }
        }
        return null;
    }

    static boolean decomposePartialSingleCandidate(NL2SQLParser parser, ParseContext parseContext,
            QueryNLReq queryNLReq, DataSetCandidateInfo singleCandidate,
            ChatLayerService chatLayerService) {
        IntentDecision.IntentAnalysisResult intentResult = parseContext.getIntentResult();
        if (intentResult == null || singleCandidate == null) {
            return false;
        }
        Map<Integer, IntentDecision.RequirementCoverage> coverageById = new HashMap<>();
        for (IntentDecision.RequirementCoverage coverage : intentResult.getCoverages()) {
            coverageById.put(coverage.getRequirementId(), coverage);
        }
        List<SubQuestion> subQuestions = new ArrayList<>();
        int nextId = 1;
        boolean hasExecutable = false;
        for (IntentDecision.Requirement requirement : intentResult.getRequirements()) {
            String reqQuestion = resolveRequirementQueryText(requirement);
            if (StringUtils.isBlank(reqQuestion)
                    || reqQuestion.length() > NL2SQLParser.MAX_DECOMPOSE_QUESTION_LENGTH) {
                return false;
            }
            IntentDecision.RequirementCoverage coverage = coverageById.get(requirement.getId());
            SubQuestion subQuestion = new SubQuestion();
            subQuestion.setId(nextId++);
            subQuestion.setRequirementId(requirement.getId());
            subQuestion.setRewrittenQuestion(reqQuestion);
            subQuestion.setPendingSubQuestions(new ArrayList<>());
            subQuestion.setQueryFilters(queryNLReq.getQueryFilters());
            if (coverage != null
                    && coverage.getState() == IntentDecision.CoverageState.SUPPORTED
                    && coverage.getSupportedDataSetIds() != null
                    && coverage.getSupportedDataSetIds().contains(singleCandidate.getDataSetId())) {
                subQuestion.setDataSetId(singleCandidate.getDataSetId());
                String filterError = parser.validateChildFilters(
                        queryNLReq.getQueryFilters(), singleCandidate.getDataSetSchema());
                if (filterError != null) {
                    subQuestion.setCannotAnswerReason(filterError);
                } else {
                    hasExecutable = true;
                }
            } else {
                subQuestion.setDataSetId(null);
                subQuestion.setCannotAnswerReason(parser.buildUnsupportedReason(requirement, coverage));
            }
            subQuestions.add(subQuestion);
        }
        if (subQuestions.size() < 2 || subQuestions.size() > NL2SQLParser.MAX_DECOMPOSE_SUBQUESTIONS) {
            return false;
        }
        if (!hasExecutable && (queryNLReq.getQueryFilters() == null
                || CollectionUtils.isEmpty(queryNLReq.getQueryFilters().getFilters()))) {
            return false;
        }
        boolean parsed = parser.prepareOrParseSubQuestions(
                parseContext, queryNLReq, subQuestions, chatLayerService);
        if (parsed) {
            parseContext.getResponse().setDecompositionUncertain(intentResult.isUncertain());
            parseContext.setDecompositionWarning(
                    "部分需求超出当前数据范围，已拆解并仅查询可覆盖部分，未覆盖需求见下方说明。");
        }
        return parsed;
    }

    /** 将意图分析确认不支持（UNSUPPORTED）的需求追加为显式不可回答子问题。 */
    static boolean appendUnsupportedSubQuestions(NL2SQLParser parser, List<SubQuestion> subQuestions,
            IntentDecision.IntentAnalysisResult intentResult) {
        return appendNonExecutableSubQuestions(parser, subQuestions, intentResult,
                Collections.singleton(IntentDecision.CoverageState.UNSUPPORTED));
    }

    /** 将路由失败/无法确认覆盖的需求追加为显式不可回答子问题，避免静默丢失。 */
    static boolean appendUncertainSubQuestions(NL2SQLParser parser, List<SubQuestion> subQuestions,
            IntentDecision.IntentAnalysisResult intentResult) {
        return appendNonExecutableSubQuestions(parser, subQuestions, intentResult,
                Collections.singleton(IntentDecision.CoverageState.UNCERTAIN));
    }

    private static boolean appendNonExecutableSubQuestions(NL2SQLParser parser,
            List<SubQuestion> subQuestions, IntentDecision.IntentAnalysisResult intentResult,
            Set<IntentDecision.CoverageState> statesToAppend) {
        if (subQuestions == null || intentResult == null
                || CollectionUtils.isEmpty(intentResult.getCoverages())) {
            return false;
        }
        Map<Integer, IntentDecision.Requirement> reqById = new HashMap<>();
        for (IntentDecision.Requirement req : intentResult.getRequirements()) {
            reqById.put(req.getId(), req);
        }
        boolean appended = false;
        int nextId = subQuestions.size() + 1;
        long appendedCount = intentResult.getCoverages().stream()
                .filter(coverage -> statesToAppend.contains(coverage.getState()))
                .count();
        if (subQuestions.size() + appendedCount > NL2SQLParser.MAX_DECOMPOSE_SUBQUESTIONS) {
            throw new IllegalStateException(
                    "Too many subquestions to preserve non-executable requirements");
        }
        for (IntentDecision.RequirementCoverage coverage : intentResult.getCoverages()) {
            if (!statesToAppend.contains(coverage.getState())) {
                continue;
            }
            IntentDecision.Requirement req = reqById.get(coverage.getRequirementId());
            String reqQuestion = req != null ? resolveRequirementQueryText(req)
                    : StringUtils.defaultIfBlank(coverage.getDescription(),
                            StringUtils.defaultString(coverage.getSource()));
            if (StringUtils.isBlank(reqQuestion)) {
                throw new IllegalStateException("Unsupported requirement has no description");
            }
            SubQuestion unsupported = new SubQuestion();
            unsupported.setId(nextId++);
            unsupported.setRequirementId(coverage.getRequirementId());
            unsupported.setDataSetId(null);
            unsupported.setRewrittenQuestion(reqQuestion);
            unsupported.setPendingSubQuestions(new ArrayList<>());
            unsupported.setCannotAnswerReason(parser.buildUnsupportedReason(req, coverage));
            subQuestions.add(unsupported);
            appended = true;
        }
        return appended;
    }

    static void evaluateMultiRequirementCoverage(NL2SQLParser parser, ParseContext parseContext, QueryNLReq queryNLReq,
            Set<Long> allowedDataSetIds, IntentDecision.IntentAnalysisResult result,
            ChatLayerService chatLayerService) {
        List<IntentDecision.Requirement> requirements = result.getRequirements();
        List<List<DataSetCandidateInfo>> perReqCandidates = new ArrayList<>(requirements.size());
        List<Boolean> perReqRecallFailed = new ArrayList<>(requirements.size());
        List<DataSetMatchFailureReason> perReqFailureReasons =
                new ArrayList<>(requirements.size());
        Map<Long, DataSetCandidateInfo> mergedCandidatesById = new LinkedHashMap<>();
        SchemaMapInfo mergedMapInfo = new SchemaMapInfo();
        boolean anyRecallFailed = false;
        boolean allNoMatch = true;
        boolean skipEmbedding = queryNLReq.isAgentEnabled();

        Executor executor = resolvePlannerExecutor();
        int maxConcurrency = resolveSubQuestionMaxConcurrency();
        List<Supplier<MapResp>> tasks = new ArrayList<>(requirements.size());
        for (IntentDecision.Requirement requirement : requirements) {
            String reqQueryText = resolveRequirementQueryText(requirement);
            QueryNLReq reqQuery = parser.copyQueryRequest(queryNLReq);
            reqQuery.setQueryText(reqQueryText);
            reqQuery.setSkipEmbeddingMapper(skipEmbedding);
            tasks.add(() -> chatLayerService.map(reqQuery));
        }

        List<MapResp> mapResponses = runWithConcurrency(tasks, executor, maxConcurrency);

        for (int i = 0; i < requirements.size(); i++) {
            MapResp reqMapResp = mapResponses.get(i);
            List<DataSetCandidateInfo> rawCandidates =
                    reqMapResp == null || reqMapResp.getDataSetCandidates() == null
                            ? Collections.emptyList()
                            : reqMapResp.getDataSetCandidates();
            boolean reqRecallFailed = reqMapResp == null || reqMapResp.isDataSetRecallFailed();
            DataSetMatchFailureReason reqFailureReason = reqMapResp == null
                    ? DataSetMatchFailureReason.MODEL_CALL_FAILED
                    : reqMapResp.getDataSetMatchFailureReason();
            boolean reqNoMatch = !reqRecallFailed
                    && (reqMapResp.isNoMatchingDataSet() || rawCandidates.isEmpty());
            List<DataSetCandidateInfo> filtered = rawCandidates.stream()
                    .filter(candidate -> candidate != null && candidate.getDataSetId() != null
                            && (CollectionUtils.isEmpty(allowedDataSetIds)
                                    || allowedDataSetIds.contains(candidate.getDataSetId()))
                            && candidate.getDataSetSchema() != null
                            && candidate.getDataSetSchema().getDataSet() != null)
                    .sorted(Comparator.comparingDouble(DataSetCandidateInfo::getScore).reversed()
                            .thenComparing(DataSetCandidateInfo::getDataSetId))
                    .collect(Collectors.toList());
            if (!rawCandidates.isEmpty() && filtered.isEmpty()) {
                // 召回结果全部位于授权范围外：不得据此判为 OUT_OF_SCOPE，按不确定处理
                reqRecallFailed = true;
                reqNoMatch = false;
                if (reqFailureReason == null
                        || reqFailureReason == DataSetMatchFailureReason.NONE) {
                    reqFailureReason =
                            isFilteredByAuthorization(rawCandidates, allowedDataSetIds)
                                    ? DataSetMatchFailureReason.AUTHORIZATION_FILTERED
                                    : DataSetMatchFailureReason.UNRESOLVED_CANDIDATES;
                }
            }
            perReqCandidates.add(filtered);
            perReqRecallFailed.add(reqRecallFailed);
            perReqFailureReasons.add(reqFailureReason);
            anyRecallFailed |= reqRecallFailed;
            allNoMatch &= reqNoMatch;

            for (DataSetCandidateInfo candidate : filtered) {
                mergeCandidateSnapshot(mergedCandidatesById, candidate);
                if (reqMapResp != null && reqMapResp.getMapInfo() != null) {
                    List<SchemaElementMatch> mapped = reqMapResp.getMapInfo()
                            .getMatchedElements(candidate.getDataSetId());
                    if (CollectionUtils.isNotEmpty(mapped)) {
                        mergeMatchedElements(mergedMapInfo, candidate.getDataSetId(), mapped);
                    }
                }
            }
        }

        List<DataSetCandidateInfo> mergedCandidates = mergedCandidatesById.values().stream()
                .sorted(Comparator.comparingDouble(DataSetCandidateInfo::getScore).reversed()
                        .thenComparing(DataSetCandidateInfo::getDataSetId))
                .collect(Collectors.toList());
        MapResp mergedMapResp = new MapResp(
                queryNLReq.getQueryText(), mergedMapInfo, mergedCandidates);
        mergedMapResp.setDataSetRecallFailed(mergedCandidates.isEmpty() && anyRecallFailed);
        if (mergedMapResp.isDataSetRecallFailed()) {
            DataSetMatchFailureReason mergedFailureReason = perReqFailureReasons.stream()
                    .filter(reason -> reason != null
                            && reason != DataSetMatchFailureReason.NONE)
                    .findFirst().orElse(DataSetMatchFailureReason.UNRESOLVED_CANDIDATES);
            mergedMapResp.setDataSetMatchFailureReason(mergedFailureReason);
        }
        mergedMapResp.setNoMatchingDataSet(
                mergedCandidates.isEmpty() && !anyRecallFailed && allNoMatch);
        mergedMapResp.setLightweightRouting(skipEmbedding);
        parseContext.cacheIntentMap(mergedMapResp, queryNLReq.getQueryText(), allowedDataSetIds);
        result.setUncertain(result.isUncertain() || anyRecallFailed);

        boolean multiDataSetScope = mergedCandidates.size() > 1;
        List<IntentDecision.RequirementCoverage> coverages = new ArrayList<>(requirements.size());
        for (int i = 0; i < requirements.size(); i++) {
            coverages.add(judgeSingleRequirementCoverage(
                    requirements.get(i), perReqCandidates.get(i),
                    perReqRecallFailed.get(i), multiDataSetScope,
                    perReqFailureReasons.get(i)));
        }
        result.setCoverages(coverages);
    }

    public static int resolveSubQuestionMaxConcurrency() {
        try {
            ParserConfig parserConfig = ContextUtils.getBean(ParserConfig.class);
            if (parserConfig != null) {
                String value = parserConfig.getParameterValue(
                        ParserConfig.SUBQUESTION_MAX_CONCURRENCY);
                if (StringUtils.isNotBlank(value)) {
                    int parsed = Integer.parseInt(value.trim());
                    if (parsed > 0) {
                        return parsed;
                    }
                    LOGGER.warn("Invalid {} value: {}, fallback to default {}",
                            ParserConfig.SUBQUESTION_MAX_CONCURRENCY.getName(), value,
                            DEFAULT_SUBQUESTION_MAX_CONCURRENCY);
                }
            }
        } catch (NumberFormatException e) {
            LOGGER.warn("Failed to parse {}, fallback to default {}",
                    ParserConfig.SUBQUESTION_MAX_CONCURRENCY.getName(),
                    DEFAULT_SUBQUESTION_MAX_CONCURRENCY, e);
        } catch (Exception e) {
            LOGGER.debug("ParserConfig unavailable when resolving {}, fallback to default {}",
                    ParserConfig.SUBQUESTION_MAX_CONCURRENCY.getName(),
                    DEFAULT_SUBQUESTION_MAX_CONCURRENCY, e);
        }
        return DEFAULT_SUBQUESTION_MAX_CONCURRENCY;
    }

    @SuppressWarnings("unchecked")
    public static <T> List<T> runWithConcurrency(List<Supplier<T>> tasks, Executor executor,
            int maxConcurrency) {
        if (CollectionUtils.isEmpty(tasks)) {
            return Collections.emptyList();
        }
        int effectiveConcurrency = Math.max(1, maxConcurrency);
        if (effectiveConcurrency == 1 || tasks.size() <= 1 || executor == null) {
            List<T> results = new ArrayList<>(tasks.size());
            for (Supplier<T> task : tasks) {
                results.add(task.get());
            }
            return results;
        }
        int workerCount = Math.min(effectiveConcurrency, tasks.size());
        Object[] resultArray = new Object[tasks.size()];
        AtomicInteger nextIndex = new AtomicInteger(0);
        AtomicReference<RuntimeException> firstFailure = new AtomicReference<>();
        List<CompletableFuture<Void>> workers = new ArrayList<>(workerCount);
        for (int w = 0; w < workerCount; w++) {
            workers.add(CompletableFuture.runAsync(withMdc(() -> {
                while (firstFailure.get() == null) {
                    int idx = nextIndex.getAndIncrement();
                    if (idx >= tasks.size()) {
                        break;
                    }
                    try {
                        resultArray[idx] = tasks.get(idx).get();
                    } catch (RuntimeException ex) {
                        firstFailure.compareAndSet(null, ex);
                        break;
                    }
                }
            }), executor));
        }
        CompletableFuture.allOf(workers.toArray(new CompletableFuture[0])).join();
        if (firstFailure.get() != null) {
            throw firstFailure.get();
        }
        List<T> results = new ArrayList<>(tasks.size());
        for (Object item : resultArray) {
            results.add((T) item);
        }
        return results;
    }

    static Runnable withMdc(Runnable runnable) {
        Map<String, String> callerMdc = MDC.getCopyOfContextMap();
        Runnable scopedRunnable = PipelineTrace.wrap(PromptScopeContext.wrap(runnable));
        return () -> {
            Map<String, String> previousMdc = MDC.getCopyOfContextMap();
            if (callerMdc != null) {
                MDC.setContextMap(callerMdc);
            } else {
                MDC.clear();
            }
            try {
                scopedRunnable.run();
            } finally {
                if (previousMdc != null) {
                    MDC.setContextMap(previousMdc);
                } else {
                    MDC.clear();
                }
            }
        };
    }

    static Executor resolvePlannerExecutor() {
        try {
            Executor executor = ContextUtils.getBean("plannerExecutor", Executor.class);
            if (executor != null) {
                return PromptScopeContext.wrap(executor);
            }
        } catch (Exception e) {
            LOGGER.debug("plannerExecutor bean unavailable, falling back to direct execution");
        }
        return Runnable::run;
    }

    static <T> Supplier<T> withMdc(Supplier<T> supplier) {
        Map<String, String> callerMdc = MDC.getCopyOfContextMap();
        Supplier<T> scopedSupplier = PromptScopeContext.wrap(supplier);
        return () -> {
            Map<String, String> previousMdc = MDC.getCopyOfContextMap();
            if (callerMdc != null) {
                MDC.setContextMap(callerMdc);
            } else {
                MDC.clear();
            }
            try {
                return scopedSupplier.get();
            } finally {
                if (previousMdc != null) {
                    MDC.setContextMap(previousMdc);
                } else {
                    MDC.clear();
                }
            }
        };
    }

    private static void mergeCandidateSnapshot(Map<Long, DataSetCandidateInfo> target,
            DataSetCandidateInfo incoming) {
        DataSetCandidateInfo existing = target.get(incoming.getDataSetId());
        if (existing == null) {
            DataSetCandidateInfo copy = new DataSetCandidateInfo();
            copy.setDataSetId(incoming.getDataSetId());
            copy.setDataSetName(incoming.getDataSetName());
            copy.setScore(incoming.getScore());
            copy.setFallback(incoming.isFallback());
            copy.setDataSetSchema(incoming.getDataSetSchema());
            if (CollectionUtils.isNotEmpty(incoming.getElementMatches())) {
                copy.setElementMatches(new ArrayList<>(incoming.getElementMatches()));
            }
            target.put(incoming.getDataSetId(), copy);
            return;
        }
        boolean incomingBetter = (existing.isFallback() && !incoming.isFallback())
                || (existing.isFallback() == incoming.isFallback()
                        && incoming.getScore() > existing.getScore());
        if (incomingBetter) {
            existing.setScore(incoming.getScore());
            existing.setFallback(incoming.isFallback());
            if (StringUtils.isNotBlank(incoming.getDataSetName())) {
                existing.setDataSetName(incoming.getDataSetName());
            }
            if (incoming.getDataSetSchema() != null) {
                existing.setDataSetSchema(incoming.getDataSetSchema());
            }
        }
        if (CollectionUtils.isNotEmpty(incoming.getElementMatches())) {
            List<SchemaElementMatch> merged = new ArrayList<>(existing.getElementMatches());
            appendUniqueMatches(merged, incoming.getElementMatches());
            existing.setElementMatches(merged);
        }
    }

    private static void mergeMatchedElements(SchemaMapInfo target, Long dataSetId,
            List<SchemaElementMatch> incoming) {
        List<SchemaElementMatch> current = target.getMatchedElements(dataSetId);
        List<SchemaElementMatch> merged = CollectionUtils.isEmpty(current)
                ? new ArrayList<>() : new ArrayList<>(current);
        appendUniqueMatches(merged, incoming);
        target.setMatchedElements(dataSetId, merged);
    }

    private static void appendUniqueMatches(List<SchemaElementMatch> target,
            List<SchemaElementMatch> incoming) {
        Set<String> seen = target.stream()
                .map(QueryPlanner::matchKey)
                .collect(Collectors.toSet());
        for (SchemaElementMatch match : incoming) {
            if (match != null && seen.add(matchKey(match))) {
                target.add(match);
            }
        }
    }

    private static String matchKey(SchemaElementMatch match) {
        if (match == null || match.getElement() == null) {
            return String.valueOf(match);
        }
        return match.getElement().getType() + ":" + match.getElement().getId()
                + ":" + StringUtils.defaultString(match.getWord());
    }

    private static boolean hasValidModelConfig(ChatModelConfig modelConfig) {
        return modelConfig != null
                && StringUtils.isNotBlank(modelConfig.getProvider())
                && StringUtils.isNotBlank(modelConfig.getBaseUrl())
                && StringUtils.isNotBlank(modelConfig.getModelName());
    }

    static ChatModelConfig boundedModelConfig(ChatModelConfig source, long maxTimeoutSeconds) {
        if (source == null || source.getTimeOut() == null || source.getTimeOut() <= 0) {
            return null;
        }
        ChatModelConfig bounded = new ChatModelConfig();
        BeanUtils.copyProperties(source, bounded);
        bounded.setTimeOut(Math.min(source.getTimeOut(), maxTimeoutSeconds));
        Integer retries = source.getMaxRetries();
        bounded.setMaxRetries(retries == null || retries <= 0
                ? NL2SQLParser.MAX_PLANNER_ATTEMPTS
                : Math.min(retries, NL2SQLParser.MAX_PLANNER_ATTEMPTS));
        return bounded;
    }

    static long resolveIntentAnalysisTimeoutSeconds() {
        try {
            ParserConfig parserConfig = ContextUtils.getBean(ParserConfig.class);
            if (parserConfig != null) {
                String value = parserConfig.getParameterValue(
                        ParserConfig.INTENT_ANALYSIS_TIMEOUT_SECONDS);
                if (StringUtils.isNotBlank(value)) {
                    long parsed = Long.parseLong(value.trim());
                    if (parsed > 0) {
                        return parsed;
                    }
                    LOGGER.warn("Invalid {} value: {}, fallback to default {}s",
                            ParserConfig.INTENT_ANALYSIS_TIMEOUT_SECONDS.getName(), value,
                            NL2SQLParser.MAX_INTENT_ANALYSIS_TIMEOUT_SECONDS);
                }
            }
        } catch (NumberFormatException e) {
            LOGGER.warn("Failed to parse {}, fallback to default {}s",
                    ParserConfig.INTENT_ANALYSIS_TIMEOUT_SECONDS.getName(),
                    NL2SQLParser.MAX_INTENT_ANALYSIS_TIMEOUT_SECONDS, e);
        } catch (Exception e) {
            LOGGER.debug("ParserConfig unavailable when resolving {}, fallback to default {}s",
                    ParserConfig.INTENT_ANALYSIS_TIMEOUT_SECONDS.getName(),
                    NL2SQLParser.MAX_INTENT_ANALYSIS_TIMEOUT_SECONDS, e);
        }
        return NL2SQLParser.MAX_INTENT_ANALYSIS_TIMEOUT_SECONDS;
    }

    private static void attachSingleMatchedParse(ParseContext parseContext, MapResp mapResp,
            DataSetCandidateInfo singleCandidate) {
        List<SchemaElementMatch> matchedElements = mapResp.getMapInfo() != null
                ? mapResp.getMapInfo().getMatchedElements(singleCandidate.getDataSetId())
                : null;
        if (CollectionUtils.isEmpty(matchedElements)) {
            matchedElements = singleCandidate.getElementMatches();
        }
        if (CollectionUtils.isNotEmpty(matchedElements)) {
            SemanticParseInfo matchedParse = new SemanticParseInfo();
            matchedParse.setDataSet(singleCandidate.getDataSetSchema().getDataSet());
            matchedParse.setElementMatches(new ArrayList<>(matchedElements));
            matchedParse.setScore(singleCandidate.getScore());
            parseContext.setDecomposeMatchedParse(matchedParse);
        }
    }

    static boolean checkDecomposeNecessity(NL2SQLParser parser, ParseContext parseContext, ChatApp decomposeApp,
            ChatModelConfig modelConfig, String question, List<DataSetCandidateInfo> candidates) {
        String necessityPrompt = null;
        Map<String, ChatApp> appConfig = parseContext.getAgent().getChatAppConfig();
        if (appConfig != null) {
            ChatApp necessityApp = appConfig.get(NL2SQLParser.APP_KEY_DECOMPOSE_NECESSITY);
            if (necessityApp != null && necessityApp.isEnable()
                    && StringUtils.isNotBlank(necessityApp.getPrompt())) {
                necessityPrompt = necessityApp.getPrompt();
            }
            if (necessityApp != null && necessityApp.isEnable()
                    && necessityApp.getChatModelId() != null) {
                modelConfig = necessityApp.getChatModelConfig();
                if (!hasValidModelConfig(modelConfig)) {
                    LOGGER.warn("QUERY_DECOMPOSE necessity model configuration is incomplete");
                    return true;
                }
            }
        }
        Map<String, Object> variables = new HashMap<>();
        variables.put("question", question);
        variables.put("candidate_datasets", parser.buildCandidateSummary(candidates));
        Prompt prompt = PromptRegistry.getInstance()
                .render(NL2SQLParser.APP_KEY_DECOMPOSE_NECESSITY, null, necessityPrompt, variables)
                .toLangChainPrompt();
        if (prompt.text().length() > NL2SQLParser.MAX_DECOMPOSE_NECESSITY_PROMPT_LENGTH) {
            LOGGER.warn("QUERY_DECOMPOSE necessity prompt too long ({}), proceed to plan",
                    prompt.text().length());
            return true;
        }
        ChatModelConfig boundedModelConfig = boundedModelConfig(
                modelConfig, resolveIntentAnalysisTimeoutSeconds());
        if (boundedModelConfig == null) {
            LOGGER.warn("QUERY_DECOMPOSE necessity model timeout is missing, proceed to plan");
            return true;
        }
        ChatLanguageModel model = ModelProvider.getChatModel(boundedModelConfig);
        long startTime = System.currentTimeMillis();
        Response<AiMessage> response = model.generate(prompt.toUserMessage());
        String output = response == null || response.content() == null
                ? null : response.content().text();
        KeyPipelineLogUtils.logTimedCall(PLANNER_LOG,
                isPlannerEnabled(parseContext.getAgent())
                        ? "QUERY_PLANNER:NECESSITY" : "QUERY_DECOMPOSE_NECESSITY",
                question, prompt.text(), output, startTime);
        Boolean need = parseNecessityDecision(output);
        if (Boolean.FALSE.equals(need)) {
            if (candidates != null && candidates.size() > 1 && hasMultipleQuestions(question)) {
                LOGGER.info("QUERY_DECOMPOSE necessity decision ignored: multiple question segments");
                return true;
            }
            LOGGER.info("QUERY_DECOMPOSE skipped by necessity decision: {}", output);
            return false;
        }
        if (need == null) {
            LOGGER.warn("QUERY_DECOMPOSE necessity output unparsable, proceed to plan: {}", output);
        }
        return true;
    }

    static boolean shouldShortCircuitNecessity(String question,
            IntentDecision.IntentAnalysisResult intentResult) {
        if (StringUtils.isNotBlank(question) && hasMultipleQuestions(question)) {
            return true;
        }
        if (intentResult != null && CollectionUtils.size(intentResult.getRequirements()) > 1
                && CollectionUtils.isNotEmpty(intentResult.getCoverages())
                && intentResult.getCoverages().stream()
                        .anyMatch(coverage -> coverage != null
                                && coverage.getState()
                                != IntentDecision.CoverageState.SUPPORTED)) {
            return true;
        }
        if (intentResult == null || intentResult.isUncertain()
                || CollectionUtils.isEmpty(intentResult.getCoverages())) {
            return false;
        }
        List<Set<Long>> supportedSets = intentResult.getCoverages().stream()
                .filter(coverage -> coverage != null
                        && coverage.getState() == IntentDecision.CoverageState.SUPPORTED
                        && CollectionUtils.isNotEmpty(coverage.getSupportedDataSetIds()))
                .map(coverage -> new HashSet<>(coverage.getSupportedDataSetIds()))
                .collect(Collectors.toList());
        if (supportedSets.size() < 2) {
            return false;
        }
        Set<Long> intersection = new HashSet<>(supportedSets.get(0));
        for (int i = 1; i < supportedSets.size(); i++) {
            intersection.retainAll(supportedSets.get(i));
            if (intersection.isEmpty()) {
                return true;
            }
        }
        return false;
    }

    private static boolean hasMultipleQuestions(String question) {
        int segments = 0;
        String withoutUrls = URL_PATTERN.matcher(question).replaceAll(" ");
        for (String segment : withoutUrls.split("[?？]+")) {
            if (segment.codePoints().anyMatch(Character::isLetterOrDigit) && ++segments > 1) {
                return true;
            }
        }
        return false;
    }

    static boolean executeDecomposition(NL2SQLParser parser, ParseContext parseContext) {
        String skipReason = parser.decomposeSkipReason(parseContext);
        if (skipReason != null) {
            LOGGER.info("QUERY_DECOMPOSE skipped: {}", skipReason);
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("跳过问题拆解: " + skipReason);
            return false;
        }
        boolean uncertainButRecoverable = parseContext.isPlanUncertain()
                && parser.hasPartiallyResolvedIntent(parseContext)
                && parseContext.getIntentMapResp() != null
                && CollectionUtils.isNotEmpty(
                        parseContext.getIntentMapResp().getDataSetCandidates());
        if ((parseContext.isPlanUncertain() && !uncertainButRecoverable)
                || parseContext.isNoMatchingDataSet()
                || (parseContext.getIntentResult() != null
                && parseContext.getIntentResult().isBlocked())) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("前置意图不确定/无匹配/已拦截，跳过问题拆解");
            return false;
        }
        parseContext.setDecompositionWarning(
                "多数据集拆解未完成，已使用原有解析；请确认结果是否覆盖完整问题。");

        ChatApp decomposeApp = resolveStepApp(parseContext.getAgent(), NL2SQLParser.APP_KEY_QUERY_DECOMPOSE);
        ChatModelConfig modelConfig = decomposeApp.getChatModelConfig();
        if (decomposeApp.getChatModelId() == null || !hasValidModelConfig(modelConfig)) {
            LOGGER.warn("QUERY_DECOMPOSE skipped: enabled app has incomplete model configuration");
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("问题拆解模型配置不完整，跳过");
            return false;
        }

        QueryNLReq queryNLReq = QueryReqConverter.buildDecomposeQueryNLReq(parseContext);
        Set<Long> allowedDataSetIds = queryNLReq.getDataSetIds();
        if (!isPlannerEnabled(parseContext.getAgent())
                && !CollectionUtils.isEmpty(allowedDataSetIds) && allowedDataSetIds.size() < 2) {
            parseContext.setDecompositionWarning(null);
            LOGGER.info("QUERY_DECOMPOSE skipped: agent has fewer than two allowed datasets");
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("助理授权数据集不足 2 个，跳过多数据集拆解");
            return false;
        }

        try {
            if (!parseContext.isSkipRewriteMultiTurn()) {
                try {
                    parser.rewriteMultiTurn(parseContext, queryNLReq);
                    if (StringUtils.isNotBlank(queryNLReq.getQueryText())
                            && !StringUtils.equals(queryNLReq.getQueryText(),
                                    parseContext.getRequest().getQueryText())) {
                        parseContext.setRewrittenQueryText(queryNLReq.getQueryText());
                        parseContext.setResolvedCaliberHint(null);
                    }
                } finally {
                    parseContext.setSkipRewriteMultiTurn(true);
                }
            }
            if (StringUtils.isBlank(queryNLReq.getQueryText())
                    || queryNLReq.getQueryText().length() > NL2SQLParser.MAX_DECOMPOSE_QUESTION_LENGTH) {
                LOGGER.warn("QUERY_DECOMPOSE skipped: question is empty or exceeds the input limit");
                return false;
            }

            ChatLayerService chatLayerService = ContextUtils.getBean(ChatLayerService.class);
            MapResp mapResp;
            if (parseContext.matchesIntentMapCache(queryNLReq.getQueryText(), allowedDataSetIds)) {
                mapResp = parseContext.getIntentMapResp();
                LOGGER.info("QUERY_DECOMPOSE reusing INTENT_ANALYSIS mapping result");
            } else {
                mapResp = chatLayerService.map(queryNLReq);
            }
            List<DataSetCandidateInfo> rawCandidates = mapResp.getDataSetCandidates() == null
                    ? Collections.emptyList() : mapResp.getDataSetCandidates();
            boolean genuinelyNoMatch = !mapResp.isDataSetRecallFailed()
                    && (mapResp.isNoMatchingDataSet() || rawCandidates.isEmpty());
            if (genuinelyNoMatch) {
                LOGGER.info("QUERY_DECOMPOSE skipped: genuine no-matching-dataset "
                                + "(noMatchingDataSet={}, rawCandidatesEmpty={})",
                        mapResp.isNoMatchingDataSet(), rawCandidates.isEmpty());
                if (parser.shouldRejectNoMatchingDataset(parseContext.getAgent())) {
                    return parser.applyOutOfScopeRejection(parseContext);
                }
                LOGGER.warn("QUERY_DECOMPOSE found no matching dataset but rejection is "
                        + "disabled; skipping redundant legacy dataset routing");
                parseContext.setNoMatchingDataSet(true);
                return false;
            }
            List<DataSetCandidateInfo> candidates = rawCandidates.stream()
                    .filter(candidate -> candidate != null && candidate.getDataSetId() != null
                            && (CollectionUtils.isEmpty(allowedDataSetIds)
                            || allowedDataSetIds.contains(candidate.getDataSetId()))
                            && candidate.getDataSetSchema() != null
                            && candidate.getDataSetSchema().getDataSet() != null)
                    .sorted(Comparator.comparingDouble(DataSetCandidateInfo::getScore).reversed()
                            .thenComparing(DataSetCandidateInfo::getDataSetId))
                    .collect(Collectors.toList());
            LOGGER.info("QUERY_DECOMPOSE mapping result: dataSetIds={}, allowedDataSetIds={}",
                    candidates.stream().map(DataSetCandidateInfo::getDataSetId)
                            .collect(Collectors.toList()),
                    allowedDataSetIds);
            boolean partialUnsupportedIntent = parser.hasPartiallyResolvedIntent(parseContext);
            boolean singleNeedsPlan = false;
            if (candidates.size() < 2) {
                if (candidates.size() == 1 && !candidates.get(0).isFallback()
                        && partialUnsupportedIntent) {
                    LOGGER.info("QUERY_DECOMPOSE proceeding with single-dataset partial intent "
                            + "decomposition (dataSetId={})", candidates.get(0).getDataSetId());
                    if (parser.decomposePartialSingleCandidate(parseContext, queryNLReq,
                            candidates.get(0), chatLayerService)) {
                        return true;
                    }
                    attachSingleMatchedParse(parseContext, mapResp, candidates.get(0));
                    LOGGER.warn("QUERY_DECOMPOSE single-dataset partial intent decomposition "
                            + "did not complete; falling back with warning");
                    return false;
                }
                if (partialUnsupportedIntent) {
                    LOGGER.info("QUERY_DECOMPOSE skipped: partial intent has no usable single "
                            + "non-fallback candidate (candidateCount={})", candidates.size());
                    return false;
                }
                LOGGER.info("QUERY_DECOMPOSE skipped: candidate count {} is outside supported range",
                        candidates.size());
                if (!candidates.isEmpty() && !candidates.get(0).isFallback()) {
                    attachSingleMatchedParse(parseContext, mapResp, candidates.get(0));
                    if (canShortCircuitSingleStepNecessity(
                            parseContext, queryNLReq.getQueryText(), candidates)) {
                        singleNeedsPlan = false;
                        parseContext.setSingleStep(true);
                        parseContext.setDecompositionWarning(null);
                        PipelineTrace.attr("necessityFastGated", true);
                        PipelineTrace.summary("单需求唯一高分数据集，0ms 短路拆解必要性判定");
                        LOGGER.info("QUERY_DECOMPOSE necessity fast-gated (0ms single step): "
                                + "dataSetId={}, score={}",
                                candidates.get(0).getDataSetId(), candidates.get(0).getScore());
                    } else {
                        singleNeedsPlan = parser.checkDecomposeNecessity(parseContext, decomposeApp,
                                modelConfig, queryNLReq.getQueryText(), candidates);
                        if (!singleNeedsPlan) {
                            parseContext.setSingleStep(true);
                            parseContext.setDecompositionWarning(null);
                        }
                    }
                }
                if (!isPlannerEnabled(parseContext.getAgent()) || !singleNeedsPlan
                        || candidates.size() != 1) {
                    return false;
                }
            }
            if (candidates.size() > NL2SQLParser.MAX_DECOMPOSE_DATASETS) {
                LOGGER.info("QUERY_DECOMPOSE skipped: candidate count {} is outside supported range",
                        candidates.size());
                return false;
            }

            // 第一步：判断必要性。仅在确实跨数据集 / 多步推理时才放行进入拆解计划，避免简单问题白走一轮 LLM。
            boolean necessityShortCircuited = !singleNeedsPlan && !partialUnsupportedIntent
                    && shouldShortCircuitNecessity(queryNLReq.getQueryText(),
                            parseContext.getIntentResult());
            if (necessityShortCircuited) {
                LOGGER.info("QUERY_DECOMPOSE necessity short-circuited: multiple questions or "
                        + "disjoint requirement datasets");
            } else if (!singleNeedsPlan && !partialUnsupportedIntent
                    && !parser.checkDecomposeNecessity(parseContext, decomposeApp, modelConfig,
                            queryNLReq.getQueryText(), candidates)) {
                // 必要性判定明确“无需拆解”，属干净回退，清除“拆解未完成”提示以免误导用户
                parseContext.setSingleStep(true);
                parseContext.setDecompositionWarning(null);
                return false;
            }
            // 第二步：计划。生成拆解 Prompt 并让 LLM 产出子问题方案。
            String candidateSummary = parser.buildCandidateSummary(candidates);
            String requirementCoverageSummary = parser.buildRequirementCoverageSummary(
                    parseContext.getIntentResult());
            String unsupportedRequirementSummary = parser.buildUnsupportedRequirementSummary(
                    parseContext.getIntentResult());
            String decomposeInstruction = decomposeApp.getPrompt();
            if (candidates.size() >= 2 && isCrossDataSetSynthesisEnabled()
                    && StringUtils.isNotBlank(decomposeInstruction)
                    && !decomposeInstruction.contains("role=\"FETCH\"")) {
                String crossRule = "\n【跨数据集联合计算规则】：若用户需要对多个数据集的指标做跨数据集对比、比率计算（如 A 除以 B）或联合排序，请将各数据集的数据拉取拆为并行子问题（dependsOn=null），并在每项附加 role=\"FETCH\" 与 joinKey=\"<本数据集真实存在的共享对齐维度名>\"，确保 rewrittenQuestion 显式要求按该对齐维度分组输出全部明细（切勿在单个数据集子问题内虚构另一数据集的指标或除法计算）；互不相关的并列问题无需填 role/joinKey。";
                if (decomposeInstruction.contains("用户问题：")) {
                    decomposeInstruction = decomposeInstruction.replace("用户问题：", crossRule + "\n用户问题：");
                } else if (decomposeInstruction.contains("User Question:")) {
                    decomposeInstruction = decomposeInstruction.replace("User Question:", crossRule + "\nUser Question:");
                } else {
                    decomposeInstruction = decomposeInstruction + crossRule;
                }
            }
            Prompt prompt = parser.buildDecomposePrompt(decomposeInstruction,
                    queryNLReq.getQueryText(), candidateSummary,
                    requirementCoverageSummary, unsupportedRequirementSummary);
            if (prompt.text().length() > NL2SQLParser.MAX_DECOMPOSE_PROMPT_LENGTH) {
                LOGGER.warn("QUERY_DECOMPOSE skipped: prompt exceeds the input limit");
                return false;
            }
            ChatModelConfig boundedModelConfig = boundedModelConfig(
                    modelConfig, NL2SQLParser.MAX_DECOMPOSE_TIMEOUT_SECONDS);
            if (boundedModelConfig == null) {
                LOGGER.warn("QUERY_DECOMPOSE skipped: model timeout is missing or invalid");
                return false;
            }
            ChatLanguageModel model = ModelProvider.getChatModel(boundedModelConfig);
            String decomposeLogTag = isPlannerEnabled(parseContext.getAgent())
                    ? "QUERY_PLANNER:DECOMPOSE" : "QUERY_DECOMPOSE";
            DecompositionAttempt attempt = runDecompositionAttempt(parser, model, prompt,
                    queryNLReq.getQueryText(), decomposeLogTag, candidates);
            int attemptCount = 1;
            boolean repairAttempted = false;
            int normalizedPlaceholderCount = attempt.normalizedPlaceholderCount;
            while (attempt.outputAccepted
                    && isDependencyContractValidationError(attempt.validationError)
                    && attemptCount <= MAX_DECOMPOSE_DEPENDENCY_REPAIR_ATTEMPTS) {
                String repairPromptText = buildDependencyRepairPrompt(
                        prompt.text(), attempt.output, attempt.validationError,
                        attempt.subQuestions);
                if (repairPromptText.length() > NL2SQLParser.MAX_DECOMPOSE_PROMPT_LENGTH) {
                    LOGGER.warn("QUERY_DECOMPOSE dependency repair skipped: prompt exceeds "
                            + "the input limit");
                    break;
                }
                repairAttempted = true;
                PipelineTrace.attr("decompositionRepairAttempted", true);
                LOGGER.warn("QUERY_DECOMPOSE rejected model output: {}; requesting one "
                        + "dependency-format repair", attempt.validationError);
                attempt = runDecompositionAttempt(parser, model, Prompt.from(repairPromptText),
                        queryNLReq.getQueryText(), decomposeLogTag + ":REPAIR", candidates);
                attemptCount++;
                normalizedPlaceholderCount += attempt.normalizedPlaceholderCount;
            }
            if (!attempt.outputAccepted) {
                return false;
            }
            if (normalizedPlaceholderCount > 0) {
                PipelineTrace.attr("normalizedDependencyPlaceholders", normalizedPlaceholderCount);
            }
            PipelineTrace.attr("decompositionAttemptCount", attemptCount);
            List<SubQuestion> subQuestions = attempt.subQuestions;
            String validationError = attempt.validationError;
            if (validationError != null) {
                parseContext.setDecompositionFailureType(
                        ParseContext.DecompositionFailureType.DECOMPOSE_OUTPUT_VALIDATION_FAILED);
                parseContext.setDecompositionFailureDetail(validationError);
                PipelineTrace.status(TraceNode.TraceStatus.FALLBACK);
                PipelineTrace.attr("decompositionValidationError", validationError);
                if (repairAttempted) {
                    PipelineTrace.attr("decompositionRepairSucceeded", false);
                }
                PipelineTrace.summary("问题拆解结果校验失败，已停止解析: " + validationError);
                LOGGER.warn("QUERY_DECOMPOSE rejected model output after {} attempt(s): {}",
                        attemptCount, validationError);
                return false;
            }
            if (repairAttempted) {
                PipelineTrace.attr("decompositionRepairSucceeded", true);
            }
            if (!parser.assignRequirementIds(subQuestions, parseContext.getIntentResult())) {
                LOGGER.warn("QUERY_DECOMPOSE rejected model output: requirementId binding is "
                        + "missing, invalid, or does not cover every supported requirement");
                return false;
            }
            for (SubQuestion subQuestion : subQuestions) {
                subQuestion.setPendingSubQuestions(new ArrayList<>());
                subQuestion.setQueryFilters(queryNLReq.getQueryFilters());
                DataSetSchema schema = candidates.stream()
                        .filter(candidate -> candidate.getDataSetId().equals(subQuestion.getDataSetId()))
                        .map(DataSetCandidateInfo::getDataSetSchema).findFirst().orElse(null);
                String filterError = parser.validateChildFilters(queryNLReq.getQueryFilters(), schema);
                if (filterError != null) {
                    subQuestion.setCannotAnswerReason(filterError);
                }
            }
            linkDependentSubQuestions(subQuestions);
            boolean appendedUnsupported = partialUnsupportedIntent
                    && parser.appendUnsupportedSubQuestions(subQuestions, parseContext.getIntentResult());
            boolean appendedUncertain = partialUnsupportedIntent
                    && parser.appendUncertainSubQuestions(subQuestions,
                            parseContext.getIntentResult());
            boolean appendedNonExecutable = appendedUnsupported || appendedUncertain;

            if (!appendedNonExecutable && candidates.size() == 1 && subQuestions.size() == 1
                    && subQuestions.get(0).getDependsOn() == null
                    && StringUtils.isBlank(subQuestions.get(0).getCannotAnswerReason())) {
                LOGGER.info("QUERY_DECOMPOSE collapsed single-dataset single-subquestion back to "
                        + "SINGLE_STEP (dataSetId={})", candidates.get(0).getDataSetId());
                parseContext.setSingleStep(true);
                parseContext.getResponse().setDecompositionUncertain(false);
                parseContext.setDecompositionWarning(null);
                return false;
            }

            boolean parsed = parser.prepareOrParseSubQuestions(parseContext, queryNLReq,
                    subQuestions, chatLayerService);
            if (parsed) {
                if (appendedNonExecutable) {
                    boolean uncertain = parseContext.getIntentResult() != null
                            && parseContext.getIntentResult().isUncertain();
                    parseContext.getResponse().setDecompositionUncertain(uncertain);
                    parseContext.setDecompositionWarning(appendedUncertain
                            ? "部分需求未完成数据集路由或覆盖确认，已查询可确认部分，未完成需求见下方说明。"
                            : "部分需求超出当前数据范围，已拆解并仅查询可覆盖部分，未覆盖需求见下方说明。");
                } else {
                    boolean uncertain = subQuestions.size() == 1;
                    parseContext.getResponse().setDecompositionUncertain(uncertain);
                    parseContext.setDecompositionWarning(uncertain
                            ? "仅识别出一个子问题，无法确认是否覆盖完整问题，请核对结果。"
                            : null);
                }
            }
            return parsed;
        } catch (Exception e) {
            PipelineTrace.status(TraceNode.TraceStatus.FALLBACK);
            PipelineTrace.summary("问题拆解异常，回退原有解析: " + e.getMessage());
            LOGGER.warn("QUERY_DECOMPOSE failed; falling back to the existing parser path", e);
            return false;
        }
    }

    private static final class DecompositionAttempt {
        private final List<SubQuestion> subQuestions;
        private final String output;
        private final String validationError;
        private final int normalizedPlaceholderCount;
        private final boolean outputAccepted;

        private DecompositionAttempt(List<SubQuestion> subQuestions, String output,
                String validationError, int normalizedPlaceholderCount, boolean outputAccepted) {
            this.subQuestions = subQuestions;
            this.output = output;
            this.validationError = validationError;
            this.normalizedPlaceholderCount = normalizedPlaceholderCount;
            this.outputAccepted = outputAccepted;
        }
    }

    private static DecompositionAttempt runDecompositionAttempt(NL2SQLParser parser,
            ChatLanguageModel model, Prompt prompt, String queryText, String logTag,
            List<DataSetCandidateInfo> candidates) {
        long startTime = System.currentTimeMillis();
        Response<AiMessage> response;
        try {
            response = model.generate(prompt.toUserMessage());
        } catch (Exception llmEx) {
            PipelineTrace.recordLlmCall(logTag, queryText, null, prompt.text(),
                    "EXCEPTION: " + llmEx.getClass().getSimpleName() + ": "
                            + llmEx.getMessage(),
                    System.currentTimeMillis() - startTime);
            throw llmEx;
        }
        String output = response == null || response.content() == null
                ? null : response.content().text();
        KeyPipelineLogUtils.logTimedCall(PLANNER_LOG, logTag, queryText,
                prompt.text(), output, startTime);
        if (output == null || output.length() > NL2SQLParser.MAX_DECOMPOSE_PROMPT_LENGTH) {
            LOGGER.warn("QUERY_DECOMPOSE rejected model output because it is empty or oversized");
            return new DecompositionAttempt(null, output, null, 0, false);
        }
        List<SubQuestion> subQuestions =
                JSON.parseArray(unwrapJsonPayload(output), SubQuestion.class);
        parser.normalizeSubQuestions(subQuestions);
        int normalizedCount = normalizeDeclaredDependencySlotPlaceholders(subQuestions);
        LOGGER.info("QUERY_DECOMPOSE model result count={}, normalizedDependencyPlaceholders={}",
                subQuestions == null ? 0 : subQuestions.size(), normalizedCount);
        String validationError = parser.validateSubQuestions(subQuestions, candidates);
        return new DecompositionAttempt(subQuestions, output, validationError,
                normalizedCount, true);
    }

    /**
     * 仅用于修正拆解输出的依赖格式问题。保留原拆解提示和全部业务约束，不做跨业务泛化。
     */
    static String buildDependencyRepairPrompt(String originalPrompt, String previousOutput,
            String validationError, List<SubQuestion> subQuestions) {
        StringBuilder repairPrompt = new StringBuilder(originalPrompt);
        repairPrompt.append("\n\n【上一次输出未通过依赖格式校验，请定向修复后重新输出】\n")
                .append("上一次输出：\n").append(previousOutput).append("\n\n")
                .append("校验错误：").append(validationError).append("\n");
        StringBuilder dependencyHints = new StringBuilder();
        if (subQuestions != null) {
            for (SubQuestion subQuestion : subQuestions) {
                if (subQuestion == null || subQuestion.getDependsOn() == null
                        || StringUtils.isBlank(subQuestion.getDependencySlot())) {
                    continue;
                }
                dependencyHints.append("- 子问题#").append(subQuestion.getId())
                        .append(" 依赖上游子问题#").append(subQuestion.getDependsOn())
                        .append(" 的字段「").append(subQuestion.getDependencySlot().trim())
                        .append("」：上游子问题的 rewrittenQuestion 必须明确写出该字段的标准名，")
                        .append("本子问题的 rewrittenQuestion 只能使用 {{slot}} 引用。\n");
            }
        }
        if (dependencyHints.length() > 0) {
            repairPrompt.append("需要保持一致的依赖字段：\n").append(dependencyHints);
        }
        repairPrompt.append("修复规则：\n")
                .append("1. 有 dependsOn 的子问题只能使用 {{slot}} 作为依赖占位符，"
                        + "禁止把字段名写进花括号，例如 用户名{{用户名}} 应改为 用户名{{slot}}。\n")
                .append("2. 上游子问题的 rewrittenQuestion 必须明确提及 dependencySlot 对应的"
                        + "真实标准字段名，不能仅用更宽泛的自然语言称呼代替；"
                        + "dependencySlot 保持为候选 Schema 中的真实字段名。\n")
                .append("3. 不得改动或删除子问题，不得新增子问题；保持 id、requirementId、dataSetId、"
                        + "dependsOn、dependencySlot 以及原问题的指标、时间、筛选条件、粒度不变。\n")
                .append("只输出修复后的完整 JSON 数组，不要输出解释、Markdown 或数组以外的内容。");
        return repairPrompt.toString();
    }

    static boolean executeIntentAnalysis(NL2SQLParser parser, ParseContext parseContext) {
        String skipReason = parser.intentSkipReason(parseContext);
        if (skipReason != null) {
            LOGGER.info("INTENT_ANALYSIS skipped: {}", skipReason);
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("跳过意图分析: " + skipReason);
            return false;
        }
        ChatApp intentApp = resolveStepApp(parseContext.getAgent(), NL2SQLParser.APP_KEY_INTENT_ANALYSIS);
        ChatModelConfig modelConfig = intentApp.getChatModelConfig();
        if (intentApp.getChatModelId() == null || !hasValidModelConfig(modelConfig)) {
            LOGGER.warn("INTENT_ANALYSIS skipped: enabled app has incomplete model configuration");
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("意图分析模型配置不完整，跳过");
            parser.markIntentUncertain(parseContext);
            return false;
        }
        parseContext.setResolvedCaliberHint(null);
        QueryNLReq queryNLReq = QueryReqConverter.buildDecomposeQueryNLReq(parseContext);
        Set<Long> allowedDataSetIds = queryNLReq.getDataSetIds();
        String question = StringUtils.defaultIfBlank(
                parseContext.resolveEffectiveQueryText(), "");

        try {
            if (StringUtils.isBlank(question)
                    || question.length() > NL2SQLParser.MAX_INTENT_ANALYSIS_PROMPT_LENGTH) {
                LOGGER.warn("INTENT_ANALYSIS skipped: question is empty or exceeds the input limit");
                parser.markIntentUncertain(parseContext);
                return false;
            }

            String instruction = intentApp.getPrompt();
            ChatModelConfig boundedModelConfig = boundedModelConfig(
                    modelConfig, resolveIntentAnalysisTimeoutSeconds());
            if (boundedModelConfig == null) {
                LOGGER.warn("INTENT_ANALYSIS skipped: model timeout is missing or invalid");
                parser.markIntentUncertain(parseContext);
                return false;
            }
            ChatLanguageModel model = ModelProvider.getChatModel(boundedModelConfig);
            String intentLogTag = isPlannerEnabled(parseContext.getAgent())
                    ? "QUERY_PLANNER:INTENT" : "INTENT_ANALYSIS";
            IntentDecision.IntentAnalysisResult result = parser.analyzeIntent(model, instruction,
                    question, intentLogTag);
            if (result.getIntent() != IntentDecision.IntentType.NON_DATA_QUERY
                    && !parseContext.isSkipRewriteMultiTurn()) {
                String rewritten = parser.rewriteMultiTurnIfNeeded(parseContext, queryNLReq);
                // 已尝试的改写不能在普通解析或拆解回退时再次执行。
                parseContext.setSkipRewriteMultiTurn(true);
                if (StringUtils.isNotBlank(rewritten)
                        && !StringUtils.equals(rewritten, question)) {
                    parseContext.setRewrittenQueryText(rewritten);
                    queryNLReq.setQueryText(rewritten);
                    parseContext.clearIntentMapCache();
                    question = rewritten;
                    result = parser.analyzeIntent(model, instruction, question, intentLogTag);
                }
            } else {
                String skipMsg = result.getIntent() == IntentDecision.IntentType.NON_DATA_QUERY
                        ? "意图为 NON_DATA_QUERY，跳过多轮改写"
                        : "本轮已处理或标记跳过多轮改写";
                PipelineTrace.span("PLANNING", "MultiTurnRewrite", "RULE", () -> {
                    PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
                    PipelineTrace.summary(skipMsg);
                });
            }
            if (result.getIntent() == IntentDecision.IntentType.DATA_QUERY
                    && CollectionUtils.isNotEmpty(result.getRequirements())) {
                List<IntentDecision.Requirement> requirements = result.getRequirements();
                if (requirements.size() > NL2SQLParser.MAX_DECOMPOSE_SUBQUESTIONS) {
                    result.setUncertain(true);
                    result.setSourceAnchorOnlyUncertain(false);
                } else {
                    if (result.isSourceAnchorOnlyUncertain()) {
                        String repairLogTag = isPlannerEnabled(parseContext.getAgent())
                                ? "QUERY_PLANNER:INTENT_SOURCE_REPAIR"
                                : "INTENT_SOURCE_REPAIR";
                        attemptSourceAnchorRepair(model, question, result, repairLogTag);
                        // 修复成功会清除 uncertain 与锚点诊断；失败则保留二者走原有保守链路。
                    }
                    ChatLayerService chatLayerService = ContextUtils.getBean(ChatLayerService.class);
                    if (requirements.size() > 1) {
                        parser.evaluateMultiRequirementCoverage(parseContext, queryNLReq,
                                allowedDataSetIds, result, chatLayerService);
                    } else {
                        MapResp mapResp = parseContext.matchesIntentMapCache(
                                question, allowedDataSetIds)
                                ? parseContext.getIntentMapResp() : null;
                        if (mapResp == null) {
                            mapResp = chatLayerService.map(queryNLReq);
                        }
                        parseContext.cacheIntentMap(mapResp, queryNLReq.getQueryText(),
                                allowedDataSetIds);
                        boolean routeRecallFailed = mapResp.isDataSetRecallFailed();
                        DataSetMatchFailureReason routeFailureReason =
                                mapResp.getDataSetMatchFailureReason();
                        if (!routeRecallFailed
                                && isFilteredByAuthorization(mapResp.getDataSetCandidates(),
                                        allowedDataSetIds)) {
                            routeRecallFailed = true;
                            routeFailureReason =
                                    DataSetMatchFailureReason.AUTHORIZATION_FILTERED;
                        }
                        List<DataSetCandidateInfo> candidates =
                                filterCoverageCandidates(mapResp.getDataSetCandidates(),
                                        allowedDataSetIds, routeRecallFailed, result);
                        result.setCoverages(judgeCoverage(requirements, candidates,
                                routeRecallFailed, allowedDataSetIds, routeFailureReason));
                    }
                    result.setUncertain(result.isUncertain()
                            || result.getCoverages().stream()
                                    .anyMatch(coverage -> coverage.getState()
                                            == IntentDecision.CoverageState.UNCERTAIN));
                    if (result.isSourceAnchorOnlyUncertain()
                            && result.getCoverages().stream()
                                    .anyMatch(coverage -> coverage.getState()
                                            == IntentDecision.CoverageState.UNCERTAIN)) {
                        // 覆盖本身也不确定时，不再属于“仅锚点问题”。
                        result.setSourceAnchorOnlyUncertain(false);
                    }
                }
            }
            parseContext.setIntentResult(result);
            IntentDecision.BizStatus bizStatus = toBizStatus(result);
            boolean intercept = parser.isIntentInterceptForAgent(parseContext.getAgent(), intentApp);
            boolean routeToPlainText = bizStatus == IntentDecision.BizStatus.NON_DATA_QUERY
                    && intercept && isSmallTalkEnabled(parseContext.getAgent());
            parseContext.setPlanUncertain(result.isUncertain()
                    || bizStatus == IntentDecision.BizStatus.NEED_CLARIFICATION);
            boolean shortCircuited = result.isBlocked() && intercept && !routeToPlainText;
            parseContext.getResponse().setDetectedBizStatus(bizStatus);
            parseContext.getResponse().setShortCircuited(shortCircuited);
            parseContext.getResponse().setBizStatus(
                    routeToPlainText || (result.isBlocked() && !intercept)
                            ? IntentDecision.BizStatus.NONE : bizStatus);
            parseContext.getResponse().setAgentIntro(parser.buildAgentIntro(parseContext.getAgent()));
            if (bizStatus == IntentDecision.BizStatus.OUT_OF_SCOPE) {
                parseContext.getResponse()
                        .setDataScopeIntro(parser.buildDataScopeIntro(parseContext.getAgent()));
            }
            parseContext.getResponse()
                    .setRequirementCoverages(result.getCoverages());
            if (routeToPlainText) {
                parseContext.setRouteToPlainText(true);
                parseContext.setPlainTextRouteReason(result.getReason());
            }
            if (result.isUncertain()
                    || bizStatus == IntentDecision.BizStatus.PARTIAL
                    || bizStatus == IntentDecision.BizStatus.NEED_CLARIFICATION) {
                parseContext.setDecompositionWarning(
                        "意图与需求分析提示：部分需求可能未被现有数据集覆盖，请核对结果是否完整。");
            }
            LOGGER.info("INTENT_ANALYSIS result: intent={}, bizStatus={}, uncertain={}, "
                    + "requirements={}, coverages={}, blocked={}, routeToPlainText={}",
                    result.getIntent(), bizStatus, result.isUncertain(),
                    result.getRequirements().size(), result.getCoverages().size(),
                    result.isBlocked(), routeToPlainText);
            if (!result.isBlocked()) {
                return false;
            }
            if (!intercept) {
                if (bizStatus == IntentDecision.BizStatus.NON_DATA_QUERY
                        && isSmallTalkEnabled(parseContext.getAgent())) {
                    LOGGER.warn("SMALL_TALK is enabled for agent={}, but intent interception is "
                            + "disabled; enable QUERY_PLANNER/INTENT_ANALYSIS intercept to route "
                            + "capability and non-data queries to SMALL_TALK",
                            parseContext.getAgent() == null ? null : parseContext.getAgent().getId());
                }
                parseContext.setSuppressBusinessRejection(true);
                MapResp intentMapResp = parseContext.getIntentMapResp();
                boolean genuinelyNoMatch = intentMapResp != null
                        && !intentMapResp.isDataSetRecallFailed()
                        && (intentMapResp.isNoMatchingDataSet()
                                || CollectionUtils.isEmpty(intentMapResp.getDataSetCandidates()));
                if (bizStatus == IntentDecision.BizStatus.OUT_OF_SCOPE && genuinelyNoMatch) {
                    parseContext.setNoMatchingDataSet(true);
                }
                LOGGER.warn("INTENT_ANALYSIS would block (bizStatus={}) but interception is "
                        + "disabled (s2.parser.intent-analysis.intercept=false); continuing "
                        + "with the existing parser path", bizStatus);
                return false;
            }
            return true;
        } catch (Exception e) {
            LOGGER.warn("INTENT_ANALYSIS failed; leaving the existing parser path unchanged", e);
            parser.markIntentUncertain(parseContext);
            return false;
        }
    }


    /** 解析歧义澄清追问场景配置：仅在显式开启 QUERY_CLARIFICATION 时生效，模型留空时继承 QUERY_PLANNER。 */
    static ChatApp resolveClarificationApp(Agent agent) {
        if (agent == null || agent.getChatAppConfig() == null) {
            return null;
        }
        Map<String, ChatApp> config = agent.getChatAppConfig();
        ChatApp clarApp = config.get(NL2SQLParser.APP_KEY_QUERY_CLARIFICATION);
        if (clarApp == null || !clarApp.isEnable()) {
            return null;
        }
        ChatApp effective = new ChatApp();
        BeanUtils.copyProperties(clarApp, effective);
        if (StringUtils.isBlank(effective.getPrompt())) {
            effective.setPrompt(null);
        }
        if (effective.getChatModelId() == null && isPlannerEnabled(agent)) {
            ChatApp planner = config.get(NL2SQLParser.APP_KEY_QUERY_PLANNER);
            if (planner != null) {
                effective.setChatModelId(planner.getChatModelId());
                effective.setChatModelConfig(planner.getChatModelConfig());
            }
        }
        return effective;
    }

    /** 澄清后自由回复改写所用的模型（按澄清 → 主规划 → 多轮改写 → 意图分析依次回退）。 */
    static ChatModelConfig resolveClarificationRewriteModel(Agent agent) {
        if (agent == null || agent.getChatAppConfig() == null) {
            return null;
        }
        ChatApp clarApp = resolveClarificationApp(agent);
        if (clarApp != null && clarApp.getChatModelId() != null
                && hasValidModelConfig(clarApp.getChatModelConfig())) {
            return clarApp.getChatModelConfig();
        }
        Map<String, ChatApp> config = agent.getChatAppConfig();
        for (String key : Arrays.asList(NL2SQLParser.APP_KEY_QUERY_PLANNER,
                NL2SQLParser.APP_KEY_MULTI_TURN, NL2SQLParser.APP_KEY_INTENT_ANALYSIS)) {
            ChatApp app = config.get(key);
            if (app != null && app.isEnable() && app.getChatModelId() != null
                    && hasValidModelConfig(app.getChatModelConfig())) {
                return app.getChatModelConfig();
            }
        }
        return null;
    }

    /** 解析澄清检测模型 JSON 输出，严格校验结构，非法或缺少可执行选项时返回 null（安全放行）。 */
    static IntentDecision.ClarificationInfo parseClarificationOutput(
            String output, String originalQuestion) {
        if (StringUtils.isBlank(output)) {
            return null;
        }
        try {
            String text = output.trim();
            if (text.startsWith("```")) {
                int firstNewline = text.indexOf('\n');
                if (firstNewline > 0 && text.lastIndexOf("```") > firstNewline) {
                    text = text.substring(firstNewline + 1, text.lastIndexOf("```")).trim();
                } else {
                    text = text.replace("```json", "").replace("```", "").trim();
                }
            }
            JSONObject json = JSON.parseObject(text);
            if (json == null || !Boolean.TRUE.equals(json.getBoolean("needs_clarification"))) {
                return null;
            }
            String clarificationQuestion = StringUtils.trimToNull(
                    json.getString("clarification_question"));
            if (clarificationQuestion == null) {
                return null;
            }
            JSONArray rawOptions = json.getJSONArray("options");
            if (rawOptions == null || rawOptions.size() < 2) {
                return null;
            }
            List<IntentDecision.ClarificationOption> options = new ArrayList<>();
            Set<String> seenKeys = new HashSet<>();
            for (int i = 0; i < rawOptions.size()
                    && options.size() < NL2SQLParser.MAX_CLARIFICATION_OPTIONS; i++) {
                JSONObject item = rawOptions.getJSONObject(i);
                if (item == null) {
                    continue;
                }
                String label = StringUtils.trimToNull(item.getString("label"));
                String value = StringUtils.trimToNull(item.getString("value"));
                if (label == null || value == null) {
                    continue;
                }
                String dedupKey = label.toLowerCase(Locale.ROOT) + "::"
                        + value.toLowerCase(Locale.ROOT);
                if (!seenKeys.add(dedupKey)) {
                    continue;
                }
                IntentDecision.ClarificationOption option =
                        new IntentDecision.ClarificationOption();
                option.setLabel(label);
                option.setValue(value);
                option.setDescription(StringUtils.trimToNull(item.getString("description")));
                options.add(option);
            }
            if (options.size() < 2) {
                return null;
            }
            String rawType = StringUtils.trimToEmpty(json.getString("ambiguity_type"))
                    .toUpperCase(Locale.ROOT);
            String ambiguityType = ALLOWED_AMBIGUITY_TYPES.contains(rawType) ? rawType : "OTHER";
            IntentDecision.ClarificationInfo info = new IntentDecision.ClarificationInfo();
            info.setAmbiguityType(ambiguityType);
            info.setQuestion(clarificationQuestion);
            info.setOptions(options);
            info.setReason(StringUtils.trimToNull(json.getString("reason")));
            info.setOriginalQuestion(StringUtils.trimToNull(originalQuestion));
            return info;
        } catch (Exception e) {
            LOGGER.warn("QUERY_CLARIFICATION output is not valid JSON: {}", e.getMessage());
            return null;
        }
    }

    /**
     * 当 QUERY_CLARIFICATION 判定无需追问放行时，从可选字段 {@code resolved_fields} 中提取经候选
     * {@link DataSetSchema} 白名单严格校验的口径消歧提示（并将英文 bizName 规范化为标准名称），
     * 仅在用户原始问句尚未显式写出该标准字段名时返回提示，避免规划层与解析层选指标分裂且对明确问句零噪声。
     */
    static String extractResolvedCaliberHint(
            String output, String question, List<DataSetCandidateInfo> candidates) {
        if (StringUtils.isBlank(output) || CollectionUtils.isEmpty(candidates)) {
            return null;
        }
        try {
            String text = output.trim();
            if (text.startsWith("```")) {
                int firstNewline = text.indexOf('\n');
                if (firstNewline > 0 && text.lastIndexOf("```") > firstNewline) {
                    text = text.substring(firstNewline + 1, text.lastIndexOf("```")).trim();
                } else {
                    text = text.replace("```json", "").replace("```", "").trim();
                }
            }
            JSONObject json = JSON.parseObject(text);
            if (json == null || Boolean.TRUE.equals(json.getBoolean("needs_clarification"))) {
                return null;
            }
            JSONArray rawFields = json.getJSONArray("resolved_fields");
            if (rawFields == null || rawFields.isEmpty()) {
                return null;
            }

            // Build strict whitelist from recalled candidate datasets: normalized name/bizName -> canonical name
            Map<String, String> schemaWhitelist = new LinkedHashMap<>();
            for (DataSetCandidateInfo candidate : candidates) {
                if (candidate == null || candidate.getDataSetSchema() == null) {
                    continue;
                }
                DataSetSchema schema = candidate.getDataSetSchema();
                registerSchemaFields(schema.getMetrics(), schemaWhitelist);
                registerSchemaFields(schema.getDimensions(), schemaWhitelist);
            }
            if (schemaWhitelist.isEmpty()) {
                return null;
            }

            String normalizedQuestion = StringUtils.defaultString(question).toLowerCase(Locale.ROOT);
            Set<String> resolvedNames = new LinkedHashSet<>();
            for (int i = 0; i < rawFields.size() && resolvedNames.size() < 4; i++) {
                String raw = rawFields.getString(i);
                if (StringUtils.isBlank(raw)) {
                    continue;
                }
                String cleaned = raw.trim()
                        .replaceAll("^[`\"'\\[\\(（]+|[`\"'\\]\\)）]+$", "")
                        .trim();
                if (cleaned.isEmpty()) {
                    continue;
                }
                String canonical = schemaWhitelist.get(cleaned.toLowerCase(Locale.ROOT));
                if (StringUtils.isBlank(canonical)) {
                    continue;
                }
                if (normalizedQuestion.contains(canonical.toLowerCase(Locale.ROOT))) {
                    continue;
                }
                resolvedNames.add(canonical);
            }
            if (resolvedNames.isEmpty()) {
                return null;
            }
            return "口径消歧参考：优先使用 " + String.join("、", resolvedNames);
        } catch (Exception e) {
            LOGGER.debug("Failed to extract resolved_fields from QUERY_CLARIFICATION output: {}",
                    e.getMessage());
            return null;
        }
    }

    private static void registerSchemaFields(Collection<SchemaElement> elements,
            Map<String, String> whitelist) {
        if (CollectionUtils.isEmpty(elements)) {
            return;
        }
        for (SchemaElement element : elements) {
            if (element == null || StringUtils.isBlank(element.getName())) {
                continue;
            }
            String canonicalName = element.getName().trim();
            whitelist.putIfAbsent(canonicalName.toLowerCase(Locale.ROOT), canonicalName);
            if (StringUtils.isNotBlank(element.getBizName())) {
                whitelist.putIfAbsent(
                        element.getBizName().trim().toLowerCase(Locale.ROOT), canonicalName);
            }
        }
    }

    /**
     * Step 0.5：澄清追问的下一轮回复合并（CLEAR Rewrite 闭环）。
     * 若紧邻上一轮是系统主动发起的歧义追问，则：
     * 1. 记录连续澄清轮数和澄清历史，防止下一轮陷入重复追问；
     * 2. 若用户直接点击了完整选项 value，无需再次改写；
     * 3. 若用户仅回复了选项 label，直接映射为对应完整 value；
     * 4. 若用户自由输入短回复（如“按实付金额，自然月”），结合原问题与追问选项改写为完整自包含问句。
     */
    static void prepareClarificationFollowUp(NL2SQLParser parser, ParseContext parseContext) {
        if (parseContext == null || parseContext.getRequest() == null
                || !parseContext.isAgentEnabled() || !parseContext.enableLLM()
                || parseContext.getRequest().isDecompositionChild()
                || parseContext.getRequest().getSelectedParse() != null) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("不满足澄清追问改写条件，跳过");
            return;
        }
        Integer chatId = parseContext.getRequest().getChatId();
        String currentText = StringUtils.trimToNull(parseContext.getRequest().getQueryText());
        if (chatId == null || currentText == null) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("缺少会话 ID 或问句为空，跳过");
            return;
        }
        List<QueryResp> recent = parser.getRecentChatQueries(
                chatId, parseContext.getRequest().getQueryId(),
                NL2SQLParser.MAX_CONSECUTIVE_CLARIFICATIONS + 1);
        if (CollectionUtils.isEmpty(recent)) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("无历史对话记录，跳过");
            return;
        }
        QueryResp last = recent.get(0);
        if (!isActiveClarificationQuery(last)) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("上一轮非歧义澄清追问，跳过");
            return;
        }
        int consecutive = 0;
        for (QueryResp item : recent) {
            if (isActiveClarificationQuery(item)) {
                consecutive++;
            } else {
                break;
            }
        }
        parseContext.setConsecutiveClarificationCount(consecutive);
        IntentDecision.ClarificationInfo lastClarification =
                last.getQueryResult().getClarification();
        String originalQuestion = StringUtils.defaultIfBlank(
                lastClarification.getOriginalQuestion(), last.getQueryText());
        parseContext.setClarificationHistory(buildClarificationHistorySummary(
                originalQuestion, lastClarification, currentText));
        // 上一轮是澄清卡片（无历史 SQL），避免旧多轮改写误拿更早的历史 SQL 污染本次澄清回复
        parseContext.setSkipRewriteMultiTurn(true);

        List<IntentDecision.ClarificationOption> options = lastClarification.getOptions();
        if (CollectionUtils.isNotEmpty(options)) {
            for (IntentDecision.ClarificationOption option : options) {
                if (option != null && StringUtils.isNotBlank(option.getValue())
                        && currentText.equalsIgnoreCase(option.getValue().trim())) {
                    return;
                }
            }
            for (IntentDecision.ClarificationOption option : options) {
                if (option != null && StringUtils.isNotBlank(option.getLabel())
                        && StringUtils.isNotBlank(option.getValue())
                        && currentText.equalsIgnoreCase(option.getLabel().trim())) {
                    parseContext.setRewrittenQueryText(option.getValue().trim());
                    LOGGER.info("Clarification label matched directly: '{}' -> '{}'",
                            currentText, option.getValue().trim());
                    return;
                }
            }
        }

        String merged = rewriteClarificationReply(
                parseContext.getAgent(), originalQuestion, lastClarification, currentText);
        if (StringUtils.isNotBlank(merged) && !StringUtils.equals(merged, currentText)) {
            parseContext.setRewrittenQueryText(merged);
            LOGGER.info("Clarification follow-up rewritten: original='{}', reply='{}' -> '{}'",
                    originalQuestion, currentText, merged);
        }
    }

    private static boolean isActiveClarificationQuery(QueryResp queryResp) {
        if (queryResp == null || queryResp.getQueryResult() == null) {
            return false;
        }
        QueryResult result = queryResp.getQueryResult();
        return result.getBizStatus() == IntentDecision.BizStatus.NEED_CLARIFICATION
                && result.getClarification() != null
                && StringUtils.isNotBlank(result.getClarification().getQuestion());
    }

    private static String buildClarificationHistorySummary(String originalQuestion,
            IntentDecision.ClarificationInfo clarification, String userReply) {
        StringBuilder sb = new StringBuilder();
        sb.append("原问题：").append(StringUtils.defaultString(originalQuestion));
        sb.append("；系统追问：").append(StringUtils.defaultString(clarification.getQuestion()));
        if (CollectionUtils.isNotEmpty(clarification.getOptions())) {
            String labels = clarification.getOptions().stream()
                    .filter(Objects::nonNull)
                    .map(IntentDecision.ClarificationOption::getLabel)
                    .filter(StringUtils::isNotBlank)
                    .collect(Collectors.joining(" / "));
            if (StringUtils.isNotBlank(labels)) {
                sb.append("（候选项：").append(labels).append("）");
            }
        }
        sb.append("；用户回复：").append(userReply);
        return sb.toString();
    }

    private static String rewriteClarificationReply(Agent agent, String originalQuestion,
            IntentDecision.ClarificationInfo clarification, String userReply) {
        if (StringUtils.isBlank(originalQuestion) || StringUtils.isBlank(userReply)) {
            return null;
        }
        ChatModelConfig modelConfig = resolveClarificationRewriteModel(agent);
        if (modelConfig != null) {
            ChatModelConfig bounded = boundedModelConfig(
                    modelConfig, NL2SQLParser.MAX_CLARIFICATION_TIMEOUT_SECONDS);
            if (bounded != null) {
                try {
                    StringBuilder optionLines = new StringBuilder();
                    if (CollectionUtils.isNotEmpty(clarification.getOptions())) {
                        for (int i = 0; i < clarification.getOptions().size(); i++) {
                            IntentDecision.ClarificationOption opt =
                                    clarification.getOptions().get(i);
                            if (opt == null) {
                                continue;
                            }
                            optionLines.append(i + 1).append(". ")
                                    .append(StringUtils.defaultString(opt.getLabel()));
                            if (StringUtils.isNotBlank(opt.getDescription())) {
                                optionLines.append("（").append(opt.getDescription()).append("）");
                            }
                            if (StringUtils.isNotBlank(opt.getValue())) {
                                optionLines.append(" => ").append(opt.getValue());
                            }
                            optionLines.append("\n");
                        }
                    }
                    String promptText = "#Task: Combine the original data query question with "
                            + "the user's clarification reply into ONE complete, self-contained, "
                            + "unambiguous data query question.\n"
                            + "#Rules:\n"
                            + "1. Preserve all entities, filters, dimensions, and time ranges "
                            + "from the original question, applying the user's chosen caliber.\n"
                            + "2. If the user completely switched to a brand-new unrelated "
                            + "question instead of answering the clarification, return ONLY the "
                            + "user's new question as-is.\n"
                            + "3. Output ONLY the final single-line question text with no quotes "
                            + "or explanations.\n"
                            + "Original Question: " + originalQuestion + "\n"
                            + "Clarification Asked: "
                            + StringUtils.defaultString(clarification.getQuestion()) + "\n"
                            + "Options Provided:\n" + optionLines
                            + "User Reply: " + userReply + "\n"
                            + "Rewritten Question:";
                    ChatLanguageModel model = ModelProvider.getChatModel(bounded);
                    long startTime = System.currentTimeMillis();
                    try {
                        Response<AiMessage> response = model.generate(
                                Prompt.from(promptText).toUserMessage());
                        String rewritten = response == null || response.content() == null
                                ? null : StringUtils.trimToNull(response.content().text());
                        KeyPipelineLogUtils.logTimedCall(PLANNER_LOG,
                                "QUERY_PLANNER:CLARIFICATION_REWRITE",
                                userReply, promptText, rewritten, startTime);
                        if (rewritten != null
                                && rewritten.length() <= NL2SQLParser.MAX_DECOMPOSE_QUESTION_LENGTH) {
                            return rewritten;
                        }
                    } catch (Exception llmEx) {
                        KeyPipelineLogUtils.logTimedCall(PLANNER_LOG,
                                "QUERY_PLANNER:CLARIFICATION_REWRITE",
                                userReply, promptText,
                                "EXCEPTION: " + llmEx.getClass().getSimpleName() + ": "
                                        + llmEx.getMessage(),
                                startTime);
                        throw llmEx;
                    }
                } catch (Exception e) {
                    LOGGER.warn("Clarification follow-up rewrite failed; using fallback merge", e);
                }
            }
        }
        // 模型不可用或失败时，对短回复做确定性兜底合并，避免丢失原问题上下文
        if (userReply.length() <= 40) {
            return originalQuestion + "（" + userReply + "）";
        }
        return null;
    }

    /**
     * Step 2.5：基于已召回 Schema 的语义歧义检测与澄清追问。
     * 仅在显式开启 QUERY_CLARIFICATION 且存在真实非兜底候选数据集时运行；
     * 检测到高风险语义歧义且 LLM 输出至少 2 个有效候选项时返回 true 并短路后续 SQL 解析。
     */
    static boolean executeClarification(NL2SQLParser parser, ParseContext parseContext) {
        if (parseContext == null || parseContext.getRequest() == null
                || !parseContext.isAgentEnabled() || !parseContext.enableLLM()
                || parseContext.getRequest().isDecompositionChild()
                || parseContext.getRequest().getDataSetId() != null
                || parseContext.getRequest().getSelectedParse() != null) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("不满足歧义澄清条件，跳过");
            return false;
        }
        if (parseContext.isPlanUncertain() || parseContext.isNoMatchingDataSet()
                || (parseContext.getIntentResult() != null
                        && parseContext.getIntentResult().isBlocked())) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("前置意图不确定/无匹配/已拦截，跳过歧义澄清");
            return false;
        }
        if (parseContext.getConsecutiveClarificationCount()
                >= NL2SQLParser.MAX_CONSECUTIVE_CLARIFICATIONS) {
            LOGGER.info("QUERY_CLARIFICATION skipped: consecutive clarification cap ({}) reached",
                    parseContext.getConsecutiveClarificationCount());
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("连续澄清次数已达上限，跳过");
            return false;
        }
        ChatApp clarApp = resolveClarificationApp(parseContext.getAgent());
        if (clarApp == null) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("未开启歧义澄清 (QUERY_CLARIFICATION)，跳过");
            return false;
        }
        ChatModelConfig modelConfig = clarApp.getChatModelConfig();
        if (clarApp.getChatModelId() == null || !hasValidModelConfig(modelConfig)) {
            LOGGER.warn("QUERY_CLARIFICATION skipped: enabled app has incomplete model config");
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("歧义澄清模型配置不完整，跳过");
            return false;
        }
        parseContext.setResolvedCaliberHint(null);
        QueryNLReq queryNLReq = QueryReqConverter.buildDecomposeQueryNLReq(parseContext);
        String question = StringUtils.trimToNull(queryNLReq.getQueryText());
        if (question == null || question.length() > NL2SQLParser.MAX_DECOMPOSE_QUESTION_LENGTH) {
            return false;
        }
        Set<Long> allowedDataSetIds = queryNLReq.getDataSetIds();
        try {
            MapResp mapResp;
            if (parseContext.matchesIntentMapCache(question, allowedDataSetIds)) {
                mapResp = parseContext.getIntentMapResp();
            } else {
                ChatLayerService chatLayerService = ContextUtils.getBean(ChatLayerService.class);
                mapResp = chatLayerService.map(queryNLReq);
                if (mapResp != null) {
                    parseContext.cacheIntentMap(mapResp, question, allowedDataSetIds);
                }
            }
            if (mapResp == null || mapResp.isDataSetRecallFailed()
                    || CollectionUtils.isEmpty(mapResp.getDataSetCandidates())) {
                return false;
            }
            List<DataSetCandidateInfo> candidates = mapResp.getDataSetCandidates().stream()
                    .filter(candidate -> candidate != null && candidate.getDataSetId() != null
                            && !candidate.isFallback()
                            && (CollectionUtils.isEmpty(allowedDataSetIds)
                                    || allowedDataSetIds.contains(candidate.getDataSetId()))
                            && candidate.getDataSetSchema() != null
                            && candidate.getDataSetSchema().getDataSet() != null)
                    .sorted(Comparator.comparingDouble(DataSetCandidateInfo::getScore).reversed()
                            .thenComparing(DataSetCandidateInfo::getDataSetId))
                    .limit(NL2SQLParser.MAX_DECOMPOSE_DATASETS)
                    .collect(Collectors.toList());
            if (candidates.isEmpty()) {
                return false;
            }
            if (canShortCircuitClearClarification(parseContext, question, candidates)) {
                PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
                PipelineTrace.attr("clarificationFastGated", true);
                PipelineTrace.summary("单数据集指标明确且无口径冲突信号，0ms 跳过歧义澄清 LLM");
                LOGGER.info("QUERY_CLARIFICATION fast-gated (0ms clear single dataset): "
                        + "dataSetId={}, score={}",
                        candidates.get(0).getDataSetId(), candidates.get(0).getScore());
                return false;
            }
            Map<String, Object> variables = new HashMap<>();
            variables.put("question", question);
            variables.put("candidate_datasets", parser.buildCandidateSummary(candidates));
            variables.put("clarification_history",
                    StringUtils.defaultIfBlank(parseContext.getClarificationHistory(), "无"));
            Prompt prompt = PromptRegistry.getInstance()
                    .render(NL2SQLParser.APP_KEY_QUERY_CLARIFICATION, null,
                            clarApp.getPrompt(), variables)
                    .toLangChainPrompt();
            if (prompt.text().length() > NL2SQLParser.MAX_CLARIFICATION_PROMPT_LENGTH) {
                LOGGER.warn("QUERY_CLARIFICATION skipped: prompt exceeds length limit ({})",
                        prompt.text().length());
                return false;
            }
            ChatModelConfig bounded = boundedModelConfig(
                    modelConfig, NL2SQLParser.MAX_CLARIFICATION_TIMEOUT_SECONDS);
            if (bounded == null) {
                LOGGER.warn("QUERY_CLARIFICATION skipped: model timeout is missing or invalid");
                return false;
            }
            ChatLanguageModel model = ModelProvider.getChatModel(bounded);
            String clarificationLogTag = isPlannerEnabled(parseContext.getAgent())
                    ? "QUERY_PLANNER:CLARIFICATION" : "QUERY_CLARIFICATION";
            long startTime = System.currentTimeMillis();
            Response<AiMessage> response;
            try {
                response = model.generate(prompt.toUserMessage());
            } catch (Exception llmEx) {
                KeyPipelineLogUtils.logTimedCall(PLANNER_LOG, clarificationLogTag,
                        question, prompt.text(),
                        "EXCEPTION: " + llmEx.getClass().getSimpleName() + ": "
                                + llmEx.getMessage(),
                        startTime);
                throw llmEx;
            }
            String output = response == null || response.content() == null
                    ? null : response.content().text();
            KeyPipelineLogUtils.logTimedCall(PLANNER_LOG, clarificationLogTag,
                    question, prompt.text(), output, startTime);
            IntentDecision.ClarificationInfo info = parseClarificationOutput(output, question);
            if (info == null) {
                String caliberHint = extractResolvedCaliberHint(output, question, candidates);
                if (StringUtils.isNotBlank(caliberHint)) {
                    parseContext.setResolvedCaliberHint(caliberHint);
                    PipelineTrace.attr("resolvedCaliberHint", caliberHint);
                    LOGGER.info("QUERY_CLARIFICATION passed through with verified caliber hint: {}",
                            caliberHint);
                }
                return false;
            }
            if (isFalseMultiRequirementDatasetConflict(parseContext, info)) {
                LOGGER.info("QUERY_CLARIFICATION suppressed false DATASET_CONFLICT for "
                                + "multi-requirement query (requirements={}, reason={}); "
                                + "proceeding to decomposition",
                        parseContext.getIntentResult().getRequirements().size(), info.getReason());
                return false;
            }
            parseContext.setClarificationInfo(info);
            parseContext.setDecompositionWarning(null);
            parseContext.getResponse().setDetectedBizStatus(IntentDecision.BizStatus.NEED_CLARIFICATION);
            parseContext.getResponse().setBizStatus(IntentDecision.BizStatus.NEED_CLARIFICATION);
            parseContext.getResponse().setShortCircuited(true);
            parseContext.getResponse().setClarification(info);
            parseContext.getResponse().setState(ParseResp.ParseState.COMPLETED);
            LOGGER.info("QUERY_CLARIFICATION intercepted: type={}, options={}, reason={}",
                    info.getAmbiguityType(), info.getOptions().size(), info.getReason());
            return true;
        } catch (Exception e) {
            LOGGER.warn("QUERY_CLARIFICATION failed; continuing with normal SQL parsing", e);
            return false;
        }
    }

    /**
     * 当多独立诉求中每条已支持的原子需求各自仅命中唯一数据集（无单需求跨多数据集竞争）时，
     * 属于正常多数据集并行拆解场景，抑制模型将其误判为 DATASET_CONFLICT 的“多选一”追问。
     */
    static boolean isFalseMultiRequirementDatasetConflict(
            ParseContext parseContext, IntentDecision.ClarificationInfo info) {
        if (parseContext == null || info == null
                || !"DATASET_CONFLICT".equalsIgnoreCase(info.getAmbiguityType())) {
            return false;
        }
        IntentDecision.IntentAnalysisResult intentResult = parseContext.getIntentResult();
        if (intentResult == null || CollectionUtils.isEmpty(intentResult.getRequirements())
                || intentResult.getRequirements().size() <= 1
                || CollectionUtils.isEmpty(intentResult.getCoverages())) {
            return false;
        }
        boolean hasSupported = false;
        for (IntentDecision.RequirementCoverage coverage : intentResult.getCoverages()) {
            if (coverage == null
                    || coverage.getState() != IntentDecision.CoverageState.SUPPORTED) {
                continue;
            }
            hasSupported = true;
            if (CollectionUtils.isEmpty(coverage.getSupportedDataSetIds())
                    || coverage.getSupportedDataSetIds().size() > 1) {
                return false;
            }
        }
        return hasSupported;
    }

    static boolean isPlannerFastGateEnabled() {
        try {
            ParserConfig parserConfig = ContextUtils.getBean(ParserConfig.class);
            if (parserConfig != null) {
                String value = parserConfig.getParameterValue(
                        ParserConfig.PLANNER_FAST_GATE_ENABLE);
                if (StringUtils.isNotBlank(value)) {
                    return Boolean.parseBoolean(value.trim());
                }
            }
        } catch (Exception e) {
            LOGGER.debug("ParserConfig unavailable when resolving {}, default true",
                    ParserConfig.PLANNER_FAST_GATE_ENABLE.getName());
        }
        return true;
    }

    static boolean canShortCircuitSingleStepNecessity(ParseContext parseContext,
            String question, List<DataSetCandidateInfo> candidates) {
        if (!isPlannerFastGateEnabled()) {
            return false;
        }
        if (candidates == null || candidates.size() != 1 || candidates.get(0) == null
                || candidates.get(0).isFallback()
                || candidates.get(0).getScore() < FAST_GATE_HIGH_SCORE_THRESHOLD) {
            return false;
        }
        if (parseContext == null || parseContext.getIntentResult() == null) {
            return false;
        }
        IntentDecision.IntentAnalysisResult intentResult = parseContext.getIntentResult();
        if (intentResult.getIntent() != IntentDecision.IntentType.DATA_QUERY
                || intentResult.isUncertain()
                || intentResult.getRequirements() == null
                || intentResult.getRequirements().size() != 1) {
            return false;
        }
        if (StringUtils.isBlank(question) || hasMultipleQuestions(question)) {
            return false;
        }
        return !hasSequentialStepMarker(question);
    }

    static boolean hasSequentialStepMarker(String question) {
        return StringUtils.isNotBlank(question)
                && SEQUENTIAL_STEP_MARKER_PATTERN.matcher(question).find();
    }

    static boolean canShortCircuitClearClarification(ParseContext parseContext,
            String question, List<DataSetCandidateInfo> candidates) {
        if (!isPlannerFastGateEnabled()) {
            return false;
        }
        if (candidates == null || candidates.size() != 1 || candidates.get(0) == null
                || candidates.get(0).isFallback()
                || candidates.get(0).getScore() < FAST_GATE_HIGH_SCORE_THRESHOLD
                || candidates.get(0).getDataSetSchema() == null) {
            return false;
        }
        if (parseContext == null || parseContext.getIntentResult() == null) {
            return false;
        }
        IntentDecision.IntentAnalysisResult intentResult = parseContext.getIntentResult();
        if (intentResult.getIntent() != IntentDecision.IntentType.DATA_QUERY
                || intentResult.isUncertain()
                || CollectionUtils.size(intentResult.getRequirements()) != 1) {
            return false;
        }
        if (StringUtils.isBlank(question)) {
            return false;
        }
        DataSetSchema schema = candidates.get(0).getDataSetSchema();
        String qLower = question.toLowerCase(Locale.ROOT);
        if (!hasExplicitMetricMatch(schema, qLower)) {
            return false;
        }
        if (hasAmbiguousTimeCaliber(schema, question, qLower)) {
            return false;
        }
        if (hasSharedSuffixDimensionAmbiguity(schema, question)) {
            return false;
        }
        return true;
    }

    private static boolean hasExplicitMetricMatch(DataSetSchema schema, String qLower) {
        if (schema == null || CollectionUtils.isEmpty(schema.getMetrics())) {
            return false;
        }
        for (SchemaElement metric : schema.getMetrics()) {
            if (matchesElementNameOrAlias(qLower, metric)) {
                return true;
            }
        }
        return false;
    }

    private static boolean matchesElementNameOrAlias(String qLower, SchemaElement element) {
        if (element == null) {
            return false;
        }
        if (matchesNormalizedTerm(qLower, element.getName())) {
            return true;
        }
        if (element.getAlias() != null) {
            for (String alias : element.getAlias()) {
                if (matchesNormalizedTerm(qLower, alias)) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean matchesNormalizedTerm(String qLower, String rawTerm) {
        if (StringUtils.isBlank(rawTerm)) {
            return false;
        }
        String trimmed = rawTerm.trim();
        if (trimmed.replaceAll("\\s+", "").length() < 2) {
            return false;
        }
        return qLower.contains(trimmed.toLowerCase(Locale.ROOT));
    }

    private static boolean hasAmbiguousTimeCaliber(DataSetSchema schema, String question,
            String qLower) {
        if (schema == null || CollectionUtils.isEmpty(schema.getDimensions())) {
            return false;
        }
        Map<String, SchemaElement> uniqueTimeDims = new LinkedHashMap<>();
        for (SchemaElement dim : schema.getDimensions()) {
            if (dim == null) {
                continue;
            }
            String dimName = StringUtils.defaultString(dim.getName());
            String dimBizName = StringUtils.defaultString(dim.getBizName());
            boolean isTime = dim.isPartitionTime()
                    || TIME_NAME_PATTERN.matcher(dimName).find()
                    || TIME_BIZ_NAME_PATTERN.matcher(dimBizName).find();
            if (isTime) {
                String dedupKey = StringUtils.isNotBlank(dimBizName)
                        ? dimBizName.trim().toLowerCase(Locale.ROOT)
                        : dimName.trim().toLowerCase(Locale.ROOT);
                if (StringUtils.isNotBlank(dedupKey)) {
                    uniqueTimeDims.putIfAbsent(dedupKey, dim);
                }
            }
        }
        if (uniqueTimeDims.size() < 2 || !QUESTION_TIME_REF_PATTERN.matcher(question).find()) {
            return false;
        }
        for (SchemaElement timeDim : uniqueTimeDims.values()) {
            if (matchesElementNameOrAlias(qLower, timeDim)) {
                return false;
            }
        }
        return true;
    }

    private static boolean hasSharedSuffixDimensionAmbiguity(DataSetSchema schema,
            String question) {
        if (schema == null || CollectionUtils.isEmpty(schema.getDimensions())) {
            return false;
        }
        Map<String, Set<String>> suffixToDimNames = new HashMap<>();
        for (SchemaElement dim : schema.getDimensions()) {
            if (dim == null || StringUtils.isBlank(dim.getName())) {
                continue;
            }
            String dimName = dim.getName().trim();
            if (dimName.length() < 3) {
                continue;
            }
            java.util.regex.Matcher matcher = CJK_TWO_CHAR_SUFFIX_PATTERN.matcher(dimName);
            if (matcher.find()) {
                String suffix = matcher.group();
                suffixToDimNames.computeIfAbsent(suffix, k -> new HashSet<>()).add(dimName);
            }
        }
        for (Map.Entry<String, Set<String>> entry : suffixToDimNames.entrySet()) {
            Set<String> dimNames = entry.getValue();
            if (dimNames.size() < 2) {
                continue;
            }
            String suffix = entry.getKey();
            if (!question.contains(suffix)) {
                continue;
            }
            boolean explicitMatch = dimNames.stream().anyMatch(question::contains);
            if (!explicitMatch) {
                return true;
            }
        }
        return false;
    }

    QueryPlanner(Predicate<ParseContext> intentAnalysis, Predicate<ParseContext> decomposition) {
        this(c -> { }, intentAnalysis, c -> false, decomposition);
    }

    QueryPlanner(Consumer<ParseContext> followUpPreparer,
            Predicate<ParseContext> intentAnalysis,
            Predicate<ParseContext> clarification,
            Predicate<ParseContext> decomposition) {
        this.followUpPreparer = followUpPreparer == null ? c -> { } : followUpPreparer;
        this.intentAnalysis = intentAnalysis;
        this.clarification = clarification == null ? c -> false : clarification;
        this.decomposition = decomposition;
    }

    QueryPlan plan(ParseContext context) {
        return PipelineTrace.span("PLANNING", "QueryPlanner", "RULE", () -> doPlan(context));
    }

    private QueryPlan doPlan(ParseContext context) {
        QueryPlan plan = new QueryPlan();
        if (context.isPlanned()) {
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            return plan;
        }
        context.setPlanned(true);
        if (!context.isAgentEnabled() || !context.enableLLM()
                || context.getRequest().isDecompositionChild()
                || context.getRequest().getDataSetId() != null
                || context.getRequest().getSelectedParse() != null) {
            plan.setType(QueryPlan.PlanType.SKIPPED);
            PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
            PipelineTrace.summary("不满足规划条件，已跳过");
            return plan;
        }
        if (context.getAgent() != null) {
            Map<String, ChatApp> config = context.getAgent().getChatAppConfig();
            boolean enabled = config != null && java.util.stream.Stream.of(
                    QueryNLReq.APP_KEY_QUERY_PLANNER, QueryNLReq.APP_KEY_INTENT_ANALYSIS,
                    QueryNLReq.APP_KEY_QUERY_CLARIFICATION, QueryNLReq.APP_KEY_QUERY_DECOMPOSE)
                    .map(config::get)
                    .anyMatch(app -> app != null && app.isEnable());
            if (!enabled) {
                plan.setType(QueryPlan.PlanType.SKIPPED);
                PipelineTrace.status(TraceNode.TraceStatus.SKIPPED);
                PipelineTrace.summary("助理未开启规划/意图/澄清/拆解能力");
                return plan;
            }
        }
        context.setCollectSubQuestions(true);
        try {
            PipelineTrace.span("PLANNING", "ClarificationFollowUp", "RULE",
                    () -> followUpPreparer.accept(context));
            if (PipelineTrace.span("PLANNING", "IntentAnalysis", "RULE",
                    () -> intentAnalysis.test(context))) {
                plan.setIntercepted(true);
                plan.setBlocked(true);
                plan.setType(context.getResponse().getBizStatus()
                        == IntentDecision.BizStatus.NON_DATA_QUERY
                        || context.isRouteToPlainText()
                        ? QueryPlan.PlanType.NON_DATA_QUERY : QueryPlan.PlanType.OUT_OF_SCOPE);
                PipelineTrace.status(TraceNode.TraceStatus.INTERCEPTED);
            } else if (PipelineTrace.span("PLANNING", "QueryClarification", "RULE",
                    () -> clarification.test(context))) {
                plan.setIntercepted(true);
                plan.setBlocked(true);
                plan.setType(QueryPlan.PlanType.CLARIFICATION);
                plan.setClarification(context.getClarificationInfo());
                PipelineTrace.status(TraceNode.TraceStatus.INTERCEPTED);
            } else if (PipelineTrace.span("PLANNING", "QueryDecomposition", "RULE",
                    () -> decomposition.test(context))) {
                if (context.getPlannedSubQuestions() != null) {
                    plan.setType(QueryPlan.PlanType.MULTI_STEP);
                    plan.setSubQuestions(context.getPlannedSubQuestions());
                    plan.setQueryRequest(context.getPlannedQueryRequest());
                } else {
                    plan.setIntercepted(true);
                    plan.setBlocked(true);
                    plan.setType(QueryPlan.PlanType.OUT_OF_SCOPE);
                    PipelineTrace.status(TraceNode.TraceStatus.INTERCEPTED);
                }
            } else {
                plan.setType(context.isSingleStep()
                        ? QueryPlan.PlanType.SINGLE_STEP : QueryPlan.PlanType.FALLBACK);
            }
            plan.setEffectiveQueryText(context.resolveEffectiveQueryText());
            plan.setMatchedSingleParse(context.getDecomposeMatchedParse());
            plan.setNoMatchingDataSet(context.isNoMatchingDataSet());
            plan.setUncertain(context.isPlanUncertain());
            plan.setWarning(context.getDecompositionWarning());
            if (context.getIntentResult() != null) {
                plan.setRequirements(context.getIntentResult().getRequirements());
                plan.setRequirementCoverages(context.getIntentResult().getCoverages());
                plan.setBlocked(plan.isBlocked() || context.getIntentResult().isBlocked());
            }
            IntentDecision.BizStatus detected = context.getResponse().getDetectedBizStatus();
            if (detected == null || detected == IntentDecision.BizStatus.NONE) {
                detected = context.getResponse().getBizStatus();
            }
            if ((detected == null || detected == IntentDecision.BizStatus.NONE)
                    && context.getIntentResult() != null && context.getIntentResult().isBlocked()) {
                detected = context.getIntentResult().getIntent() == IntentDecision.IntentType.NON_DATA_QUERY
                        ? IntentDecision.BizStatus.NON_DATA_QUERY : IntentDecision.BizStatus.OUT_OF_SCOPE;
            }
            plan.setDetectedBizStatus(detected);
            plan.setAgentIntro(context.getResponse().getAgentIntro());
            plan.setDataScopeIntro(context.getResponse().getDataScopeIntro());
            if (plan.getClarification() == null) {
                plan.setClarification(context.getResponse().getClarification());
            }
            PipelineTrace.attr("planType", plan.getType());
            PipelineTrace.attr("detectedBizStatus", detected);
            PipelineTrace.attr("intercepted", plan.isIntercepted());
            PipelineTrace.attr("subQuestionCount", plan.getSubQuestions().size());
            if (StringUtils.isNotBlank(plan.getEffectiveQueryText())) {
                PipelineTrace.attr("effectiveQueryText", plan.getEffectiveQueryText());
            }
            if (CollectionUtils.isNotEmpty(plan.getRequirementCoverages())) {
                PipelineTrace.artifact("逐需求数据集覆盖判定", "json", plan.getRequirementCoverages());
            }
            if (CollectionUtils.isNotEmpty(plan.getSubQuestions())) {
                PipelineTrace.artifact("拆解子问题计划", "json", plan.getSubQuestions());
            }
            PipelineTrace.summary(String.format("type=%s, bizStatus=%s, intercepted=%s, subQuestions=%d",
                    plan.getType(), detected, plan.isIntercepted(), plan.getSubQuestions().size()));
            return plan;
        } finally {
            context.setCollectSubQuestions(false);
        }
    }
}
