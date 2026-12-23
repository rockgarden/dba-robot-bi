package com.tencent.supersonic.chat.api.pojo.response;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.google.common.collect.Lists;
import com.tencent.supersonic.chat.api.pojo.IntentDecision;
import com.tencent.supersonic.headless.api.pojo.CrossDataSetSynthesisSpec;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.common.pojo.Text2SQLExemplar;
import com.tencent.supersonic.headless.api.pojo.SemanticParseInfo;
import com.tencent.supersonic.headless.api.pojo.response.SubQuestionGroup;
import com.tencent.supersonic.headless.api.pojo.response.ParseResp;
import com.tencent.supersonic.headless.api.pojo.response.ParseTimeCostResp;
import lombok.Data;
import org.apache.commons.lang3.StringUtils;

import java.util.List;

@Data
public class ChatParseResp {

    private Long queryId;
    private ParseResp.ParseState state = ParseResp.ParseState.PENDING;
    private String errorMsg;
    private List<SemanticParseInfo> selectedParses = Lists.newArrayList();
    private List<DataSetSchema> similarDataSets;
    private ParseTimeCostResp parseTimeCost = new ParseTimeCostResp();
    private List<Text2SQLExemplar> usedExemplars;
    private List<SemanticParseInfo> allParses = Lists.newArrayList();
    private List<SubQuestionGroup> subQuestionGroups = Lists.newArrayList();
    private String decompositionStatus;
    private String decompositionWarning;
    private boolean decompositionUncertain;
    /** 业务拒答/提示状态（对外生效态）：NONE / NON_DATA_QUERY / OUT_OF_SCOPE / PARTIAL / NEED_CLARIFICATION */
    private IntentDecision.BizStatus bizStatus = IntentDecision.BizStatus.NONE;
    /** 意图分析原始判定结论（不因旁路或 SMALL_TALK 路由被覆写为 NONE） */
    private IntentDecision.BizStatus detectedBizStatus = IntentDecision.BizStatus.NONE;
    /** 是否实际触发了前置拦截短路（主动拒答或主动澄清追问） */
    private boolean shortCircuited;
    /** 非数据查询拒答时的 Agent 自我简介 */
    private String agentIntro;
    /** 超出数据范围拒答时的数据范围简介 */
    private String dataScopeIntro;
    /** 主动发起语义歧义澄清时的追问与候选项（仅主动拦截追问时非空） */
    private IntentDecision.ClarificationInfo clarification;
    /** 逐需求覆盖判定明细 */
    private List<IntentDecision.RequirementCoverage> requirementCoverages = Lists.newArrayList();
    /** 跨数据集联邦联算计划（仅多数据集关联计算时非空） */
    private CrossDataSetSynthesisSpec crossDataSetSynthesisSpec;
    public ChatParseResp(Long queryId) {
        this.queryId = queryId;
    }

    /** 统一判定当前解析响应是否属于前置拦截短路（优先认显式 shortCircuited，兼容直接设置 bizStatus 的调用方）。 */
    @JsonIgnore
    public boolean isShortCircuit() {
        if (shortCircuited) {
            return true;
        }
        return bizStatus == IntentDecision.BizStatus.NON_DATA_QUERY
                || bizStatus == IntentDecision.BizStatus.OUT_OF_SCOPE
                || (bizStatus == IntentDecision.BizStatus.NEED_CLARIFICATION
                        && clarification != null
                        && StringUtils.isNotBlank(clarification.getQuestion()));
    }

}
