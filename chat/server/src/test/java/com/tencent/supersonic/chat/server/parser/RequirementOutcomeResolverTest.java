package com.tencent.supersonic.chat.server.parser;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.tencent.supersonic.chat.api.pojo.IntentDecision;
import com.tencent.supersonic.chat.api.pojo.response.QueryOverallStatus;
import com.tencent.supersonic.chat.api.pojo.response.QueryResult;
import com.tencent.supersonic.chat.api.pojo.response.RequirementOutcome;
import com.tencent.supersonic.headless.api.pojo.response.QueryState;
import com.tencent.supersonic.headless.api.pojo.SemanticParseInfo;
import com.tencent.supersonic.headless.api.pojo.response.SubQuestionGroup;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

class RequirementOutcomeResolverTest {

    @Test
    void successRequiresEveryRequirementToBeAnswered() {
        IntentDecision.RequirementCoverage supported =
                coverage(1, "利润最高品牌", IntentDecision.CoverageState.SUPPORTED, "匹配成功");
        List<RequirementOutcome> outcomes =
                RequirementOutcomeResolver.fromCoverages(Collections.singletonList(supported));
        QueryResult result = new QueryResult();
        result.setQueryState(QueryState.SUCCESS);

        RequirementOutcomeResolver.applySingleResult(outcomes, result);

        assertEquals(RequirementOutcome.State.ANSWERED, outcomes.get(0).getState());
        assertNull(outcomes.get(0).getFailureCode());
        assertEquals(QueryOverallStatus.SUCCESS, RequirementOutcomeResolver.overallStatus(
                outcomes, result, true));
        assertNull(RequirementOutcomeResolver.incompleteWarning(outcomes));
    }

    @Test
    void threeAnsweredRequirementsProduceSuccessWithoutIncompleteWarning() {
        SubQuestionGroup profit = group(1, 1, "利润最高的品牌top 3", 2L,
                IntentDecision.CoverageState.SUPPORTED, "匹配成功");
        SubQuestionGroup singers = group(2, 2, "统计歌手数据集的歌手数量", 3L,
                IntentDecision.CoverageState.SUPPORTED, "匹配成功");
        SubQuestionGroup departments = group(3, 3, "访问过超音数的部门有哪些", 1L,
                IntentDecision.CoverageState.SUPPORTED, "匹配成功");

        List<RequirementOutcome> outcomes = RequirementOutcomeResolver.fromGroups(
                Arrays.asList(profit, singers, departments),
                Arrays.asList(branch(1, QueryState.SUCCESS), branch(2, QueryState.SUCCESS),
                        branch(3, QueryState.SUCCESS)));

        assertEquals(3, outcomes.size());
        assertTrue(outcomes.stream()
                .allMatch(outcome -> outcome.getState() == RequirementOutcome.State.ANSWERED));
        assertEquals(Arrays.asList(1, 2, 3), outcomes.stream()
                .map(outcome -> outcome.getRequirementId())
                .collect(java.util.stream.Collectors.toList()));
        assertEquals(QueryOverallStatus.SUCCESS, RequirementOutcomeResolver.overallStatus(
                outcomes, branch(1, QueryState.SUCCESS), true));
        assertNull(RequirementOutcomeResolver.incompleteWarning(outcomes));
    }

    @Test
    void invalidJsonLeavesOnlyItsOwnRequirementUnqueriedAndExplainsWhy() {
        IntentDecision.RequirementCoverage supported =
                coverage(1, "利润最高品牌", IntentDecision.CoverageState.SUPPORTED, "匹配成功");
        IntentDecision.RequirementCoverage invalidJson = coverage(2, "歌手数量",
                IntentDecision.CoverageState.UNCERTAIN,
                "数据集路由失败（INVALID_JSON：模型输出不是合法 JSON），无法确认覆盖");
        List<RequirementOutcome> outcomes = RequirementOutcomeResolver.fromCoverages(
                Arrays.asList(supported, invalidJson));
        QueryResult result = new QueryResult();
        result.setQueryState(QueryState.SUCCESS);

        RequirementOutcomeResolver.applySingleResult(outcomes, result);

        assertEquals(RequirementOutcome.State.ANSWERED, outcomes.get(0).getState());
        assertEquals(RequirementOutcome.State.UNQUERIED, outcomes.get(1).getState());
        assertEquals("INVALID_JSON", outcomes.get(1).getFailureCode());
        assertTrue(outcomes.get(1).getMessage().contains("解析失败"));
        assertTrue(outcomes.get(1).getMessage().contains("重试"));
        assertEquals(QueryOverallStatus.PARTIAL_SUCCESS,
                RequirementOutcomeResolver.overallStatus(outcomes, result, true));
        String warning = RequirementOutcomeResolver.incompleteWarning(outcomes);
        assertNotNull(warning);
        assertTrue(warning.contains("已完成 1/2 项"));
        assertTrue(warning.contains("歌手数量"));
        assertTrue(warning.contains("INVALID_JSON") || warning.contains("解析失败"));
        assertTrue(RequirementOutcomeResolver.failureMessage(outcomes).contains("歌手数量"));
    }

