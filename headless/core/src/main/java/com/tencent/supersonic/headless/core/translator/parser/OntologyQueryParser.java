package com.tencent.supersonic.headless.core.translator.parser;

import com.tencent.supersonic.common.trace.PipelineTrace;
import com.tencent.supersonic.common.trace.TraceNode;
import com.tencent.supersonic.common.util.ContextUtils;
import com.tencent.supersonic.headless.api.pojo.response.QueryState;
import com.tencent.supersonic.headless.core.pojo.Ontology;
import com.tencent.supersonic.headless.core.pojo.QueryStatement;
import com.tencent.supersonic.headless.core.translator.TranslatorConfig;
import com.tencent.supersonic.headless.core.translator.parser.calcite.MultiFactQueryPlanner;
import com.tencent.supersonic.headless.core.translator.parser.calcite.MultiFactSqlRewriter;
import com.tencent.supersonic.headless.core.translator.parser.calcite.ParentGrainFanOutRewriter;
import com.tencent.supersonic.headless.core.translator.parser.calcite.S2CalciteSchema;
import com.tencent.supersonic.headless.core.translator.parser.calcite.SqlBuilder;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Objects;

/**
 * This parser generates inner sql statement for the ontology query, which would be selected by the
 * parsed sql query.
 */
@Component("OntologyQueryParser")
@Slf4j
public class OntologyQueryParser implements QueryParser {

    private final MultiFactSqlRewriter multiFactSqlRewriter = new MultiFactSqlRewriter();
    private final ParentGrainFanOutRewriter parentGrainFanOutRewriter =
            new ParentGrainFanOutRewriter();

    @Override
    public boolean accept(QueryStatement queryStatement) {
        return Objects.nonNull(queryStatement.getOntologyQuery());
    }

