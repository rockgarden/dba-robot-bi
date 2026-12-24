package com.tencent.supersonic.chat.server.service;

import com.tencent.supersonic.chat.api.pojo.response.QueryDebugTraceResp;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.agent.VisualConfig;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatDebugTraceDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatQueryDO;
import com.tencent.supersonic.chat.server.persistence.mapper.ChatDebugTraceMapper;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.trace.TraceNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class DebugTraceServiceTest {

    @Mock
    private ChatDebugTraceMapper chatDebugTraceMapper;
    @Mock
    private ChatManageService chatManageService;
    @Mock
    private AgentVersionPermissionService agentVersionPermissionService;

    @InjectMocks
    private DebugTraceService debugTraceService;

    private ChatQueryDO queryDO;

    @BeforeEach
    void setUp() {
        queryDO = new ChatQueryDO();
        queryDO.setQuestionId(100L);
        queryDO.setAgentId(7);
        queryDO.setUserName("alice");
        queryDO.setQueryText("sales last month");
    }

    @Test
    void ownerAndAdminCanReadWhileStrangerIsForbidden() {
        when(chatManageService.getChatQueryDO(100L)).thenReturn(queryDO);
        when(chatDebugTraceMapper.selectList(any())).thenReturn(List.of());

        User owner = new User(1L, "alice", "Alice", "", 0, null);
        QueryDebugTraceResp resp = debugTraceService.getDebugTrace(100L, owner);
        assertEquals(100L, resp.getQueryId());
        assertEquals("EMPTY", resp.getStatus());

        User superAdmin = new User(2L, "root", "Root", "", 1, null);
        assertDoesNotThrow(() -> debugTraceService.getDebugTrace(100L, superAdmin));

        User stranger = new User(3L, "bob", "Bob", "", 0, null);
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "forbidden"))
                .when(agentVersionPermissionService).requireAdmin(7, stranger);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> debugTraceService.getDebugTrace(100L, stranger));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
    }

    @Test
    void fallsBackToMemoryCacheWhenDbInsertThrows() {
        when(chatManageService.getChatQueryDO(100L)).thenReturn(queryDO);
        when(chatDebugTraceMapper.insert(any(ChatDebugTraceDO.class)))
                .thenThrow(new RuntimeException("Table does not exist"));
        when(chatDebugTraceMapper.selectList(any()))
                .thenThrow(new RuntimeException("Table does not exist"));

        TraceNode parseRoot = TraceNode.builder()
                .id("phase-parse")
                .stage("PARSE")
                .name("问答解析")
                .kind("PHASE")
                .status(TraceNode.TraceStatus.SUCCESS)
                .costMs(120L)
                .build();
        debugTraceService.savePhase(100L, "PARSE", parseRoot);

        User owner = new User(1L, "alice", "Alice", "", 0, null);
        QueryDebugTraceResp resp = debugTraceService.getDebugTrace(100L, owner);
        assertEquals(1, resp.getPhases().size());
        assertEquals(120L, resp.getTotalCostMs());
        assertEquals("SUCCESS", resp.getStatus());
    }

    @Test
    void trimsLlmPayloadsWhenExceedingSizeLimit() {
        TraceNode root = TraceNode.builder()
                .id("p1")
                .stage("PARSE")
                .name("parse")
                .status(TraceNode.TraceStatus.SUCCESS)
                .artifacts(new ArrayList<>(List.of(TraceNode.TraceArtifact.builder()
                        .title("Prompt")
                        .type("llm_io")
                        .data("x".repeat(DebugTraceService.MAX_TRACE_JSON_CHARS + 1000))
                        .build())))
                .build();

        String serialized = debugTraceService.serializeWithSizeLimit(root);
        assertTrue(serialized.length() < DebugTraceService.MAX_TRACE_JSON_CHARS);
        assertTrue(serialized.contains("omitted due to trace size limit"));
    }

    @Test
    void agentDebugEnabledFollowsUnifiedPrecedence() {
        Agent agent = new Agent();
        assertTrue(agent.isDebugEnabled());

        agent.setToolConfig("{\"debugMode\":false}");
        assertFalse(agent.isDebugEnabled());

        VisualConfig vc = new VisualConfig();
        vc.setShowDebugInfo(true);
        agent.setVisualConfig(vc);
        assertTrue(agent.isDebugEnabled());

        vc.setEnableSimpleMode(true);
        assertFalse(agent.isDebugEnabled());
    }

    @Test
    void overallStatusReflectsLatestPhaseRootsRatherThanRecoveredChildFailure() {
        when(chatManageService.getChatQueryDO(100L)).thenReturn(queryDO);

        TraceNode failedChild = TraceNode.builder()
                .id("n1")
                .stage("EXECUTING")
                .name("JdbcExecutor")
                .kind("SPI")
                .status(TraceNode.TraceStatus.FAILED)
                .costMs(30L)
                .build();
        TraceNode healedExecutePhase = TraceNode.builder()
                .id("phase-execute-1")
                .stage("EXECUTE")
                .name("查询执行")
                .kind("PHASE")
                .status(TraceNode.TraceStatus.SUCCESS)
                .costMs(180L)
                .children(new ArrayList<>(List.of(failedChild)))
                .build();

        ChatDebugTraceDO row = new ChatDebugTraceDO();
        row.setQuestionId(100L);
        row.setPhase("EXECUTE");
        row.setTraceJson(com.tencent.supersonic.common.util.JsonUtil.toString(healedExecutePhase));
        when(chatDebugTraceMapper.selectList(any())).thenReturn(List.of(row));

        User owner = new User(1L, "alice", "Alice", "", 0, null);
        QueryDebugTraceResp resp = debugTraceService.getDebugTrace(100L, owner);
        assertEquals("SUCCESS", resp.getStatus());

        // Earlier failed EXECUTE overridden by later successful EXECUTE (e.g. candidate switch)
        TraceNode failedExecute = TraceNode.builder()
                .id("phase-execute-0")
                .stage("EXECUTE")
                .name("查询执行")
                .kind("PHASE")
                .status(TraceNode.TraceStatus.FAILED)
                .costMs(50L)
                .build();
        ChatDebugTraceDO failedRow = new ChatDebugTraceDO();
        failedRow.setQuestionId(100L);
        failedRow.setPhase("EXECUTE");
        failedRow.setTraceJson(com.tencent.supersonic.common.util.JsonUtil.toString(failedExecute));
        when(chatDebugTraceMapper.selectList(any())).thenReturn(List.of(failedRow, row));

        QueryDebugTraceResp retriedResp = debugTraceService.getDebugTrace(100L, owner);
        assertEquals("SUCCESS", retriedResp.getStatus());
        assertEquals(180L, retriedResp.getTotalCostMs());
    }

    @Test
    void overallStatusDoesNotReportSuccessForPartialDecomposition() {
        when(chatManageService.getChatQueryDO(100L)).thenReturn(queryDO);
        TraceNode partialExecutePhase = TraceNode.builder()
                .id("phase-execute-partial")
                .stage("EXECUTE")
                .name("查询执行")
                .kind("PHASE")
                .status(TraceNode.TraceStatus.SUCCESS)
                .attrs(Map.of("decompositionStatus", "PARTIAL"))
                .costMs(180L)
                .build();
        ChatDebugTraceDO row = new ChatDebugTraceDO();
        row.setQuestionId(100L);
        row.setPhase("EXECUTE");
        row.setTraceJson(com.tencent.supersonic.common.util.JsonUtil.toString(partialExecutePhase));
        when(chatDebugTraceMapper.selectList(any())).thenReturn(List.of(row));

        QueryDebugTraceResp resp = debugTraceService.getDebugTrace(100L,
                new User(1L, "alice", "Alice", "", 0, null));

        assertEquals("PARTIAL", resp.getStatus());
    }

    @Test
    void overallStatusAttrMarksPartialSuccessEvenWithoutDecompositionStatus() {
        when(chatManageService.getChatQueryDO(100L)).thenReturn(queryDO);
        TraceNode partialExecutePhase = TraceNode.builder()
                .id("phase-execute-overall-partial")
                .stage("EXECUTE_DECOMPOSED")
                .name("多数据集拆解执行")
                .kind("PHASE")
                .status(TraceNode.TraceStatus.SUCCESS)
                .attrs(Map.of(
                        "overallStatus", "PARTIAL_SUCCESS",
                        "requirementOutcomeStates", "#1=ANSWERED, #2=UNQUERIED(INVALID_JSON)"))
                .costMs(180L)
                .build();
        ChatDebugTraceDO row = new ChatDebugTraceDO();
        row.setQuestionId(100L);
        row.setPhase("EXECUTE_DECOMPOSED");
        row.setTraceJson(com.tencent.supersonic.common.util.JsonUtil.toString(partialExecutePhase));
        when(chatDebugTraceMapper.selectList(any())).thenReturn(List.of(row));

        QueryDebugTraceResp resp = debugTraceService.getDebugTrace(100L,
                new User(1L, "alice", "Alice", "", 0, null));

        assertEquals("PARTIAL", resp.getStatus());
    }

    @Test
    void loadPhasesSortsMergedCacheAndDbChronologicallySoLatestStageWins() {
        when(chatManageService.getChatQueryDO(100L)).thenReturn(queryDO);

        // Earlier EXECUTE #1 (FAILED, t=2000) fell back to memory cache
        when(chatDebugTraceMapper.insert(any(ChatDebugTraceDO.class)))
                .thenThrow(new RuntimeException("Transient DB error"));
        TraceNode earlierFailedExec = TraceNode.builder()
                .id("phase-execute-2000-1")
                .stage("EXECUTE")
                .name("查询执行")
                .kind("PHASE")
                .status(TraceNode.TraceStatus.FAILED)
                .startTime(2000L)
                .costMs(50L)
                .build();
        debugTraceService.savePhase(100L, "EXECUTE", earlierFailedExec);

        // PARSE (t=1000) and later EXECUTE #2 (SUCCESS, t=3000) are stored in DB
        TraceNode parseRoot = TraceNode.builder()
                .id("phase-parse-1000-1")
                .stage("PARSE")
                .name("问答解析")
                .kind("PHASE")
                .status(TraceNode.TraceStatus.SUCCESS)
                .startTime(1000L)
                .costMs(100L)
                .build();
        TraceNode laterSuccessExec = TraceNode.builder()
                .id("phase-execute-3000-2")
                .stage("EXECUTE")
                .name("查询执行")
                .kind("PHASE")
                .status(TraceNode.TraceStatus.SUCCESS)
                .startTime(3000L)
                .costMs(120L)
                .build();
        ChatDebugTraceDO parseRow = new ChatDebugTraceDO();
        parseRow.setQuestionId(100L);
        parseRow.setPhase("PARSE");
        parseRow.setTraceJson(com.tencent.supersonic.common.util.JsonUtil.toString(parseRoot));
        ChatDebugTraceDO execRow = new ChatDebugTraceDO();
        execRow.setQuestionId(100L);
        execRow.setPhase("EXECUTE");
        execRow.setTraceJson(com.tencent.supersonic.common.util.JsonUtil.toString(laterSuccessExec));
        when(chatDebugTraceMapper.selectList(any())).thenReturn(List.of(parseRow, execRow));

        User owner = new User(1L, "alice", "Alice", "", 0, null);
        QueryDebugTraceResp resp = debugTraceService.getDebugTrace(100L, owner);
        assertEquals(3, resp.getPhases().size());
        assertEquals(1000L, resp.getPhases().get(0).getStartTime());
        assertEquals(2000L, resp.getPhases().get(1).getStartTime());
        assertEquals(3000L, resp.getPhases().get(2).getStartTime());
        assertEquals("SUCCESS", resp.getStatus());
        assertEquals(220L, resp.getTotalCostMs());
    }

    @Test
    void loadPhasesMergesFallbackCacheWithDbRows() {
        when(chatManageService.getChatQueryDO(100L)).thenReturn(queryDO);

        TraceNode parseRoot = TraceNode.builder()
                .id("phase-parse-1")
                .stage("PARSE")
                .name("问答解析")
                .kind("PHASE")
                .status(TraceNode.TraceStatus.SUCCESS)
                .startTime(1000L)
                .costMs(100L)
                .build();
        ChatDebugTraceDO dbRow = new ChatDebugTraceDO();
        dbRow.setQuestionId(100L);
        dbRow.setPhase("PARSE");
        dbRow.setTraceJson(com.tencent.supersonic.common.util.JsonUtil.toString(parseRoot));

        // EXECUTE insert fails transiently -> saved to fallbackCache
        when(chatDebugTraceMapper.insert(any(ChatDebugTraceDO.class)))
                .thenThrow(new RuntimeException("Transient DB error"));
        TraceNode execRoot = TraceNode.builder()
                .id("phase-execute-2")
                .stage("EXECUTE")
                .name("查询执行")
                .kind("PHASE")
                .status(TraceNode.TraceStatus.SUCCESS)
                .startTime(1200L)
                .costMs(200L)
                .build();
        debugTraceService.savePhase(100L, "EXECUTE", execRoot);

        when(chatDebugTraceMapper.selectList(any())).thenReturn(List.of(dbRow));

        User owner = new User(1L, "alice", "Alice", "", 0, null);
        QueryDebugTraceResp resp = debugTraceService.getDebugTrace(100L, owner);
        assertEquals(2, resp.getPhases().size());
        assertEquals(300L, resp.getTotalCostMs());
        assertEquals("SUCCESS", resp.getStatus());
    }
}