    @Test
    void groupsPreserveAnsweredFailedAndUnqueriedStatesSeparately() {
        SubQuestionGroup answered = group(1, 1, "利润最高品牌", 2L,
                IntentDecision.CoverageState.SUPPORTED, "匹配成功");
        SubQuestionGroup unqueried = group(2, 2, "歌手数量", null,
                IntentDecision.CoverageState.UNCERTAIN,
                "数据集路由失败（INVALID_JSON：模型输出不是合法 JSON），无法确认覆盖");
        unqueried.setErrorMsg("数据集路由失败（INVALID_JSON：模型输出不是合法 JSON），无法确认覆盖");
        SubQuestionGroup failed = group(3, 3, "访问部门", 1L,
                IntentDecision.CoverageState.SUPPORTED, "匹配成功");
        failed.setStatus(SubQuestionGroup.GroupStatus.SUCCEEDED);
        failed.setCandidateParses(Collections.singletonList(new SemanticParseInfo()));
        QueryResult first = branch(1, QueryState.SUCCESS);
        QueryResult third = branch(3, QueryState.SEARCH_EXCEPTION);
        third.setErrorMsg("执行引擎连接超时");

        List<RequirementOutcome> outcomes =
                RequirementOutcomeResolver.fromGroups(Arrays.asList(answered, unqueried, failed),
                        Arrays.asList(first, third));

        assertEquals(RequirementOutcome.State.ANSWERED, outcomes.get(0).getState());
        assertEquals(RequirementOutcome.State.UNQUERIED, outcomes.get(1).getState());
        assertEquals("INVALID_JSON", outcomes.get(1).getFailureCode());
        assertTrue(outcomes.get(1).getMessage().contains("数据集路由输出解析失败"));
        assertTrue(outcomes.get(1).getMessage().contains("重试"));
        assertEquals(RequirementOutcome.State.FAILED, outcomes.get(2).getState());
        assertEquals("EXECUTION_FAILED", outcomes.get(2).getFailureCode());
        assertTrue(outcomes.get(2).getMessage().contains("执行引擎连接超时"));
        assertEquals(QueryOverallStatus.PARTIAL_SUCCESS,
                RequirementOutcomeResolver.overallStatus(outcomes, first, false));
    }

    @Test
    void supportedPendingAndFailedGroupsKeepTheirOwnExecutionReasons() {
        SubQuestionGroup pending = group(1, 1, "等待依赖", 1L,
                IntentDecision.CoverageState.SUPPORTED, "候选数据集满足需求（score=95）");
        pending.setStatus(SubQuestionGroup.GroupStatus.PENDING);
        pending.setCandidateParses(Collections.emptyList());

        SubQuestionGroup failed = group(2, 2, "语义解析失败", 1L,
                IntentDecision.CoverageState.SUPPORTED, "候选数据集满足需求（score=95）");
        failed.setStatus(SubQuestionGroup.GroupStatus.FAILED);
        failed.setCandidateParses(Collections.emptyList());
        failed.setErrorMsg("上游语义解析失败：生成的 SQL 缺少必要字段");

        List<RequirementOutcome> outcomes =
                RequirementOutcomeResolver.fromGroups(Arrays.asList(pending, failed),
                        Collections.emptyList());

        assertEquals(RequirementOutcome.State.UNQUERIED, outcomes.get(0).getState());
        assertEquals("WAITING_DEPENDENCY", outcomes.get(0).getFailureCode());
        assertTrue(outcomes.get(0).getMessage().contains("依赖的前序查询"));
        assertEquals(RequirementOutcome.State.UNQUERIED, outcomes.get(1).getState());
        assertEquals("NO_EXECUTABLE_SQL", outcomes.get(1).getFailureCode());
        assertTrue(outcomes.get(1).getMessage().contains("上游语义解析失败"));
        assertFalse(outcomes.get(1).getMessage().contains("无法确认覆盖"));
    }

