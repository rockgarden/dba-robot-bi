package com.tencent.supersonic.chat.server.service.impl;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.agent.VisualConfig;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentMemoryCountDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentVersionDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatAppConfigDO;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentDOMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentVersionMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.ChatAppConfigMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.ChatMemoryMapper;
import com.tencent.supersonic.chat.server.pojo.AgentVersionSnapshot;
import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.enums.AuthType;
import com.tencent.supersonic.common.service.ChatModelService;
import com.tencent.supersonic.common.util.JsonUtil;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

public class AgentServiceImplTest {

    @Test
    public void convertUsesEmbeddedConfigWhenNoActiveVersionExists() throws Exception {
        ChatAppConfigMapper configMapper = Mockito.mock(ChatAppConfigMapper.class);
        when(configMapper.selectList(any())).thenReturn(Collections.emptyList());
        AgentServiceImpl service = newService(configMapper, null);

        Agent agent = convert(service, "embedded");

        ChatApp config = agent.getChatAppConfig().get("S2SQL_PARSER");
        assertEquals("embedded", config.getPrompt());
        assertEquals(Integer.valueOf(1), config.getChatModelId());
    }

    @Test
    public void convertOverlaysActiveChatAppVersionWhenLegacyFallbackUsed() throws Exception {
        ChatAppConfigDO active = new ChatAppConfigDO();
        active.setAppKey("S2SQL_PARSER");
        active.setStatus("active");
        active.setVersion(2);
        active.setPrompt("published");
        active.setChatModelId(22L);
        active.setEnable(false);
        ChatAppConfigMapper configMapper = Mockito.mock(ChatAppConfigMapper.class);
        when(configMapper.selectList(any())).thenReturn(List.of(active));
        AgentServiceImpl service = newService(configMapper, null);

        Agent agent = convert(service, "embedded");

        ChatApp config = agent.getChatAppConfig().get("S2SQL_PARSER");
        assertEquals("published", config.getPrompt());
        assertEquals(Integer.valueOf(22), config.getChatModelId());
        assertEquals(Integer.valueOf(2), config.getVersion());
        assertEquals("active", config.getStatus());
        assertFalse(config.isEnable());
        ArgumentCaptor<Wrapper<ChatAppConfigDO>> query =
                ArgumentCaptor.forClass(Wrapper.class);
        verify(configMapper).selectList(query.capture());
        assertTrue(query.getValue().getSqlSegment().contains("status"));
    }

