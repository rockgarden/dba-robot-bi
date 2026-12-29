package com.tencent.supersonic.chat.server.service.impl;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.tencent.supersonic.chat.api.pojo.enums.MemoryReviewResult;
import com.tencent.supersonic.chat.api.pojo.enums.MemoryStatus;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryDeleteReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryUpdateReq;
import com.tencent.supersonic.chat.api.pojo.request.PageMemoryReq;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatMemoryDO;
import com.tencent.supersonic.chat.server.persistence.mapper.ChatMemoryMapper;
import com.tencent.supersonic.chat.server.persistence.repository.ChatMemoryRepository;
import com.tencent.supersonic.chat.server.pojo.ChatMemory;
import com.tencent.supersonic.common.config.EmbeddingConfig;
import com.github.pagehelper.PageInfo;
import com.tencent.supersonic.common.pojo.Text2SQLExemplar;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.service.ExemplarService;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MemoryServiceImplTest {

    private MemoryServiceImpl memoryService;
    private ChatMemoryRepository chatMemoryRepository;
    private ChatMemoryMapper chatMemoryMapper;
    private ExemplarService exemplarService;
    private EmbeddingConfig embeddingConfig;

    @BeforeAll
    static void initTableInfo() {
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), ""), ChatMemoryDO.class);
    }

    @BeforeEach
    void setUp() {
        memoryService = new MemoryServiceImpl();
        chatMemoryRepository = mock(ChatMemoryRepository.class);
        chatMemoryMapper = mock(ChatMemoryMapper.class);
        exemplarService = mock(ExemplarService.class);
        embeddingConfig = mock(EmbeddingConfig.class);

        ReflectionTestUtils.setField(memoryService, "chatMemoryRepository", chatMemoryRepository);
        ReflectionTestUtils.setField(memoryService, "chatMemoryMapper", chatMemoryMapper);
        ReflectionTestUtils.setField(memoryService, "exemplarService", exemplarService);
        ReflectionTestUtils.setField(memoryService, "embeddingConfig", embeddingConfig);
        when(embeddingConfig.getMemoryCollectionName(1)).thenReturn("agent_1");
    }

    @Test
    void updateMemoryEnablingWithoutSqlAndSchemaPreservesExistingVectorMetadata() {
        ChatMemoryDO existing = ChatMemoryDO.builder()
                .id(10L)
                .agentId(1)
                .question("昨天总销售额")
                .sideInfo("CurrentDate=[2026-12-08]")
                .dbSchema("Table=[销售表], Metrics=[<销售额>]")
                .s2sql("SELECT SUM(销售额) FROM 销售表")
                .status(MemoryStatus.PENDING.name())
                .build();
        when(chatMemoryRepository.getMemory(10L)).thenReturn(existing);

        // Mirrors MemoryReviewTask / updateFeedback: s2sql and dbSchema are null
        ChatMemoryUpdateReq req = ChatMemoryUpdateReq.builder()
                .id(10L)
                .status(MemoryStatus.ENABLED)
                .llmReviewRet(MemoryReviewResult.POSITIVE)
                .llmReviewCmt("SQL正确")
                .build();

        memoryService.updateMemory(req, User.getDefaultUser());

        ArgumentCaptor<Text2SQLExemplar> exemplarCaptor =
                ArgumentCaptor.forClass(Text2SQLExemplar.class);
        verify(exemplarService).storeExemplar(eq("agent_1"), exemplarCaptor.capture());
        Text2SQLExemplar stored = exemplarCaptor.getValue();
        assertEquals("昨天总销售额", stored.getQuestion());
        assertEquals("Table=[销售表], Metrics=[<销售额>]", stored.getDbSchema());
        assertEquals("SELECT SUM(销售额) FROM 销售表", stored.getSql());
        assertEquals("CurrentDate=[2026-12-08]", stored.getSideInfo());
    }

    @Test
    void updateMemoryEnablingWithExplicitSqlAndSchemaUsesUpdatedValues() {
        ChatMemoryDO existing = ChatMemoryDO.builder()
                .id(11L)
                .agentId(1)
                .question("昨天总销售额")
                .dbSchema("Table=[旧表]")
                .s2sql("SELECT 1")
                .status(MemoryStatus.PENDING.name())
                .build();
        when(chatMemoryRepository.getMemory(11L)).thenReturn(existing);

        ChatMemoryUpdateReq req = ChatMemoryUpdateReq.builder()
                .id(11L)
                .status(MemoryStatus.ENABLED)
                .dbSchema("Table=[新表]")
                .s2sql("SELECT SUM(销售额) FROM 新表")
                .build();

        memoryService.updateMemory(req, User.getDefaultUser());

        ArgumentCaptor<Text2SQLExemplar> exemplarCaptor =
                ArgumentCaptor.forClass(Text2SQLExemplar.class);
        verify(exemplarService).storeExemplar(eq("agent_1"), exemplarCaptor.capture());
        Text2SQLExemplar stored = exemplarCaptor.getValue();
        assertEquals("Table=[新表]", stored.getDbSchema());
        assertEquals("SELECT SUM(销售额) FROM 新表", stored.getSql());
    }

    @Test
    void updateMemoryDisablingPreviouslyEnabledRemovesFromVectorStore() {
        ChatMemoryDO existing = ChatMemoryDO.builder()
                .id(12L)
                .agentId(1)
                .question("昨天总销售额")
                .dbSchema("Table=[销售表]")
                .s2sql("SELECT SUM(销售额) FROM 销售表")
                .status(MemoryStatus.ENABLED.name())
                .build();
        when(chatMemoryRepository.getMemory(12L)).thenReturn(existing);

        ChatMemoryUpdateReq req = ChatMemoryUpdateReq.builder()
                .id(12L)
                .status(MemoryStatus.DISABLED)
                .build();

        memoryService.updateMemory(req, User.getDefaultUser());

        verify(exemplarService).removeExemplar(eq("agent_1"), any(Text2SQLExemplar.class));
        verify(exemplarService, never()).storeExemplar(any(), any());
    }

    @Test
    void createMemorySkipsDuplicateUnreviewedPendingQuestion() {
        ChatMemoryDO existingPending = ChatMemoryDO.builder()
                .id(20L).agentId(1).question("昨天总销售额")
                .status(MemoryStatus.PENDING.name()).build();
        when(chatMemoryRepository.getMemories(any(QueryWrapper.class)))
                .thenReturn(Collections.emptyList())
                .thenReturn(List.of(existingPending));

        memoryService.createMemory(ChatMemory.builder()
                .agentId(1)
                .question("昨天总销售额")
                .status(MemoryStatus.PENDING)
                .s2sql("SELECT SUM(销售额) FROM 销售表")
                .build());

        verify(chatMemoryRepository, never()).createMemory(any());
    }

    @Test
    void batchDeleteWithoutIdsAndAgentIdThrowsInvalidArgument() {
        ChatMemoryDeleteReq req = ChatMemoryDeleteReq.builder().build();
        org.junit.jupiter.api.Assertions.assertThrows(
                com.tencent.supersonic.common.pojo.exception.InvalidArgumentException.class,
                () -> memoryService.batchDelete(req, User.getDefaultUser()));
        // 拒绝路径不得触碰任何数据
        verify(chatMemoryRepository, never()).getMemories(any());
    }

    @Test
    void pageMemoriesInjectsVisibleAgentIdsForNonAdmin() {
        com.tencent.supersonic.chat.server.agent.Agent visible =
                new com.tencent.supersonic.chat.server.agent.Agent();
        visible.setId(7);
        com.tencent.supersonic.chat.server.service.AgentService agentService =
                mock(com.tencent.supersonic.chat.server.service.AgentService.class);
        org.mockito.Mockito.when(agentService.getAgents(any(), any()))
                .thenReturn(List.of(visible));
        ReflectionTestUtils.setField(memoryService, "agentService", agentService);

        ChatMemoryDO row = ChatMemoryDO.builder()
                .id(30L).agentId(7).question("q").status(MemoryStatus.PENDING.name()).build();
        when(chatMemoryRepository.getMemories(any(QueryWrapper.class))).thenReturn(List.of(row));

        PageMemoryReq req = new PageMemoryReq();
        req.setCurrent(1);
        req.setPageSize(10);
        req.setChatMemoryFilter(new com.tencent.supersonic.chat.api.pojo.request.ChatMemoryFilter());
        User jack = new User(2L, "jack", "jack", "j@email", 0, null);
        PageInfo<ChatMemory> page = memoryService.pageMemories(req, jack);

        ArgumentCaptor<QueryWrapper<ChatMemoryDO>> query =
                ArgumentCaptor.forClass(QueryWrapper.class);
        verify(chatMemoryRepository).getMemories(query.capture());
        // 可见 agent 集注入查询条件（IN 过滤而非事后裁剪，保证分页正确）
        org.junit.jupiter.api.Assertions.assertTrue(
                query.getValue().getSqlSegment().contains("agent_id IN"));
    }

    @Test
    void pageMemoriesWithNoVisibleAgentReturnsEmptyPageWithoutQuery() {
        com.tencent.supersonic.chat.server.service.AgentService agentService =
                mock(com.tencent.supersonic.chat.server.service.AgentService.class);
        org.mockito.Mockito.when(agentService.getAgents(any(), any()))
                .thenReturn(Collections.emptyList());
        ReflectionTestUtils.setField(memoryService, "agentService", agentService);

        PageMemoryReq req = new PageMemoryReq();
        req.setCurrent(1);
        req.setPageSize(10);
        req.setChatMemoryFilter(new com.tencent.supersonic.chat.api.pojo.request.ChatMemoryFilter());
        User jack = new User(2L, "jack", "jack", "j@email", 0, null);
        PageInfo<ChatMemory> page = memoryService.pageMemories(req, jack);

        org.junit.jupiter.api.Assertions.assertTrue(page.getList().isEmpty());
        verify(chatMemoryRepository, never()).getMemories(any());
    }

    @Test
    void pageMemoriesForSuperAdminSkipsVisibilityFilter() {
        PageMemoryReq req = new PageMemoryReq();
        req.setCurrent(1);
        req.setPageSize(10);
        req.setChatMemoryFilter(new com.tencent.supersonic.chat.api.pojo.request.ChatMemoryFilter());
        when(chatMemoryRepository.getMemories(any(QueryWrapper.class)))
                .thenReturn(Collections.emptyList());

        memoryService.pageMemories(req, User.getDefaultUser());

        ArgumentCaptor<QueryWrapper<ChatMemoryDO>> query =
                ArgumentCaptor.forClass(QueryWrapper.class);
        verify(chatMemoryRepository).getMemories(query.capture());
        // superAdmin 不过滤：SQL 片段不含 agent_id IN
        org.junit.jupiter.api.Assertions.assertFalse(
                query.getValue().getSqlSegment().contains("agent_id IN"));
    }

    @Test
    void getStatusCountsEnforcesAgentVisibilityForNonAdmin() {
        com.tencent.supersonic.chat.server.agent.Agent visible =
                new com.tencent.supersonic.chat.server.agent.Agent();
        visible.setId(7);
        com.tencent.supersonic.chat.server.service.AgentService agentService =
                mock(com.tencent.supersonic.chat.server.service.AgentService.class);
        when(agentService.getAgents(any(), any())).thenReturn(List.of(visible));
        ReflectionTestUtils.setField(memoryService, "agentService", agentService);

        User jack = new User(2L, "jack", "jack", "j@email", 0, null);
        // 不可见私有助理 99 → 直接返回全 0 且不查库
        com.tencent.supersonic.chat.api.pojo.response.MemoryStatusCountResp hidden =
                memoryService.getStatusCounts(99, jack);
        assertEquals(0, hidden.getTotal());
        assertEquals(0, hidden.getPending());
        assertEquals(0, hidden.getEnabled());
        assertEquals(0, hidden.getDisabled());
        verify(chatMemoryMapper, never()).selectList(any());

        // 可见助理 7 → 正常聚合统计
        ChatMemoryDO r1 = ChatMemoryDO.builder().status(" PENDING ").build();
        ChatMemoryDO r2 = ChatMemoryDO.builder().status("ENABLED").build();
        ChatMemoryDO r3 = ChatMemoryDO.builder().status("DISABLED").build();
        when(chatMemoryMapper.selectList(any())).thenReturn(List.of(r1, r2, r3));

        com.tencent.supersonic.chat.api.pojo.response.MemoryStatusCountResp visibleCounts =
                memoryService.getStatusCounts(7, jack);
        assertEquals(3, visibleCounts.getTotal());
        assertEquals(1, visibleCounts.getPending());
        assertEquals(1, visibleCounts.getEnabled());
        assertEquals(1, visibleCounts.getDisabled());
    }

    @Test
    void batchUpdateStatusSyncsVectorStoreOnEnableAndDisable() {
        ChatMemoryDO m1 = ChatMemoryDO.builder()
                .id(101L).agentId(1).question("问题A").dbSchema("Table=[A]").s2sql("SELECT 1")
                .status(MemoryStatus.PENDING.name()).build();
        ChatMemoryDO m2 = ChatMemoryDO.builder()
                .id(102L).agentId(1).question("问题B").dbSchema("Table=[B]").s2sql("SELECT 2")
                .status(MemoryStatus.ENABLED.name()).build();
        when(chatMemoryRepository.getMemory(101L)).thenReturn(m1);
        when(chatMemoryRepository.getMemory(102L)).thenReturn(m2);

        com.tencent.supersonic.chat.api.pojo.request.ChatMemoryBatchStatusReq enableReq =
                com.tencent.supersonic.chat.api.pojo.request.ChatMemoryBatchStatusReq.builder()
                        .agentId(1).ids(List.of(101L)).status(MemoryStatus.ENABLED).build();
        int enabledCount = memoryService.batchUpdateStatus(enableReq, User.getDefaultUser());
        assertEquals(1, enabledCount);
        verify(exemplarService).storeExemplar(eq("agent_1"), any(Text2SQLExemplar.class));

        com.tencent.supersonic.chat.api.pojo.request.ChatMemoryBatchStatusReq disableReq =
                com.tencent.supersonic.chat.api.pojo.request.ChatMemoryBatchStatusReq.builder()
                        .agentId(1).ids(List.of(102L)).status(MemoryStatus.DISABLED).build();
        int disabledCount = memoryService.batchUpdateStatus(disableReq, User.getDefaultUser());
        assertEquals(1, disabledCount);
        verify(exemplarService).removeExemplar(eq("agent_1"), any(Text2SQLExemplar.class));
    }
}