    @Test
    void mergedFailureUsesTheFailedPartsCodeAndSubQuestion() {
        SubQuestionGroup unqueried = group(1, 1, "同一需求", null,
                IntentDecision.CoverageState.UNCERTAIN,
                "数据集路由失败（INVALID_JSON：模型输出不是合法 JSON），无法确认覆盖");
        SubQuestionGroup failed = group(2, 1, "同一需求", 1L,
                IntentDecision.CoverageState.SUPPORTED, "候选数据集满足需求");
        QueryResult failedResult = branch(2, QueryState.SEARCH_EXCEPTION);
        failedResult.setErrorMsg("执行引擎连接超时");

        List<RequirementOutcome> outcomes = RequirementOutcomeResolver.fromGroups(
                Arrays.asList(unqueried, failed), Collections.singletonList(failedResult));

        assertEquals(1, outcomes.size());
        RequirementOutcome merged = outcomes.get(0);
        assertEquals(RequirementOutcome.State.FAILED, merged.getState());
        assertEquals("EXECUTION_FAILED", merged.getFailureCode());
        assertEquals(2, merged.getSubQuestionId());
        assertEquals(1L, merged.getDataSetId());
        assertTrue(merged.getMessage().contains("数据集路由输出解析失败"));
        assertTrue(merged.getMessage().contains("执行引擎连接超时"));
    }

    @Test
    void noAnsweredRequirementIsFailedRatherThanPartialOrSuccess() {
        SubQuestionGroup unsupported = group(1, 1, "用户留存率", null,
                IntentDecision.CoverageState.UNSUPPORTED, "数据集召回无任何匹配结果");
        unsupported.setErrorMsg("超出数据范围：当前助手的数据集中未找到与该需求相关的数据。");
        List<RequirementOutcome> outcomes = RequirementOutcomeResolver.fromGroups(
                Collections.singletonList(unsupported), Collections.emptyList());

        assertEquals(RequirementOutcome.State.UNQUERIED, outcomes.get(0).getState());
        assertEquals("OUT_OF_SCOPE", outcomes.get(0).getFailureCode());
        assertEquals(QueryOverallStatus.FAILED,
                RequirementOutcomeResolver.overallStatus(outcomes, null, false));
        String warning = RequirementOutcomeResolver.incompleteWarning(outcomes);
        assertTrue(warning.startsWith("查询未完成："));
        assertFalse(warning.contains("查询部分完成"));
    }

    @Test
    void parseFailurePreservesOriginalReasonAndExplainsEachAffectedRequirement() {
        IntentDecision.RequirementCoverage supported =
                coverage(1, "访问部门", IntentDecision.CoverageState.SUPPORTED, "匹配成功");
        String originalError = "无法在子问题中安全应用筛选条件";
        List<RequirementOutcome> outcomes = RequirementOutcomeResolver.fromCoverages(
                Collections.singletonList(supported), originalError);

        assertEquals(RequirementOutcome.State.UNQUERIED, outcomes.get(0).getState());
        assertEquals("PARSE_FAILED", outcomes.get(0).getFailureCode());
        assertEquals(originalError, outcomes.get(0).getMessage());
        String combined = RequirementOutcomeResolver
                .failureMessagePreservingOriginal(outcomes, originalError);
        assertTrue(combined.contains(originalError));
        assertTrue(combined.contains("访问部门"));
        assertFalse(combined.contains("尚未进入执行阶段"));
    }