    @Test
    public void convertUsesConsolidatedActiveAgentVersionSnapshot() throws Exception {
        AgentVersionSnapshot snapshot = new AgentVersionSnapshot();
        snapshot.setPromptProfile("en-us");
        snapshot.setToolConfig("{\"tools\":[{\"id\":\"t1\",\"type\":\"DATASET\"}]}");
        snapshot.setChatAppConfig(Map.of("S2SQL_PARSER", ChatApp.builder()
                .enable(true).chatModelId(22).prompt("v4 prompt").temperature(0.4)
                .selfConsistencyNumber(3).build()));

        AgentVersionDO activeVersion = new AgentVersionDO();
        activeVersion.setAgentId(7L);
        activeVersion.setVersion(4);
        activeVersion.setStatus("active");
        activeVersion.setSnapshot(JsonUtil.toString(snapshot));

        AgentVersionMapper versionMapper = Mockito.mock(AgentVersionMapper.class);
        when(versionMapper.selectOne(any())).thenReturn(activeVersion);

        ChatModelConfig sharedModelConfig = ChatModelConfig.builder().temperature(0.0).build();
        ChatModel chatModel = new ChatModel();
        chatModel.setId(22);
        chatModel.setConfig(sharedModelConfig);
        ChatModelService chatModelService = Mockito.mock(ChatModelService.class);
        when(chatModelService.getChatModel(22)).thenReturn(chatModel);

        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), versionMapper);
        setField(service, "chatModelService", chatModelService);

        Agent agent = convert(service, "embedded");

        assertEquals(Integer.valueOf(4), agent.getConfigVersion());
        assertEquals("en-us", agent.getPromptProfile());
        ChatApp config = agent.getChatAppConfig().get("S2SQL_PARSER");
        assertEquals("v4 prompt", config.getPrompt());
        assertEquals(Integer.valueOf(22), config.getChatModelId());
        assertEquals(0.4, config.getTemperature());
        assertEquals(3, config.getSelfConsistencyNumber());
        assertEquals(0.4, config.getChatModelConfig().getTemperature());
        assertEquals(0.0, sharedModelConfig.getTemperature());
    }

    @Test
    public void getAgentByVersionLoadsPinnedCandidateSnapshotForEvaluation() throws Exception {
        AgentDO agentDO = new AgentDO();
        agentDO.setId(7);
        agentDO.setName("sales");
        agentDO.setToolConfig("{\"tools\":[],\"simpleMode\":false,\"debugMode\":true}");
        agentDO.setVisualConfig("{\"enableSimpleMode\":false,\"showDebugInfo\":true,\"promptProfile\":\"zh-cn\"}");
        agentDO.setChatModelConfig("{\"S2SQL_PARSER\":{\"enable\":true,\"chatModelId\":1,\"prompt\":\"live\"}}");

        AgentVersionSnapshot candidateSnapshot = new AgentVersionSnapshot();
        candidateSnapshot.setPromptProfile("en-us");
        candidateSnapshot.setToolConfig("{\"tools\":[{\"id\":\"eval-tool\",\"type\":\"DATASET\"}]}");
        candidateSnapshot.setChatAppConfig(Map.of("S2SQL_PARSER", ChatApp.builder()
                .enable(true).chatModelId(99).prompt("eval prompt").temperature(0.25)
                .selfConsistencyNumber(5).build()));

        AgentVersionDO candidateVersion = new AgentVersionDO();
        candidateVersion.setAgentId(7L);
        candidateVersion.setVersion(5);
        candidateVersion.setStatus("snapshot");
        candidateVersion.setSnapshot(JsonUtil.toString(candidateSnapshot));

        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectById(7)).thenReturn(agentDO);
        AgentVersionMapper versionMapper = Mockito.mock(AgentVersionMapper.class);
        when(versionMapper.selectOne(any())).thenReturn(candidateVersion);

        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), versionMapper);
        setBaseMapper(service, agentDOMapper);

        Agent evalAgent = service.getAgent(7, 5);

        assertEquals(Integer.valueOf(5), evalAgent.getConfigVersion());
        assertEquals("sales", evalAgent.getName());
        assertEquals("en-us", evalAgent.getPromptProfile());
        assertTrue(evalAgent.isDebugEnabled());
        assertTrue(evalAgent.getToolConfig().contains("eval-tool"));
        ChatApp parser = evalAgent.getChatAppConfig().get("S2SQL_PARSER");
        assertEquals("eval prompt", parser.getPrompt());
        assertEquals(Integer.valueOf(99), parser.getChatModelId());
        assertEquals(0.25, parser.getTemperature());
        assertEquals(Integer.valueOf(5), parser.getSelfConsistencyNumber());
        assertEquals("snapshot", parser.getStatus());
    }

    @Test
    public void getAgentByVersionThrowsNotFoundForMissingVersion() throws Exception {
        AgentDO agentDO = new AgentDO();
        agentDO.setId(7);
        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectById(7)).thenReturn(agentDO);
        AgentVersionMapper versionMapper = Mockito.mock(AgentVersionMapper.class);
        when(versionMapper.selectOne(any())).thenReturn(null);

        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), versionMapper);
        setBaseMapper(service, agentDOMapper);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.getAgent(7, 99));
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    public void getAgentsBatchLoadsActiveVersionsWithoutNPlusOne() throws Exception {
        AgentDO a1 = new AgentDO();
        a1.setId(1);
        a1.setName("agent-1");
        AgentDO a2 = new AgentDO();
        a2.setId(2);
        a2.setName("agent-2");

        AgentVersionSnapshot s1 = new AgentVersionSnapshot();
        s1.setPromptProfile("zh-cn");
        s1.setChatAppConfig(Map.of("S2SQL_PARSER", ChatApp.builder().enable(true).chatModelId(1).build()));
        AgentVersionDO v1 = new AgentVersionDO();
        v1.setAgentId(1L);
        v1.setVersion(3);
        v1.setStatus("active");
        v1.setSnapshot(JsonUtil.toString(s1));

        AgentVersionSnapshot s2 = new AgentVersionSnapshot();
        s2.setPromptProfile("en-us");
        s2.setChatAppConfig(Map.of("S2SQL_PARSER", ChatApp.builder().enable(true).chatModelId(2).build()));
        AgentVersionDO v2 = new AgentVersionDO();
        v2.setAgentId(2L);
        v2.setVersion(5);
        v2.setStatus("active");
        v2.setSnapshot(JsonUtil.toString(s2));

        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectList(any())).thenReturn(List.of(a1, a2));
        AgentVersionMapper versionMapper = Mockito.mock(AgentVersionMapper.class);
        when(versionMapper.selectList(any())).thenReturn(List.of(v1, v2));

        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), versionMapper);
        setBaseMapper(service, agentDOMapper);

        List<Agent> agents = service.getAgents();

        assertEquals(2, agents.size());
        assertEquals(Integer.valueOf(3), agents.get(0).getConfigVersion());
        assertEquals("zh-cn", agents.get(0).getPromptProfile());
        assertEquals(Integer.valueOf(5), agents.get(1).getConfigVersion());
        assertEquals("en-us", agents.get(1).getPromptProfile());
        verify(versionMapper, Mockito.times(1)).selectList(any());
        verify(versionMapper, Mockito.never()).selectOne(any());
    }

    @Test
    public void updateAgentRejectedForNonAdmin() throws Exception {
        AgentDO agentDO = new AgentDO();
        agentDO.setId(7);
        agentDO.setCreatedBy("owner");
        agentDO.setAdmin("[\"boss\"]");
        agentDO.setAdminOrg("[]");

        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectById(7)).thenReturn(agentDO);
        UserService userService = Mockito.mock(UserService.class);
        when(userService.getUserAllOrgId("jack")).thenReturn(Set.of("org-other"));

        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), null);
        setBaseMapper(service, agentDOMapper);
        setField(service, "agentVersionPermissionService", newPermissionService(agentDOMapper,
                userService));

        Agent agent = new Agent();
        agent.setId(7);
        agent.setName("renamed");
        User jack = new User(2L, "jack", "jack", "j@email", 0, null);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.updateAgent(agent, jack));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(agentDOMapper, Mockito.never()).updateById(any(AgentDO.class));
    }

    @Test
    public void updateAgentAllowedForCreator() throws Exception {
        AgentDO agentDO = new AgentDO();
        agentDO.setId(7);
        agentDO.setCreatedBy("jack");

        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectById(7)).thenReturn(agentDO);

        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), null);
        setBaseMapper(service, agentDOMapper);
        setField(service, "agentVersionPermissionService", newPermissionService(agentDOMapper,
                Mockito.mock(UserService.class)));

        Agent agent = new Agent();
        agent.setId(7);
        agent.setName("renamed");
        User jack = new User(2L, "jack", "jack", "j@email", 0, null);

        Agent updated = service.updateAgent(agent, jack);

        assertEquals("renamed", updated.getName());
        verify(agentDOMapper).updateById(any(AgentDO.class));
    }

    @Test
    public void deleteAgentRejectedForNonAdminKeepsData() throws Exception {
        AgentDO agentDO = new AgentDO();
        agentDO.setId(7);
        agentDO.setCreatedBy("owner");

        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectById(7)).thenReturn(agentDO);
        AgentVersionMapper versionMapper = Mockito.mock(AgentVersionMapper.class);
        ChatAppConfigMapper configMapper = Mockito.mock(ChatAppConfigMapper.class);

        AgentServiceImpl service = newService(configMapper, versionMapper);
        setBaseMapper(service, agentDOMapper);
        setField(service, "agentVersionPermissionService", newPermissionService(agentDOMapper,
                Mockito.mock(UserService.class)));

        User jack = new User(2L, "jack", "jack", "j@email", 0, null);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.deleteAgent(7, jack));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        // 拒绝路径不得波及任何数据：版本/应用配置/主体均不删
        verify(agentDOMapper, Mockito.never()).deleteById(any(Integer.class));
        verify(versionMapper, Mockito.never()).delete(any());
        verify(configMapper, Mockito.never()).delete(any());
    }

    @Test
    public void deleteAgentAllowedForSuperAdmin() throws Exception {
        AgentDO agentDO = new AgentDO();
        agentDO.setId(7);

        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectById(7)).thenReturn(agentDO);
        AgentVersionMapper versionMapper = Mockito.mock(AgentVersionMapper.class);
        ChatAppConfigMapper configMapper = Mockito.mock(ChatAppConfigMapper.class);

        AgentServiceImpl service = newService(configMapper, versionMapper);
        setBaseMapper(service, agentDOMapper);
        setField(service, "agentVersionPermissionService", newPermissionService(agentDOMapper,
                Mockito.mock(UserService.class)));

        User admin = new User(1L, "admin", "admin", "a@email", 1, null);
        service.deleteAgent(7, admin);

        verify(versionMapper).delete(any());
        verify(configMapper).delete(any());
        verify(agentDOMapper).deleteById(7);
    }

    @Test
    public void getAgentsBatchAggregatesMemoryCountsWithZeroDefault() throws Exception {
        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectList(any()))
                .thenReturn(List.of(agentDO(1), agentDO(2), agentDO(3)));
        ChatMemoryMapper memoryMapper = Mockito.mock(ChatMemoryMapper.class);
        // Agent 3 has no memory rows and is absent from the grouped result.
        when(memoryMapper.countByAgentIds(any()))
                .thenReturn(List.of(memoryCount(1, 5L), memoryCount(2, 12L)));

        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), null);
        setBaseMapper(service, agentDOMapper);
        setField(service, "chatMemoryMapper", memoryMapper);

        List<Agent> agents = service.getAgents();

        assertEquals(5L, agents.get(0).getMemoryCount());
        assertEquals(12L, agents.get(1).getMemoryCount());
        assertEquals(0L, agents.get(2).getMemoryCount());
        ArgumentCaptor<Collection<Integer>> ids = ArgumentCaptor.forClass(Collection.class);
        verify(memoryMapper, Mockito.times(1)).countByAgentIds(ids.capture());
        assertEquals(List.of(1, 2, 3), List.copyOf(ids.getValue()));
    }

    @Test
    public void getAgentsForUserOnlyAggregatesVisibleAgents() throws Exception {
        AgentDO visible = agentDO(1);
        visible.setIsOpen(1);
        AgentDO hidden = agentDO(2);
        hidden.setIsOpen(0);
        hidden.setCreatedBy("owner");
        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectList(any())).thenReturn(List.of(visible, hidden));
        ChatMemoryMapper memoryMapper = Mockito.mock(ChatMemoryMapper.class);
        when(memoryMapper.countByAgentIds(any())).thenReturn(List.of(memoryCount(1, 3L)));
        UserService userService = Mockito.mock(UserService.class);
        when(userService.getUserAllOrgId("jack")).thenReturn(Set.of());

        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), null);
        setBaseMapper(service, agentDOMapper);
        setField(service, "chatMemoryMapper", memoryMapper);
        setField(service, "userService", userService);

        List<Agent> agents = service.getAgents(new User(2L, "jack", "jack", "j@email", 0, null),
                AuthType.VIEWER);

        assertEquals(1, agents.size());
        assertEquals(3L, agents.get(0).getMemoryCount());
        ArgumentCaptor<Collection<Integer>> ids = ArgumentCaptor.forClass(Collection.class);
        verify(memoryMapper, Mockito.times(1)).countByAgentIds(ids.capture());
        assertEquals(List.of(1), List.copyOf(ids.getValue()));
    }

    @Test
    public void getAgentPopulatesMemoryCountAndDefaultsToZero() throws Exception {
        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectById(7)).thenReturn(agentDO(7));
        ChatMemoryMapper memoryMapper = Mockito.mock(ChatMemoryMapper.class);
        when(memoryMapper.countByAgentIds(any())).thenReturn(List.of(memoryCount(7, 9L)));

        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), null);
        setBaseMapper(service, agentDOMapper);
        setField(service, "chatMemoryMapper", memoryMapper);

        assertEquals(9L, service.getAgent(7).getMemoryCount());

        when(memoryMapper.countByAgentIds(any())).thenReturn(Collections.emptyList());
        assertEquals(0L, service.getAgent(7).getMemoryCount());
    }

    @Test
    public void categoryLabelRoundTripsThroughCreateAndConvert() throws Exception {
        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), null);
        setBaseMapper(service, agentDOMapper);

        Agent agent = new Agent();
        agent.setName("sales");
        VisualConfig visualConfig = new VisualConfig();
        visualConfig.setCategoryLabel(" 经营分析 ");
        visualConfig.setShowDebugInfo(true);
        agent.setVisualConfig(visualConfig);

        Agent created = service.createAgent(agent,
                new User(2L, "jack", "jack", "j@email", 0, null));

        assertEquals(0L, created.getMemoryCount());
        assertEquals("经营分析", created.getVisualConfig().getCategoryLabel());
        ArgumentCaptor<AgentDO> saved = ArgumentCaptor.forClass(AgentDO.class);
        verify(agentDOMapper).insert(saved.capture());
        assertTrue(saved.getValue().getVisualConfig()
                .contains("\"categoryLabel\":\"经营分析\""));

        // Stored JSON converts back with the label intact (legacy convert path).
        saved.getValue().setId(7);
        Method convert = AgentServiceImpl.class.getDeclaredMethod("convert", AgentDO.class);
        convert.setAccessible(true);
        Agent restored = (Agent) convert.invoke(service, saved.getValue());
        assertEquals("经营分析", restored.getVisualConfig().getCategoryLabel());
        assertEquals(Boolean.TRUE, restored.getVisualConfig().getShowDebugInfo());
    }

    @Test
    public void legacyVisualConfigWithoutCategoryLabelReadsAsNull() throws Exception {
        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), null);
        AgentDO agentDO = agentDO(7);
        agentDO.setVisualConfig("{\"enableSimpleMode\":false,\"showDebugInfo\":true}");

        Method convert = AgentServiceImpl.class.getDeclaredMethod("convert", AgentDO.class);
        convert.setAccessible(true);
        Agent agent = (Agent) convert.invoke(service, agentDO);

        assertNull(agent.getVisualConfig().getCategoryLabel());
        assertEquals(Boolean.TRUE, agent.getVisualConfig().getShowDebugInfo());
    }

    @Test
    public void categoryLabelSurvivesVersionSnapshotConversion() throws Exception {
        // Active-version conversion merges the snapshot promptProfile onto the stored
        // visual_config; the non-versioned category label must be preserved.
        VisualConfig existing = new VisualConfig();
        existing.setCategoryLabel("财务");
        existing.setShowDebugInfo(false);

        VisualConfig merged = AgentVersionSnapshotHelper.mergePromptProfile(existing, "en-us");

        assertEquals("财务", merged.getCategoryLabel());
        assertEquals("en-us", merged.getPromptProfile());
        assertEquals(Boolean.FALSE, merged.getShowDebugInfo());
    }

    @Test
    public void updateNonVersionedFieldsSetsPreservesAndClearsCategoryLabel() throws Exception {
        AgentDO existing = agentDO(7);
        existing.setVisualConfig(
                "{\"showDebugInfo\":true,\"categoryLabel\":\"旧分类\",\"promptProfile\":\"zh-cn\"}");
        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectByIdForUpdate(7)).thenReturn(existing);
        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), null);
        setBaseMapper(service, agentDOMapper);
        User jack = new User(2L, "jack", "jack", "j@email", 0, null);

        // Set (trimmed), other stored visual fields preserved.
        service.updateNonVersionedFields(agentWithCategory(" 新分类 "), jack);
        String setJson = capturedVisualConfigJson(agentDOMapper, 1);
        assertTrue(setJson.contains("\"categoryLabel\":\"新分类\""));
        assertTrue(setJson.contains("\"showDebugInfo\":true"));
        assertTrue(setJson.contains("\"promptProfile\":\"zh-cn\""));

        // Omitted (null) preserves the stored label.
        Agent omitted = new Agent();
        omitted.setId(7);
        VisualConfig omittedVisual = new VisualConfig();
        omittedVisual.setShowDebugInfo(false);
        omitted.setVisualConfig(omittedVisual);
        service.updateNonVersionedFields(omitted, jack);
        assertTrue(capturedVisualConfigJson(agentDOMapper, 2)
                .contains("\"categoryLabel\":\"旧分类\""));

        // Explicit blank clears the label but keeps other fields.
        service.updateNonVersionedFields(agentWithCategory("  "), jack);
        String clearedJson = capturedVisualConfigJson(agentDOMapper, 3);
        assertFalse(clearedJson.contains("categoryLabel"));
        assertTrue(clearedJson.contains("\"showDebugInfo\":true"));
    }

    @Test
    public void updateAgentPreservesCategoryLabelWhenOmitted() throws Exception {
        AgentDO existing = agentDO(7);
        existing.setCreatedBy("jack");
        existing.setVisualConfig("{\"categoryLabel\":\"经营分析\",\"showDebugInfo\":true}");
        AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
        when(agentDOMapper.selectById(7)).thenReturn(existing);
        ChatMemoryMapper memoryMapper = Mockito.mock(ChatMemoryMapper.class);
        when(memoryMapper.countByAgentIds(any())).thenReturn(List.of(memoryCount(7, 4L)));

        AgentServiceImpl service = newService(Mockito.mock(ChatAppConfigMapper.class), null);
        setBaseMapper(service, agentDOMapper);
        setField(service, "chatMemoryMapper", memoryMapper);
        setField(service, "agentVersionPermissionService",
                newPermissionService(agentDOMapper, Mockito.mock(UserService.class)));

        Agent agent = new Agent();
        agent.setId(7);
        agent.setName("renamed");
        VisualConfig visualConfig = new VisualConfig();
        visualConfig.setShowDebugInfo(false);
        agent.setVisualConfig(visualConfig);

        Agent updated = service.updateAgent(agent,
                new User(2L, "jack", "jack", "j@email", 0, null));

        assertEquals("经营分析", updated.getVisualConfig().getCategoryLabel());
        assertEquals(4L, updated.getMemoryCount());
        ArgumentCaptor<AgentDO> saved = ArgumentCaptor.forClass(AgentDO.class);
        verify(agentDOMapper).updateById(saved.capture());
        assertTrue(saved.getValue().getVisualConfig()
                .contains("\"categoryLabel\":\"经营分析\""));
    }

    private AgentDO agentDO(int id) {
        AgentDO agentDO = new AgentDO();
        agentDO.setId(id);
        agentDO.setName("agent-" + id);
        agentDO.setExamples("[]");
        agentDO.setAdmin("[]");
        agentDO.setViewer("[]");
        agentDO.setAdminOrg("[]");
        agentDO.setViewOrg("[]");
        agentDO.setIsOpen(0);
        return agentDO;
    }

    private AgentMemoryCountDO memoryCount(int agentId, long count) {
        AgentMemoryCountDO memoryCount = new AgentMemoryCountDO();
        memoryCount.setAgentId(agentId);
        memoryCount.setMemoryCount(count);
        return memoryCount;
    }

    private Agent agentWithCategory(String categoryLabel) {
        Agent agent = new Agent();
        agent.setId(7);
        VisualConfig visualConfig = new VisualConfig();
        visualConfig.setCategoryLabel(categoryLabel);
        agent.setVisualConfig(visualConfig);
        return agent;
    }

    /** Visual-config JSON bound into the n-th (1-based) update wrapper sent to the mapper. */
    private String capturedVisualConfigJson(AgentDOMapper agentDOMapper, int invocation) {
        ArgumentCaptor<Wrapper<AgentDO>> wrappers = ArgumentCaptor.forClass(Wrapper.class);
        verify(agentDOMapper, Mockito.times(invocation)).update(Mockito.isNull(),
                wrappers.capture());
        Object json = ((com.baomidou.mybatisplus.core.conditions.AbstractWrapper<?, ?, ?>) wrappers
                        .getAllValues().get(invocation - 1))
                .getParamNameValuePairs()
                .values().stream()
                .filter(value -> value instanceof String text && text.contains("showDebugInfo"))
                .findFirst().orElseThrow();
        return (String) json;
    }

    /** 真实 AgentVersionPermissionServiceImpl 走 mock mapper，验证服务层装配出的权限语义。 */
    private AgentVersionPermissionServiceImpl newPermissionService(AgentDOMapper agentDOMapper,
            UserService userService) throws Exception {
        AgentVersionPermissionServiceImpl permissionService = new AgentVersionPermissionServiceImpl();
        setField(permissionService, "agentDOMapper", agentDOMapper);
        setField(permissionService, "userService", userService);
        return permissionService;
    }

    private AgentServiceImpl newService(ChatAppConfigMapper configMapper,
            AgentVersionMapper versionMapper) throws Exception {
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), ""), ChatAppConfigDO.class);
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), ""), AgentVersionDO.class);
        AgentServiceImpl service = new AgentServiceImpl();
        setField(service, "chatAppConfigMapper", configMapper);
        setField(service, "agentVersionMapper", versionMapper);
        setField(service, "chatModelService", Mockito.mock(ChatModelService.class));
        return service;
    }

    private Agent convert(AgentServiceImpl service, String prompt) throws Exception {
        AgentDO agentDO = new AgentDO();
        agentDO.setId(7);
        agentDO.setChatModelConfig("{\"S2SQL_PARSER\":{\"name\":\"Parser\","
                + "\"description\":\"description\",\"prompt\":\"" + prompt
                + "\",\"enable\":true,\"chatModelId\":1}}");
        Method convert = AgentServiceImpl.class.getDeclaredMethod("convert", AgentDO.class);
        convert.setAccessible(true);
        return (Agent) convert.invoke(service, agentDO);
    }

    private void setField(Object target, String name, Object value) throws Exception {
        Class<?> current = target.getClass();
        while (current != null) {
            try {
                Field field = current.getDeclaredField(name);
                field.setAccessible(true);
                field.set(target, value);
                return;
            } catch (NoSuchFieldException ignored) {
                current = current.getSuperclass();
            }
        }
        throw new NoSuchFieldException(name);
    }

    private void setBaseMapper(AgentServiceImpl service, AgentDOMapper mapper) throws Exception {
        Class<?> current = service.getClass();
        while (current != null) {
            try {
                Field field = current.getDeclaredField("baseMapper");
                field.setAccessible(true);
                field.set(service, mapper);
                return;
            } catch (NoSuchFieldException ignored) {
                current = current.getSuperclass();
            }
        }
        throw new NoSuchFieldException("baseMapper");
    }
}
