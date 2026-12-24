package com.tencent.supersonic.chat.server.parser;

import com.tencent.supersonic.chat.api.pojo.IntentDecision;
import com.tencent.supersonic.chat.api.pojo.response.QueryOverallStatus;
import com.tencent.supersonic.chat.api.pojo.response.QueryResult;
import com.tencent.supersonic.chat.api.pojo.response.RequirementOutcome;
import com.tencent.supersonic.headless.api.pojo.response.QueryState;
import com.tencent.supersonic.headless.api.pojo.response.SubQuestionGroup;
import org.apache.commons.collections.CollectionUtils;
import org.apache.commons.lang3.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Converts atomic requirements, their subquestions and actual branch results into user-facing,
 * requirement-level completion states.
 */
public final class RequirementOutcomeResolver {

    private RequirementOutcomeResolver() {
    }

    /**
     * Build outcomes before execution from routing coverage. SUPPORTED items are expected to be
     * executed; UNSUPPORTED / UNCERTAIN items can never be reported as answered.
     */
    public static List<RequirementOutcome> fromCoverages(
            List<IntentDecision.RequirementCoverage> coverages) {
        return fromCoverages(coverages, null);
    }

    /**
     * Build outcomes for a parse that never reached execution. SUPPORTED requirements carry the
     * original parse error rather than the generic "not executed yet" text, so diagnosing the
     * failure is not lost.
     */
    public static List<RequirementOutcome> fromCoverages(
            List<IntentDecision.RequirementCoverage> coverages, String unexecutedReason) {
        if (CollectionUtils.isEmpty(coverages)) {
            return new ArrayList<>();
        }
        List<RequirementOutcome> outcomes = new ArrayList<>();
        for (IntentDecision.RequirementCoverage coverage : coverages) {
            if (coverage == null) {
                continue;
            }
            RequirementOutcome outcome = new RequirementOutcome();
            outcome.setRequirementId(coverage.getRequirementId());
            outcome.setSource(coverage.getSource());
            outcome.setDescription(coverage.getDescription());
            if (coverage.getState() == IntentDecision.CoverageState.SUPPORTED) {
                outcome.setState(RequirementOutcome.State.UNQUERIED);
                if (StringUtils.isNotBlank(unexecutedReason)) {
                    outcome.setFailureCode("PARSE_FAILED");
                    outcome.setMessage(friendlyExecutionError(unexecutedReason));
                } else {
                    outcome.setFailureCode("NOT_EXECUTED");
                    outcome.setMessage("该需求尚未进入执行阶段。");
                }
            } else {
                outcome.setState(RequirementOutcome.State.UNQUERIED);
                outcome.setFailureCode(coverageFailureCode(coverage));
                outcome.setMessage(coverageFailureMessage(coverage));
            }
            outcomes.add(outcome);
        }
        return outcomes;
    }

    /**
     * Build outcomes for a decomposed execution from persisted groups. Each group was explicitly
     * bound to its original requirement at parse time, so missing branches cannot disappear from
     * the final answer.
     */
    public static List<RequirementOutcome> fromGroups(List<SubQuestionGroup> groups,
            List<QueryResult> branchResults) {
        if (CollectionUtils.isEmpty(groups)) {
            return new ArrayList<>();
        }
        Map<Integer, QueryResult> resultsBySubQuestion = new LinkedHashMap<>();
        if (branchResults != null) {
            for (QueryResult result : branchResults) {
                collectResults(result, resultsBySubQuestion);
            }
            // Some internal/test callers do not populate subQuestionId on branch results. Match
            // those results to groups without a result in stable branch order.
            java.util.Iterator<QueryResult> unkeyedResults = branchResults.stream()
                    .filter(result -> result != null && result.getSubQuestionId() == null)
                    .iterator();
            for (SubQuestionGroup group : groups) {
                if (unkeyedResults.hasNext()
                        && !resultsBySubQuestion.containsKey(group.getSubQuestionId())) {
                    resultsBySubQuestion.put(group.getSubQuestionId(), unkeyedResults.next());
                }
            }
        }
        Map<Integer, List<SubQuestionGroup>> groupsByRequirement = new LinkedHashMap<>();
        for (int i = 0; i < groups.size(); i++) {
            SubQuestionGroup group = groups.get(i);
            Integer requirementId = group.getRequirementId() != null
                    ? group.getRequirementId()
                    : group.getSubQuestionId() != null ? group.getSubQuestionId() : -(i + 1);
            groupsByRequirement.computeIfAbsent(requirementId, ignored -> new ArrayList<>()).add(group);
        }
        List<RequirementOutcome> outcomes = new ArrayList<>();
        for (Map.Entry<Integer, List<SubQuestionGroup>> entry : groupsByRequirement.entrySet()) {
            SubQuestionGroup firstGroup = entry.getValue().get(0);
            List<RequirementOutcome> parts = new ArrayList<>();
            for (SubQuestionGroup group : entry.getValue()) {
                parts.add(outcomeForGroup(group, resultsBySubQuestion.get(group.getSubQuestionId())));
            }
            RequirementOutcome merged = mergeOutcomes(entry.getKey(), firstGroup, parts);
            outcomes.add(merged);
        }
        return outcomes;
    }

