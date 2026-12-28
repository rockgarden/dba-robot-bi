package com.tencent.supersonic.chat.server.service.impl;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentVersionDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatAppConfigDO;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentDOMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentVersionMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.ChatAppConfigMapper;
import com.tencent.supersonic.chat.server.pojo.AgentVersionSnapshot;
import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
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
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
