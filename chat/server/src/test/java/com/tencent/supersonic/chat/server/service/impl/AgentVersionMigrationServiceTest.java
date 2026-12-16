package com.tencent.supersonic.chat.server.service.impl;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentVersionDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatAppConfigDO;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentDOMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentVersionMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.ChatAppConfigMapper;
import com.tencent.supersonic.chat.server.pojo.AgentVersionSnapshot;
import com.tencent.supersonic.common.pojo.ChatApp;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;

import java.lang.reflect.Field;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

public class AgentVersionMigrationServiceTest {

    private final AgentDOMapper agentDOMapper = Mockito.mock(AgentDOMapper.class);
    private final AgentVersionMapper agentVersionMapper = Mockito.mock(AgentVersionMapper.class);
    private final ChatAppConfigMapper chatAppConfigMapper = Mockito.mock(ChatAppConfigMapper.class);
    private final AgentVersionMigrationService migrationService = new AgentVersionMigrationService();

    @BeforeEach
    public void setUp() throws Exception {
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), ""), AgentDO.class);
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), ""), AgentVersionDO.class);
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), ""), ChatAppConfigDO.class);
        inject("agentDOMapper", agentDOMapper);
        inject("agentVersionMapper", agentVersionMapper);
        inject("chatAppConfigMapper", chatAppConfigMapper);
    }

    @Test
    public void migrateAgentConsolidatesActiveChatAppsIntoWholeBundleSnapshot() {
        AgentDO agentDO = new AgentDO();
        agentDO.setId(7);
        agentDO.setCreatedBy("alice");
        agentDO.setToolConfig("{\"tools\":[{\"id\":\"t1\",\"type\":\"DATASET\"}],\"debugMode\":true}");
        agentDO.setVisualConfig("{\"promptProfile\":\"zh-cn\",\"showDebugInfo\":true}");
        agentDO.setChatModelConfig(
                "{\"S2SQL_PARSER\":{\"enable\":true,\"chatModelId\":1,\"prompt\":\"embedded\"},"
                        + "\"SMALL_TALK\":{\"enable\":false,\"chatModelId\":1,\"prompt\":\"\"}}");

        AgentVersionDO legacyActive = new AgentVersionDO();
        legacyActive.setId(1L);
        legacyActive.setAgentId(7L);
        legacyActive.setVersion(1);
        legacyActive.setStatus("active");
        legacyActive.setSnapshot("{\"name\":\"sales\",\"toolConfig\":\"{}\"}"); // legacy without chatAppConfig

        ChatAppConfigDO activeParser = new ChatAppConfigDO();
        activeParser.setAgentId(7L);
        activeParser.setAppKey("S2SQL_PARSER");
        activeParser.setStatus("active");
        activeParser.setVersion(3);
        activeParser.setEnable(true);
        activeParser.setChatModelId(22L);
        activeParser.setPrompt("published-prompt");
        activeParser.setTemperature(0.3);
        activeParser.setSelfConsistencyNumber(4);

        when(agentDOMapper.selectByIdForUpdate(7)).thenReturn(agentDO);
        when(agentVersionMapper.selectOne(any())).thenReturn(legacyActive);
        when(agentVersionMapper.selectList(any())).thenReturn(List.of(legacyActive));
        when(chatAppConfigMapper.selectList(any())).thenReturn(List.of(activeParser));

        boolean migrated = migrationService.migrateAgent(7);

        assertTrue(migrated);
        verify(agentVersionMapper).update(isNull(), any());
        ArgumentCaptor<AgentVersionDO> inserted = ArgumentCaptor.forClass(AgentVersionDO.class);
        verify(agentVersionMapper).insert(inserted.capture());

        AgentVersionDO created = inserted.getValue();
        assertEquals(Integer.valueOf(2), created.getVersion());
        assertEquals("active", created.getStatus());
        assertEquals("存量配置归并迁移", created.getRemark());
        assertNotNull(created.getContentHash());

        AgentVersionSnapshot snapshot = AgentVersionSnapshotHelper.parseSnapshot(created.getSnapshot());
        assertEquals("zh-cn", snapshot.getPromptProfile());
        ChatApp parser = snapshot.getChatAppConfig().get("S2SQL_PARSER");
        assertEquals("published-prompt", parser.getPrompt());
        assertEquals(Integer.valueOf(22), parser.getChatModelId());
        assertEquals(0.3, parser.getTemperature());
        assertEquals(Integer.valueOf(4), parser.getSelfConsistencyNumber());
        assertNotNull(snapshot.getChatAppConfig().get("SMALL_TALK"));
        verify(agentDOMapper).update(isNull(), any());
    }

    @Test
    public void migrateAgentIsIdempotentAndBackfillsMissingContentHash() {
        AgentDO agentDO = new AgentDO();
        agentDO.setId(7);

        AgentVersionDO alreadyConsolidated = new AgentVersionDO();
        alreadyConsolidated.setId(5L);
        alreadyConsolidated.setAgentId(7L);
        alreadyConsolidated.setVersion(2);
        alreadyConsolidated.setStatus("active");
        alreadyConsolidated.setSnapshot(
                "{\"promptProfile\":\"zh-cn\",\"toolConfig\":\"{\\\"tools\\\":[]}\",\"chatAppConfig\":{}}");
        alreadyConsolidated.setContentHash(null);

        when(agentDOMapper.selectByIdForUpdate(7)).thenReturn(agentDO);
        when(agentVersionMapper.selectOne(any())).thenReturn(alreadyConsolidated);

        boolean migrated = migrationService.migrateAgent(7);

        assertFalse(migrated);
        assertNotNull(alreadyConsolidated.getContentHash());
        verify(agentVersionMapper).updateById(alreadyConsolidated);
        verify(agentVersionMapper, never()).insert(Mockito.<AgentVersionDO>any());
    }

    private void inject(String fieldName, Object value) throws Exception {
        Field field = AgentVersionMigrationService.class.getDeclaredField(fieldName);
        field.setAccessible(true);
        field.set(migrationService, value);
    }
}