    /**
     * Apply a single-query execution result to outcomes created from routing coverage.
     */
    public static void applySingleResult(List<RequirementOutcome> outcomes, QueryResult result) {
        if (CollectionUtils.isEmpty(outcomes)) {
            return;
        }
        boolean success = result != null && result.getQueryState() == QueryState.SUCCESS;
        for (RequirementOutcome outcome : outcomes) {
            if (!"NOT_EXECUTED".equals(outcome.getFailureCode())) {
                continue;
            }
            if (success) {
                outcome.setState(RequirementOutcome.State.ANSWERED);
                outcome.setFailureCode(null);
                outcome.setMessage(null);
                outcome.setDataSetId(result.getChatContext() == null
                        ? null : result.getChatContext().getDataSetId());
            } else if (result != null && result.getQueryState() == QueryState.EMPTY) {
                outcome.setState(RequirementOutcome.State.UNQUERIED);
                outcome.setFailureCode("NO_RESULT");
                outcome.setMessage("该需求未返回查询结果，请重试。");
            } else {
                outcome.setState(RequirementOutcome.State.FAILED);
                outcome.setFailureCode("EXECUTION_FAILED");
                outcome.setMessage(friendlyExecutionError(
                        result == null ? null : result.getErrorMsg()));
            }
        }
    }

    /**
     * Overall status is SUCCESS only when every requirement is ANSWERED and no decomposition
     * completeness warning remains.
     */
    public static QueryOverallStatus overallStatus(List<RequirementOutcome> outcomes,
            QueryResult result, boolean complete) {
        if (CollectionUtils.isNotEmpty(outcomes)) {
            long answered = outcomes.stream()
                    .filter(outcome -> outcome.getState() == RequirementOutcome.State.ANSWERED)
                    .count();
            if (answered == outcomes.size()) {
                return complete ? QueryOverallStatus.SUCCESS : QueryOverallStatus.PARTIAL_SUCCESS;
            }
            return answered > 0 ? QueryOverallStatus.PARTIAL_SUCCESS
                    : QueryOverallStatus.FAILED;
        }
        // Legacy callers without requirement metadata still get an explicit top-level status.
        if (result != null && result.getQueryState() == QueryState.SUCCESS) {
            return complete ? QueryOverallStatus.SUCCESS : QueryOverallStatus.PARTIAL_SUCCESS;
        }
        return QueryOverallStatus.FAILED;
    }

    public static String incompleteWarning(List<RequirementOutcome> outcomes) {
        if (CollectionUtils.isEmpty(outcomes)) {
            return null;
        }
        long answered = outcomes.stream()
                .filter(outcome -> outcome.getState() == RequirementOutcome.State.ANSWERED)
                .count();
        if (answered == outcomes.size()) {
            return null;
        }
        String unfinished = outcomes.stream()
                .filter(outcome -> outcome.getState() != RequirementOutcome.State.ANSWERED)
                .map(outcome -> "「" + label(outcome) + "」（" + outcome.getMessage() + "）")
                .collect(Collectors.joining("；"));
        String summary = answered == 0
                ? "查询未完成：0/" + outcomes.size() + " 项需求已返回结果"
                : "查询部分完成：已完成 " + answered + "/" + outcomes.size() + " 项需求";
        return summary + "。未完成：" + unfinished;
    }