    @Test
    void routingFailureCodesStayIndependent() {
        assertEquals("OUTPUT_SCHEMA_INVALID", RequirementOutcomeResolver.fromCoverages(
                Collections.singletonList(coverage(1, "a",
                        IntentDecision.CoverageState.UNCERTAIN,
                        "数据集路由失败（OUTPUT_SCHEMA_INVALID：结构错误）")))
                .get(0).getFailureCode());
        assertEquals("EMPTY_RESPONSE", RequirementOutcomeResolver.fromCoverages(
                Collections.singletonList(coverage(1, "a",
                        IntentDecision.CoverageState.UNCERTAIN,
                        "数据集路由失败（EMPTY_RESPONSE：模型返回空响应）")))
                .get(0).getFailureCode());
        assertEquals("MODEL_CALL_FAILED", RequirementOutcomeResolver.fromCoverages(
                Collections.singletonList(coverage(1, "a",
                        IntentDecision.CoverageState.UNCERTAIN,
                        "数据集路由失败（MODEL_CALL_FAILED：模型调用失败）")))
                .get(0).getFailureCode());
        assertEquals("UNRESOLVED_CANDIDATES", RequirementOutcomeResolver.fromCoverages(
                Collections.singletonList(coverage(1, "a",
                        IntentDecision.CoverageState.UNCERTAIN,
                        "数据集路由失败（UNRESOLVED_CANDIDATES：候选数据集无法解析）")))
                .get(0).getFailureCode());
        IntentDecision.RequirementCoverage authorizationFiltered = coverage(1, "a",
                IntentDecision.CoverageState.UNCERTAIN,
                "数据集路由失败（AUTHORIZATION_FILTERED：候选数据集均不在当前助手的数据授权范围内），无法确认覆盖");
        RequirementOutcome filteredOutcome = RequirementOutcomeResolver
                .fromCoverages(Collections.singletonList(authorizationFiltered)).get(0);
        assertEquals("AUTHORIZATION_FILTERED", filteredOutcome.getFailureCode());
        assertTrue(filteredOutcome.getMessage().contains("数据访问范围"));
        assertFalse(filteredOutcome.getMessage().contains("补充指标或数据集名称"));
        IntentDecision.RequirementCoverage fallback = coverage(1, "a",
                IntentDecision.CoverageState.UNCERTAIN, "包含代码层兜底候选（fallback）");
        fallback.setFallback(true);
        assertEquals("FALLBACK_CANDIDATE", RequirementOutcomeResolver.fromCoverages(
                Collections.singletonList(fallback)).get(0).getFailureCode());
        assertEquals("LOW_SCORE", RequirementOutcomeResolver.fromCoverages(
                Collections.singletonList(coverage(1, "a",
                        IntentDecision.CoverageState.UNCERTAIN, "候选分数低于阈值，无法确认覆盖")))
                .get(0).getFailureCode());
        assertEquals("OUT_OF_SCOPE", RequirementOutcomeResolver.fromCoverages(
                Collections.singletonList(coverage(1, "a",
                        IntentDecision.CoverageState.UNSUPPORTED,
                        "数据集召回无任何匹配结果，判定为数据范围外")))
                .get(0).getFailureCode());
    }

    @Test
    void unresolvedSqlIsReportedAsFailedInsteadOfSuccessful() {
        IntentDecision.RequirementCoverage supported =
                coverage(1, "访问部门", IntentDecision.CoverageState.SUPPORTED, "匹配成功");
        List<RequirementOutcome> outcomes =
                RequirementOutcomeResolver.fromCoverages(Collections.singletonList(supported));
        QueryResult result = new QueryResult();
        result.setQueryState(QueryState.INVALID);
        result.setErrorMsg("No executable parse candidates");

        RequirementOutcomeResolver.applySingleResult(outcomes, result);

        assertEquals(RequirementOutcome.State.FAILED, outcomes.get(0).getState());
        assertEquals(QueryOverallStatus.FAILED,
                RequirementOutcomeResolver.overallStatus(outcomes, result, true));
    }

    private static IntentDecision.RequirementCoverage coverage(int id, String source,
            IntentDecision.CoverageState state, String evidence) {
        IntentDecision.RequirementCoverage coverage =
                new IntentDecision.RequirementCoverage();
        coverage.setRequirementId(id);
        coverage.setSource(source);
        coverage.setDescription(source);
        coverage.setState(state);
        coverage.setEvidence(evidence);
        return coverage;
    }

    private static SubQuestionGroup group(int subQuestionId, int requirementId,
            String source, Long dataSetId, IntentDecision.CoverageState state,
            String evidence) {
        SubQuestionGroup group = new SubQuestionGroup();
        group.setSubQuestionId(subQuestionId);
        group.setRequirementId(requirementId);
        group.setRequirementSource(source);
        group.setRequirementDescription(source);
        group.setRequirementCoverageState(state.name());
        group.setRequirementEvidence(evidence);
        group.setRewrittenQuestion(source);
        group.setDataSetId(dataSetId);
        group.setStatus(dataSetId == null
                ? SubQuestionGroup.GroupStatus.FAILED
                : SubQuestionGroup.GroupStatus.SUCCEEDED);
        if (dataSetId != null) {
            group.setCandidateParses(Collections.singletonList(new SemanticParseInfo()));
        }
        return group;
    }

    private static QueryResult branch(int subQuestionId, QueryState state) {
        QueryResult result = new QueryResult();
        result.setSubQuestionId(subQuestionId);
        result.setQueryState(state);
        return result;
    }
}
