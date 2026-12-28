package com.tencent.supersonic.chat.server.processor.parse;

import com.tencent.supersonic.chat.api.pojo.IntentDecision;
import com.tencent.supersonic.chat.api.pojo.request.ChatParseReq;
import com.tencent.supersonic.chat.api.pojo.response.ChatParseResp;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.pojo.ParseContext;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.prompt.PromptRegistry;
import com.tencent.supersonic.common.util.ChatAppManager;
import org.junit.jupiter.api.Test;

import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ErrorMsgRewriteProcessorTest {

    private ParseContext buildContext(IntentDecision.BizStatus bizStatus, String errorMsg,
            boolean rewriteEnabled) {
        ChatParseResp resp = new ChatParseResp(1L);
        resp.setBizStatus(bizStatus);
        resp.setErrorMsg(errorMsg);
        ParseContext context = new ParseContext(
                ChatParseReq.builder().queryId(1L).queryText("How many taxis are in Hangzhou?")
                        .build(), resp);
        Agent agent = new Agent();
        agent.setChatAppConfig(Collections.singletonMap(ErrorMsgRewriteProcessor.APP_KEY,
                ChatApp.builder().enable(rewriteEnabled).build()));
        context.setAgent(agent);
        return context;
    }

    @Test
    void skipsRewritingForNonDataQueryAndOutOfScopeRejections() {
        ErrorMsgRewriteProcessor processor = new ErrorMsgRewriteProcessor();
        assertFalse(processor.accept(buildContext(IntentDecision.BizStatus.OUT_OF_SCOPE,
                "未找到与问题相关的数据集，已超出本助手的数据查询范围。", true)));
        assertFalse(processor.accept(buildContext(IntentDecision.BizStatus.NON_DATA_QUERY,
                "非数据查询", true)));
    }

    @Test
    void acceptsNormalFailureWhenRewriteAppEnabledAndRegistersAntiHallucinationPrompt() {
        ErrorMsgRewriteProcessor processor = new ErrorMsgRewriteProcessor();
        assertTrue(processor.accept(buildContext(IntentDecision.BizStatus.NONE,
                "SQL parse failed", true)));
        assertFalse(processor.accept(buildContext(IntentDecision.BizStatus.NONE,
                "SQL parse failed", false)));
        String prompt = ChatAppManager.getApp(ErrorMsgRewriteProcessor.APP_KEY)
                .map(ChatApp::getPrompt).orElse("");
        // 注册的即注册表当前生效模板（default 档案，6fab6dcbc 起为中文）——防内联写死/空模板回归。
        // 反幻觉红线按档案语言断言：default 中文=规则 2「严禁编造…」、en-us 保留英文原文
        // "NEVER invent dataset"（原断言只认英文句，default 中文化后本测试长期红而不察）。
        assertEquals(PromptRegistry.getInstance()
                .getTemplate(ErrorMsgRewriteProcessor.APP_KEY), prompt);
        assertTrue(prompt.contains("严禁编造"));
        assertTrue(PromptRegistry.getInstance()
                .getTemplate(ErrorMsgRewriteProcessor.APP_KEY, "en-us")
                .contains("NEVER invent dataset"));
    }

    @Test
    void skipsRewritingOnlyWhenDeterministicFailureMessageWasPreserved() {
        ErrorMsgRewriteProcessor processor = new ErrorMsgRewriteProcessor();
        ParseContext normalFailure = buildContext(IntentDecision.BizStatus.NONE,
                "SQL parse failed", true);
        assertTrue(processor.accept(normalFailure));

        ParseContext validationFailure = buildContext(IntentDecision.BizStatus.NONE,
                "已识别到可查询的数据，但多步骤查询计划未通过一致性校验。", true);
        validationFailure.setSkipErrorRewrite(true);
        assertFalse(processor.accept(validationFailure));
    }
}
