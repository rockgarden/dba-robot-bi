package com.tencent.supersonic.chat.server.service.impl;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentVersionDO;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentDOMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentVersionMapper;
import com.tencent.supersonic.chat.server.pojo.AgentVersionCreateReq;
import com.tencent.supersonic.chat.server.pojo.AgentVersionDiffResp;
import com.tencent.supersonic.chat.server.pojo.AgentVersionSnapshot;
import com.tencent.supersonic.chat.server.service.AgentService;
import com.tencent.supersonic.chat.server.service.AgentVersionPermissionService;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.util.JsonUtil;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

public class AgentVersionServiceImplTest {

    private final AgentVersionMapper versionMapper = Mockito.mock(AgentVersionMapper.class);
    private final AgentDOMapper agentMapper = Mockito.mock(AgentDOMapper.class);
    private final AgentVersionPermissionService permissionService =
            Mockito.mock(AgentVersionPermissionService.class);
    private final AgentService agentService = Mockito.mock(AgentService.class);
    private final AgentVersionServiceImpl service = new AgentVersionServiceImpl();
    private final User user = new User();

    @BeforeEach
    public void setUp() throws Exception {
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), ""), AgentVersionDO.class);
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), ""), AgentDO.class);
        inject("agentVersionMapper", versionMapper);
        inject("agentDOMapper", agentMapper);
        inject("permissionService", permissionService);
        inject("agentService", agentService);
        user.setName("editor");
        doNothing().when(permissionService).requireAdmin(7, user);
        AgentDO existingAgent = new AgentDO();
        existingAgent.setId(7);
        existingAgent.setToolConfig("{\"tools\":[],\"simpleMode\":false,\"debugMode\":true}");
        existingAgent.setVisualConfig("{\"enableSimpleMode\":false,\"showDebugInfo\":true}");
        when(agentMapper.selectByIdForUpdate(7)).thenReturn(existingAgent);
    }

    @Test
    public void createVersionAsCandidateDoesNotMutateLiveAgent() {
        when(versionMapper.selectList(any())).thenReturn(Collections.emptyList());

        AgentVersionCreateReq req = new AgentVersionCreateReq();
        req.setAgentId(7);
        req.setPromptProfile("zh-cn");
        req.setToolConfig("{\"tools\":[{\"id\":\"t1\",\"type\":\"DATASET\"}]}");
        req.setChatAppConfig(Map.of("S2SQL_PARSER", ChatApp.builder()
                .enable(true).chatModelId(5).temperature(0.3).selfConsistencyNumber(3)
                .prompt("custom prompt").build()));
        req.setRemark("Model5 + SC3");
        req.setActivate(false);

        AgentVersionDO result = service.createVersion(req, user);

        ArgumentCaptor<AgentVersionDO> saved = ArgumentCaptor.forClass(AgentVersionDO.class);
        verify(versionMapper).insert(saved.capture());
        assertEquals(Integer.valueOf(1), saved.getValue().getVersion());
        assertEquals("snapshot", saved.getValue().getStatus());
        assertEquals("Model5 + SC3", saved.getValue().getRemark());
        assertNotNull(saved.getValue().getContentHash());
        assertEquals(Boolean.TRUE, result.getCreated());
        verify(agentMapper, never()).update(any(), any());
        verify(agentService, never()).refreshAgentExamples(7);
    }

    @Test
    public void createVersionAndActivateSyncsSnapshotAndPreservesDisplayFlags() {
        AgentVersionDO prevActive = new AgentVersionDO();
        prevActive.setId(10L);
        prevActive.setAgentId(7L);
        prevActive.setVersion(1);
        prevActive.setStatus("active");
        prevActive.setContentHash("old-hash");
        when(versionMapper.selectList(any())).thenReturn(List.of(prevActive));

        AgentVersionCreateReq req = new AgentVersionCreateReq();
        req.setAgentId(7);
        req.setPromptProfile("en-us");
        req.setToolConfig("{\"tools\":[{\"id\":\"t2\",\"type\":\"DATASET\"}]}");
        req.setChatAppConfig(Map.of("S2SQL_PARSER", ChatApp.builder()
                .enable(true).chatModelId(8).prompt("new prompt").build()));
        req.setRemark("Activate v2");
        req.setActivate(true);

        AgentVersionDO result = service.createVersion(req, user);

        assertEquals(Integer.valueOf(2), result.getVersion());
        assertEquals("active", result.getStatus());
        assertEquals(Boolean.TRUE, result.getCreated());
        verify(versionMapper).update(isNull(), any());
        verify(versionMapper).insert(Mockito.<AgentVersionDO>any());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Wrapper<AgentDO>> agentUpdate =
                (ArgumentCaptor<Wrapper<AgentDO>>) (ArgumentCaptor<?>) ArgumentCaptor.forClass(Wrapper.class);
        verify(agentMapper).update(isNull(), agentUpdate.capture());
        String setClause = ((UpdateWrapper<AgentDO>) agentUpdate.getValue()).getSqlSet();
        assertTrue(setClause.contains("tool_config"));
        assertTrue(setClause.contains("visual_config"));
        assertTrue(setClause.contains("chat_model_config"));
        assertFalse(setClause.contains("admin"));
        verify(agentService).refreshAgentExamples(7);
    }

    @Test
    public void createVersionDeduplicatesIdenticalContentHash() {
        AgentVersionSnapshot snap = new AgentVersionSnapshot();
        snap.setPromptProfile("auto");
        snap.setToolConfig("{\"tools\":[]}");
        snap.setChatAppConfig(Map.of("S2SQL_PARSER", ChatApp.builder()
                .enable(true).chatModelId(5).prompt("").build()));
        AgentVersionSnapshot normalized = AgentVersionSnapshotHelper.normalizeSnapshot(snap);
        String hash = AgentVersionSnapshotHelper.computeContentHash(normalized);

        AgentVersionDO existing = new AgentVersionDO();
        existing.setId(21L);
        existing.setAgentId(7L);
        existing.setVersion(3);
        existing.setStatus("active");
        existing.setSnapshot(JsonUtil.toString(normalized));
        existing.setContentHash(hash);
        when(versionMapper.selectList(any())).thenReturn(List.of(existing));

        AgentVersionCreateReq req = new AgentVersionCreateReq();
        req.setAgentId(7);
        req.setPromptProfile("auto");
        req.setToolConfig("{\"tools\":[],\"debugMode\":false}"); // display flag ignored in hash
        req.setChatAppConfig(Map.of("S2SQL_PARSER", ChatApp.builder()
                .enable(true).chatModelId(5).prompt("").build()));
        req.setActivate(false);

        AgentVersionDO result = service.createVersion(req, user);

        assertEquals(Integer.valueOf(3), result.getVersion());
        assertEquals(Boolean.FALSE, result.getCreated());
        verify(versionMapper, never()).insert(Mockito.<AgentVersionDO>any());
    }

    @Test
    public void createVersionRejectsOutOfRangeParameters() {
        AgentVersionCreateReq badTemp = new AgentVersionCreateReq();
        badTemp.setAgentId(7);
        badTemp.setChatAppConfig(Map.of("S2SQL_PARSER",
                ChatApp.builder().enable(true).temperature(2.5).build()));
        ResponseStatusException tempEx = assertThrows(ResponseStatusException.class,
                () -> service.createVersion(badTemp, user));
        assertEquals(HttpStatus.BAD_REQUEST, tempEx.getStatusCode());

        AgentVersionCreateReq badSc = new AgentVersionCreateReq();
        badSc.setAgentId(7);
        badSc.setChatAppConfig(Map.of("S2SQL_PARSER",
                ChatApp.builder().enable(true).selfConsistencyNumber(11).build()));
        ResponseStatusException scEx = assertThrows(ResponseStatusException.class,
                () -> service.createVersion(badSc, user));
        assertEquals(HttpStatus.BAD_REQUEST, scEx.getStatusCode());
    }

    @Test
    public void activateVersionPromotesCandidateSnapshot() {
        AgentVersionSnapshot snapshot = new AgentVersionSnapshot();
        snapshot.setPromptProfile("zh-cn");
        snapshot.setToolConfig("{\"tools\":[]}");
        snapshot.setChatAppConfig(Map.of("S2SQL_PARSER",
                ChatApp.builder().enable(true).chatModelId(9).prompt("v2 prompt").build()));

        AgentVersionDO candidate = new AgentVersionDO();
        candidate.setId(30L);
        candidate.setAgentId(7L);
        candidate.setVersion(2);
        candidate.setStatus("snapshot");
        candidate.setSnapshot(JsonUtil.toString(snapshot));
        when(versionMapper.selectByAgentAndVersionForUpdate(7L, 2)).thenReturn(candidate);

        AgentVersionDO activated = service.activateVersion(7, 2, user);

        assertEquals("active", activated.getStatus());
        verify(versionMapper, Mockito.times(2)).update(isNull(), any());
        verify(versionMapper, never()).updateById(Mockito.<AgentVersionDO>any());
        verify(agentMapper).update(isNull(), any());
        verify(agentService).refreshAgentExamples(7);
    }

    @Test
    public void syncActiveVersionFromAgentCreatesVersionWithoutAdminPermissionCheck() {
        when(versionMapper.selectList(any())).thenReturn(Collections.emptyList());
        com.tencent.supersonic.chat.server.agent.Agent agent =
                new com.tencent.supersonic.chat.server.agent.Agent();
        agent.setId(7);
        agent.setToolConfig("{\"tools\":[]}");
        agent.setChatAppConfig(Map.of("S2SQL_PARSER",
                ChatApp.builder().enable(true).chatModelId(3).prompt("api").build()));

        AgentVersionDO synced = service.syncActiveVersionFromAgent(agent, user, "API更新");

        assertEquals(Integer.valueOf(1), synced.getVersion());
        assertEquals("active", synced.getStatus());
        assertEquals("API更新", synced.getRemark());
        verify(permissionService, never()).requireAdmin(7, user);
        verify(versionMapper).insert(Mockito.<AgentVersionDO>any());
    }

    @Test
    public void diffVersionsReturnsStructuredSceneFieldChanges() {
        AgentVersionSnapshot base = new AgentVersionSnapshot();
        base.setPromptProfile("zh-cn");
        base.setToolConfig("{\"tools\":[]}");
        Map<String, ChatApp> baseApps = new LinkedHashMap<>();
        baseApps.put("S2SQL_PARSER", ChatApp.builder()
                .enable(true).chatModelId(1).temperature(0.0).selfConsistencyNumber(1)
                .prompt("p1").build());
        base.setChatAppConfig(baseApps);

        AgentVersionSnapshot target = new AgentVersionSnapshot();
        target.setPromptProfile("en-us");
        target.setToolConfig("{\"tools\":[]}");
        Map<String, ChatApp> targetApps = new LinkedHashMap<>();
        targetApps.put("S2SQL_PARSER", ChatApp.builder()
                .enable(true).chatModelId(2).temperature(0.3).selfConsistencyNumber(3)
                .prompt("p1").build());
        target.setChatAppConfig(targetApps);

        AgentVersionDO v1 = new AgentVersionDO();
        v1.setVersion(1);
        v1.setRemark("base");
        v1.setSnapshot(JsonUtil.toString(base));

        AgentVersionDO v2 = new AgentVersionDO();
        v2.setVersion(2);
        v2.setRemark("exp");
        v2.setSnapshot(JsonUtil.toString(target));

        when(versionMapper.selectOne(any())).thenReturn(v1).thenReturn(v2);

        AgentVersionDiffResp diff = service.diffVersions(7, 1, 2, user);

        assertTrue(diff.isHasChanges());
        assertEquals("zh-cn", diff.getPromptProfileDiff().getBefore());
        assertEquals("en-us", diff.getPromptProfileDiff().getAfter());
        assertEquals(3, diff.getChatAppDiffs().get("S2SQL_PARSER").size());
        assertEquals(1, diff.getChatAppDiffs().get("S2SQL_PARSER").get("chatModelId").getBefore());
        assertEquals(2, diff.getChatAppDiffs().get("S2SQL_PARSER").get("chatModelId").getAfter());
        assertEquals(0.3, diff.getChatAppDiffs().get("S2SQL_PARSER").get("temperature").getAfter());
        assertEquals(3,
                diff.getChatAppDiffs().get("S2SQL_PARSER").get("selfConsistencyNumber").getAfter());
    }

    private void inject(String fieldName, Object value) throws Exception {
        java.lang.reflect.Field field =
                AgentVersionServiceImpl.class.getDeclaredField(fieldName);
        field.setAccessible(true);
        field.set(service, value);
    }
}