    public static String failureMessage(List<RequirementOutcome> outcomes) {
        if (CollectionUtils.isEmpty(outcomes)) {
            return null;
        }
        String unfinished = outcomes.stream()
                .filter(outcome -> outcome.getState() != RequirementOutcome.State.ANSWERED)
                .map(outcome -> "「" + label(outcome) + "」：" + outcome.getMessage())
                .collect(Collectors.joining("；"));
        return StringUtils.isBlank(unfinished) ? null : "未能完成您的问题：" + unfinished;
    }

    /**
     * Adds requirement-level detail without replacing a more specific parser error with generic
     * "not executed" wording.
     */
    public static String failureMessagePreservingOriginal(List<RequirementOutcome> outcomes,
            String originalError) {
        String detailed = failureMessage(outcomes);
        if (StringUtils.isBlank(detailed)) {
            return originalError;
        }
        if (StringUtils.isBlank(originalError)) {
            return detailed;
        }
        if (detailed.contains(originalError)) {
            return detailed;
        }
        return originalError.contains(detailed) ? originalError : originalError + "\n" + detailed;
    }

    private static RequirementOutcome outcomeForGroup(SubQuestionGroup group,
            QueryResult result) {
        RequirementOutcome outcome = new RequirementOutcome();
        outcome.setRequirementId(group.getRequirementId() != null
                ? group.getRequirementId() : group.getSubQuestionId());
        outcome.setSource(StringUtils.defaultIfBlank(group.getRequirementSource(),
                group.getRewrittenQuestion()));
        outcome.setDescription(StringUtils.defaultIfBlank(group.getRequirementDescription(),
                group.getRequirementSource()));
        outcome.setSubQuestionId(group.getSubQuestionId());
        outcome.setDataSetId(group.getDataSetId());
        boolean attempted = (group.getStatus() == SubQuestionGroup.GroupStatus.SUCCEEDED
                && CollectionUtils.isNotEmpty(group.getCandidateParses()))
                || (group.getStatus() == SubQuestionGroup.GroupStatus.PENDING && result != null
                        && result.getQueryState() != QueryState.EMPTY);
        if (!attempted) {
            outcome.setState(RequirementOutcome.State.UNQUERIED);
            String coverageState = group.getRequirementCoverageState();
            if (IntentDecision.CoverageState.UNSUPPORTED.name().equals(coverageState)) {
                outcome.setFailureCode(evidenceContainsCrossDataSet(group)
                        ? "CROSS_DATASET_UNSUPPORTED" : "OUT_OF_SCOPE");
                outcome.setMessage(StringUtils.defaultIfBlank(group.getErrorMsg(),
                        "当前已授权的数据集不包含该需求所需的数据。"));
                return outcome;
            }
            boolean legacyUncertain = StringUtils.isBlank(coverageState)
                    && StringUtils.isNotBlank(group.getRequirementEvidence());
            if (IntentDecision.CoverageState.UNCERTAIN.name().equals(coverageState)
                    || legacyUncertain) {
                IntentDecision.RequirementCoverage coverage =
                        new IntentDecision.RequirementCoverage();
                coverage.setState(IntentDecision.CoverageState.UNCERTAIN);
                coverage.setEvidence(group.getRequirementEvidence());
                outcome.setFailureCode(coverageFailureCode(coverage));
                // coverage evidence / group error keeps machine codes for trace, while users get
                // the mapped actionable message below.
                outcome.setMessage(coverageFailureMessage(coverage));
                return outcome;
            }
            if (group.getStatus() == SubQuestionGroup.GroupStatus.PENDING) {
                outcome.setFailureCode("WAITING_DEPENDENCY");
                outcome.setMessage("该需求依赖的前序查询未完成，因此尚未执行。");
                return outcome;
            }
            outcome.setFailureCode(group.getStatus() == SubQuestionGroup.GroupStatus.FAILED
                    ? "NO_EXECUTABLE_SQL" : "NOT_EXECUTED");
            outcome.setMessage(friendlyExecutionError(StringUtils.defaultIfBlank(
                    group.getErrorMsg(), result != null ? result.getErrorMsg() : null)));
            return outcome;
        }
        if (result != null) {
            if (result.getQueryState() == QueryState.SUCCESS) {
                outcome.setState(RequirementOutcome.State.ANSWERED);
                return outcome;
            }
            if (result.getQueryState() == QueryState.EMPTY) {
                outcome.setState(RequirementOutcome.State.UNQUERIED);
                outcome.setFailureCode("NO_RESULT");
                outcome.setMessage("该需求未返回查询结果，请稍后重试。");
                return outcome;
            }
            outcome.setState(RequirementOutcome.State.FAILED);
            outcome.setFailureCode("EXECUTION_FAILED");
            outcome.setMessage(friendlyExecutionError(StringUtils.firstNonBlank(
                    result.getErrorMsg(), group.getErrorMsg())));
            return outcome;
        }
        outcome.setState(RequirementOutcome.State.UNQUERIED);
        outcome.setFailureCode("NOT_EXECUTED");
        outcome.setMessage(friendlyExecutionError(StringUtils.defaultIfBlank(
                group.getErrorMsg(), "未生成可执行的查询结果，请重试。")));
        return outcome;
    }