    @Override
    public void parse(QueryStatement queryStatement) throws Exception {
        Ontology ontology = queryStatement.getOntology();
        log.info("666666-------ontology: {}", ontology);
        S2CalciteSchema semanticSchema = S2CalciteSchema.builder()
                .schemaKey("DATASET_" + queryStatement.getDataSetId()).ontology(ontology)
                .runtimeOptions(RuntimeOptions.builder().minMaxTime(queryStatement.getMinMaxTime())
                        .enableOptimize(queryStatement.getEnableOptimize()).build())
                .build();
        log.info("777777-------semanticSchema: {}", semanticSchema);
        SqlBuilder sqlBuilder = new SqlBuilder(semanticSchema);

        if (isMultiFactSplitEnabled()) {
            MultiFactSqlRewriter.RewriteResult rewriteResult =
                    multiFactSqlRewriter.tryRewrite(queryStatement, sqlBuilder);
            MultiFactQueryPlanner.DecisionStatus splitStatus =
                    rewriteResult == null ? null : rewriteResult.getStatus();
            if (splitStatus == MultiFactQueryPlanner.DecisionStatus.UNSPLITTABLE_CROSS_FACT_AGG) {
                PipelineTrace.status(TraceNode.TraceStatus.FAILED);
                PipelineTrace.attr("multiFactSplitStatus", splitStatus.name());
                PipelineTrace.attr("multiFactReason", rewriteResult.getReason());
                PipelineTrace.summary("多事实表不可拆分跨表聚合拦截: "
                        + StringUtils.defaultString(rewriteResult.getReason()));
                queryStatement.setErrMsg(
                        "多事实表查询包含不可拆分的跨表行级聚合表达式，无法避免多对多膨胀: "
                                + rewriteResult.getReason());
                queryStatement.setStatus(QueryState.INVALID);
                return;
            }
            if (splitStatus == MultiFactQueryPlanner.DecisionStatus.SPLITTABLE
                    && StringUtils.isNotBlank(rewriteResult.getSql())) {
                PipelineTrace.attr("multiFactRewritten", true);
                PipelineTrace.attr("multiFactSplitStatus", splitStatus.name());
                if (StringUtils.isNotBlank(rewriteResult.getReason())) {
                    PipelineTrace.attr("multiFactReason", rewriteResult.getReason());
                }
                PipelineTrace.summary("已触发多事实表分治聚合 (Split-Aggregate-Join)");
                PipelineTrace.sql("多事实表分治聚合 SQL", rewriteResult.getSql());
                queryStatement.setMultiFactRewritten(true);
                queryStatement.getOntologyQuery().setSql(rewriteResult.getSql());
                if (queryStatement.getSqlQuery() != null) {
                    queryStatement.getSqlQuery().setSimplifiedSql(rewriteResult.getSql());
                }
                return;
            }
            if (splitStatus == MultiFactQueryPlanner.DecisionStatus.SKIPPED_UNSAFE) {
                String riskWarning = "Multi-fact split skipped: "
                        + StringUtils.defaultString(rewriteResult.getReason());
                queryStatement.setFanOutRiskWarning(riskWarning);
                PipelineTrace.attr("multiFactSplitStatus", splitStatus.name());
                PipelineTrace.attr("fanOutRiskWarning", riskWarning);
                if (StringUtils.isNotBlank(rewriteResult.getReason())) {
                    PipelineTrace.attr("multiFactReason", rewriteResult.getReason());
                }
                PipelineTrace.summary("多事实表分治跳过（回退传统翻译）: "
                        + StringUtils.defaultString(rewriteResult.getReason()));
            }
        }

        if (isParentGrainFanOutGuardEnabled()) {
            ParentGrainFanOutRewriter.RewriteResult fanOutResult =
                    parentGrainFanOutRewriter.tryRewrite(queryStatement, sqlBuilder);
            ParentGrainFanOutRewriter.Status fanOutStatus =
                    fanOutResult == null ? null : fanOutResult.getStatus();
            if (fanOutStatus == ParentGrainFanOutRewriter.Status.REWRITTEN
                    && StringUtils.isNotBlank(fanOutResult.getSql())) {
                PipelineTrace.attr("multiFactRewritten", true);
                PipelineTrace.attr("parentGrainFanOutStatus", fanOutStatus.name());
                if (StringUtils.isNotBlank(fanOutResult.getReason())) {
                    PipelineTrace.attr("parentGrainFanOutReason", fanOutResult.getReason());
                }
                PipelineTrace.summary("已触发 1:N 父粒度半连接防扇出重写");
                PipelineTrace.sql("父粒度半连接 SQL", fanOutResult.getSql());
                queryStatement.setMultiFactRewritten(true);
                queryStatement.getOntologyQuery().setSql(fanOutResult.getSql());
                if (queryStatement.getSqlQuery() != null) {
                    queryStatement.getSqlQuery().setSimplifiedSql(fanOutResult.getSql());
                }
                return;
            }
            if (fanOutStatus == ParentGrainFanOutRewriter.Status.SKIPPED_UNSAFE) {
                if (isUnsafeCrossFactGroupByBlockEnabled()) {
                    List<String> peerFacts = parentGrainFanOutRewriter
                            .detectPeerFactChasmTrapModels(queryStatement,
                                    fanOutResult.getParentModel(), fanOutResult.getUnsafeModels());
                    if (!peerFacts.isEmpty()) {
                        String errMsg = "单指标事实表 [" + fanOutResult.getParentModel()
                                + "] 与对等事实表 " + peerFacts
                                + " 存在跨事实表维度多对多扇出膨胀风险，已拦截执行";
                        PipelineTrace.status(TraceNode.TraceStatus.FAILED);
                        PipelineTrace.attr("parentGrainFanOutStatus", "BLOCKED_PEER_FACT_CHASM");
                        PipelineTrace.attr("peerFactModels", peerFacts);
                        PipelineTrace.summary(errMsg);
                        queryStatement.setErrMsg(errMsg);
                        queryStatement.setStatus(QueryState.INVALID);
                        return;
                    }
                }
                PipelineTrace.attr("parentGrainFanOutStatus", fanOutStatus.name());
                if (StringUtils.isNotBlank(fanOutResult.getReason())) {
                    PipelineTrace.attr("parentGrainFanOutReason", fanOutResult.getReason());
                }
                if (fanOutResult.getUnsafeModels() != null
                        && !fanOutResult.getUnsafeModels().isEmpty()) {
                    String riskWarning = "1:N/N:M fan-out guard skipped for ["
                            + fanOutResult.getParentModel() + "] with unsafe models "
                            + fanOutResult.getUnsafeModels() + ": "
                            + StringUtils.defaultString(fanOutResult.getReason());
                    queryStatement.setFanOutRiskWarning(riskWarning);
                    PipelineTrace.attr("fanOutRiskWarning", riskWarning);
                }
                PipelineTrace.summary("父粒度 1:N 防扇出跳过（回退传统翻译）: "
                        + StringUtils.defaultString(fanOutResult.getReason()));
            }
        }

        String sql = sqlBuilder.buildOntologySql(queryStatement);
        queryStatement.getOntologyQuery().setSql(sql);
    }

    private boolean isMultiFactSplitEnabled() {
        return isTranslatorFlagEnabled(TranslatorConfig.MULTI_FACT_SPLIT_ENABLE);
    }

    private boolean isParentGrainFanOutGuardEnabled() {
        return isTranslatorFlagEnabled(TranslatorConfig.PARENT_GRAIN_FANOUT_GUARD_ENABLE);
    }

    private boolean isUnsafeCrossFactGroupByBlockEnabled() {
        return isTranslatorFlagEnabled(TranslatorConfig.UNSAFE_CROSS_FACT_GROUPBY_BLOCK_ENABLE);
    }

    private boolean isTranslatorFlagEnabled(com.tencent.supersonic.common.pojo.Parameter parameter) {
        try {
            TranslatorConfig config = ContextUtils.getBean(TranslatorConfig.class);
            if (config != null) {
                String value = config.getParameterValue(parameter);
                if (StringUtils.isNotBlank(value)) {
                    return Boolean.parseBoolean(value.trim());
                }
            }
        } catch (Exception e) {
            log.debug("TranslatorConfig unavailable when checking {}, default true",
                    parameter.getName());
        }
        return true;
    }

}