    private static boolean evidenceContainsCrossDataSet(SubQuestionGroup group) {
        return StringUtils.defaultString(group.getRequirementEvidence())
                .contains("跨数据集关联计算");
    }

    private static RequirementOutcome mergeOutcomes(Integer requirementId,
            SubQuestionGroup firstGroup, List<RequirementOutcome> parts) {
        RequirementOutcome merged = new RequirementOutcome();
        merged.setRequirementId(requirementId);
        merged.setSource(StringUtils.defaultIfBlank(firstGroup.getRequirementSource(),
                firstGroup.getRewrittenQuestion()));
        merged.setDescription(StringUtils.defaultIfBlank(firstGroup.getRequirementDescription(),
                firstGroup.getRequirementSource()));
        merged.setSubQuestionId(firstGroup.getSubQuestionId());
        merged.setDataSetId(firstGroup.getDataSetId());
        boolean allAnswered = parts.stream()
                .allMatch(part -> part.getState() == RequirementOutcome.State.ANSWERED);
        if (allAnswered) {
            merged.setState(RequirementOutcome.State.ANSWERED);
            return merged;
        }
        List<RequirementOutcome> unfinished = parts.stream()
                .filter(part -> part.getState() != RequirementOutcome.State.ANSWERED)
                .collect(Collectors.toList());
        boolean anyFailed = unfinished.stream()
                .anyMatch(part -> part.getState() == RequirementOutcome.State.FAILED);
        RequirementOutcome representative = anyFailed
                ? parts.stream()
                        .filter(part -> part.getState() == RequirementOutcome.State.FAILED)
                        .findFirst().orElse(unfinished.get(0))
                : unfinished.get(0);
        merged.setState(anyFailed ? RequirementOutcome.State.FAILED
                : RequirementOutcome.State.UNQUERIED);
        merged.setFailureCode(representative.getFailureCode());
        merged.setSubQuestionId(representative.getSubQuestionId());
        merged.setDataSetId(representative.getDataSetId());
        merged.setMessage(unfinished.stream().map(RequirementOutcome::getMessage)
                .filter(StringUtils::isNotBlank).distinct().collect(Collectors.joining("；")));
        return merged;
    }

    private static void collectResults(QueryResult result,
            Map<Integer, QueryResult> resultsBySubQuestion) {
        if (result == null) {
            return;
        }
        if (result.getSubQuestionId() != null) {
            resultsBySubQuestion.putIfAbsent(result.getSubQuestionId(), result);
        }
        if (CollectionUtils.isNotEmpty(result.getRelatedResults())) {
            for (QueryResult related : result.getRelatedResults()) {
                collectResults(related, resultsBySubQuestion);
            }
        }
    }

    private static String coverageFailureCode(IntentDecision.RequirementCoverage coverage) {
        String evidence = StringUtils.defaultString(coverage.getEvidence());
        for (String code : new String[]{"INVALID_JSON", "OUTPUT_SCHEMA_INVALID",
                "EMPTY_RESPONSE", "AUTHORIZATION_FILTERED", "UNRESOLVED_CANDIDATES",
                "MODEL_CALL_FAILED"}) {
            if (evidence.contains(code)) {
                return code;
            }
        }
        if (coverage.getState() == IntentDecision.CoverageState.UNSUPPORTED) {
            return evidence.contains("跨数据集关联计算")
                    ? "CROSS_DATASET_UNSUPPORTED" : "OUT_OF_SCOPE";
        }
        if (coverage.isFallback() || evidence.contains("fallback") || evidence.contains("兜底")) {
            return "FALLBACK_CANDIDATE";
        }
        if (evidence.contains("分数低于阈值")) {
            return "LOW_SCORE";
        }
        return "COVERAGE_UNCERTAIN";
    }

    private static String coverageFailureMessage(IntentDecision.RequirementCoverage coverage) {
        String evidence = StringUtils.defaultString(coverage.getEvidence());
        if (evidence.contains("INVALID_JSON")) {
            return "数据集路由输出解析失败，系统已自动重试但仍未恢复。请稍后重试，或补充希望查询的数据集名称。";
        }
        if (evidence.contains("OUTPUT_SCHEMA_INVALID")) {
            return "数据集路由输出结构不符合要求，系统已自动重试但仍未恢复。请稍后重试，或补充希望查询的数据集名称。";
        }
        if (evidence.contains("EMPTY_RESPONSE")) {
            return "数据集路由未返回内容，系统已自动重试仍失败。请稍后重试。";
        }
        if (evidence.contains("AUTHORIZATION_FILTERED")) {
            return "候选数据集不在当前助手的数据访问范围内，已在路由中被授权范围过滤。"
                    + "请确认数据授权，或改用当前助手可查询的数据集后重试。";
        }
        if (evidence.contains("UNRESOLVED_CANDIDATES")) {
            return "数据集路由返回的候选无法匹配到当前可用的数据集。请补充指标或数据集名称后重试。";
        }
        if (evidence.contains("MODEL_CALL_FAILED")) {
            return "数据集路由模型调用失败，未能确认该需求的数据范围。请稍后重试。";
        }
        if (evidence.contains("跨数据集关联计算")) {
            return "该需求需要跨数据集关联计算，当前无法直接执行。可拆成各数据集可独立查询的问题。";
        }
        if (coverage.getState() == IntentDecision.CoverageState.UNSUPPORTED) {
            return "当前已授权的数据集不包含该需求所需的数据，无法查询该部分。";
        }
        if (coverage.isFallback() || evidence.contains("fallback") || evidence.contains("兜底")) {
            return "没有找到有明确依据的数据集，系统不会用兜底数据集冒充该需求的结果。请补充指标或数据集名称后重试。";
        }
        if (evidence.contains("分数低于阈值")) {
            return "候选数据集与该需求的匹配度不足，无法确认可以回答。请补充指标、维度或限定数据集名称后重试。";
        }
        return StringUtils.isNotBlank(evidence)
                ? evidence + "。请补充问题范围或稍后重试。"
                : "无法确认当前数据集是否覆盖该需求，请补充问题范围后重试。";
    }

    private static String friendlyExecutionError(String error) {
        String message = StringUtils.defaultString(error).trim();
        if (StringUtils.isBlank(message)) {
            return "该需求查询失败，请稍后重试。";
        }
        if (message.contains("Subquestion parsing failed")) {
            return "该需求的语义 SQL 解析未成功，未进入查询执行。可尝试简化描述或稍后重试。";
        }
        if (message.contains("No executable parse candidates")) {
            return "该需求未生成可执行的语义 SQL，尚未查询。可尝试简化描述或稍后重试。";
        }
        if (message.contains("Subquestion execution failed")
                || message.contains("processing failed")
                || message.contains("could not be scheduled")
                || message.contains("processing interrupted")
                || message.contains("returned no result")) {
            return "该需求查询执行失败，请稍后重试。";
        }
        if (message.contains("Stored parse candidates are unavailable")) {
            return "该需求保存的解析候选不可用，请重新发起查询。";
        }
        if (message.contains("Upstream subquestion has no parse candidate")) {
            return "该需求依赖的前序问题未完成，因此未执行。请先解决前序问题。";
        }
        if (message.contains("Dependent subquestion metadata was not available")) {
            return "依赖子问题信息不完整，该需求尚未执行。请重新发起查询。";
        }
        // Chinese error messages from lower layers are already user-facing; keep them as-is.
        return message;
    }

    private static String label(RequirementOutcome outcome) {
        return StringUtils.defaultIfBlank(outcome.getSource(),
                StringUtils.defaultIfBlank(outcome.getDescription(),
                        "需求 " + StringUtils.defaultString(
                                String.valueOf(outcome.getRequirementId()))));
    }
}
