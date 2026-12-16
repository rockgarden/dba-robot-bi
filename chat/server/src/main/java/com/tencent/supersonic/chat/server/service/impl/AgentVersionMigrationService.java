package com.tencent.supersonic.chat.server.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.tencent.supersonic.chat.server.agent.VisualConfig;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentVersionDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatAppConfigDO;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentDOMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentVersionMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.ChatAppConfigMapper;
import com.tencent.supersonic.chat.server.pojo.AgentVersionSnapshot;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.util.ChatAppManager;
import com.tencent.supersonic.common.util.JsonUtil;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Idempotent one-time migration service that consolidates each Agent's embedded
 * `s2_agent.chat_model_config` and active `s2_chat_app_config` rows into a whole-bundle
 * immutable `active` snapshot in `s2_agent_version`.
 */
@Slf4j
@Service
public class AgentVersionMigrationService {

    @Autowired
    private AgentDOMapper agentDOMapper;

    @Autowired
    private AgentVersionMapper agentVersionMapper;

    @Autowired
    private ChatAppConfigMapper chatAppConfigMapper;

    public int migrateAllAgents() {
        List<AgentDO> agents = agentDOMapper.selectList(null);
        if (agents == null || agents.isEmpty()) {
            return 0;
        }
        int migrated = 0;
        for (AgentDO agent : agents) {
            if (agent != null && agent.getId() != null && migrateAgent(agent.getId())) {
                migrated++;
            }
        }
        if (migrated > 0) {
            log.info("Consolidated {} agent(s) active configs into s2_agent_version", migrated);
        }
        return migrated;
    }

    @Transactional
    public boolean migrateAgent(Integer agentId) {
        AgentDO agentDO = agentDOMapper.selectByIdForUpdate(agentId);
        if (agentDO == null) {
            return false;
        }
        AgentVersionDO active = agentVersionMapper.selectOne(
                new LambdaQueryWrapper<AgentVersionDO>()
                        .eq(AgentVersionDO::getAgentId, agentId)
                        .eq(AgentVersionDO::getStatus, AgentVersionServiceImpl.ACTIVE));

        if (active != null && AgentVersionSnapshotHelper.hasChatAppConfig(active.getSnapshot())) {
            if (!StringUtils.hasText(active.getContentHash())) {
                AgentVersionSnapshot parsed =
                        AgentVersionSnapshotHelper.parseSnapshot(active.getSnapshot());
                if (parsed != null) {
                    active.setContentHash(AgentVersionSnapshotHelper.computeContentHash(parsed));
                    agentVersionMapper.updateById(active);
                }
            }
            return false;
        }

        Map<String, ChatApp> mergedApps = mergeActiveChatApps(agentDO);
        VisualConfig visualConfig =
                JsonUtil.toObject(agentDO.getVisualConfig(), VisualConfig.class);

        AgentVersionSnapshot raw = new AgentVersionSnapshot();
        raw.setPromptProfile(AgentVersionSnapshotHelper.normalizePromptProfile(null, visualConfig));
        raw.setToolConfig(agentDO.getToolConfig());
        raw.setChatAppConfig(mergedApps);
        AgentVersionSnapshot normalized = AgentVersionSnapshotHelper.normalizeSnapshot(raw);
        String contentHash = AgentVersionSnapshotHelper.computeContentHash(normalized);

        List<AgentVersionDO> existing = agentVersionMapper.selectList(
                new LambdaQueryWrapper<AgentVersionDO>()
                        .eq(AgentVersionDO::getAgentId, agentId));
        int nextVersion = existing.stream()
                .map(AgentVersionDO::getVersion)
                .filter(Objects::nonNull)
                .max(Integer::compareTo)
                .orElse(0) + 1;

        if (active != null) {
            agentVersionMapper.update(null,
                    new UpdateWrapper<AgentVersionDO>()
                            .eq("agent_id", agentId)
                            .eq("status", AgentVersionServiceImpl.ACTIVE)
                            .set("status", AgentVersionServiceImpl.SNAPSHOT));
        }

        String operator = StringUtils.hasText(agentDO.getUpdatedBy())
                ? agentDO.getUpdatedBy()
                : (StringUtils.hasText(agentDO.getCreatedBy()) ? agentDO.getCreatedBy() : "system");

        AgentVersionDO consolidated = new AgentVersionDO();
        consolidated.setAgentId(agentId.longValue());
        consolidated.setVersion(nextVersion);
        consolidated.setStatus(AgentVersionServiceImpl.ACTIVE);
        consolidated.setSnapshot(JsonUtil.toString(normalized));
        consolidated.setRemark("存量配置归并迁移");
        consolidated.setContentHash(contentHash);
        consolidated.setCreatedBy(operator);
        consolidated.setCreatedAt(new Date());
        agentVersionMapper.insert(consolidated);

        agentDOMapper.update(null,
                new UpdateWrapper<AgentDO>()
                        .eq("id", agentId)
                        .set("chat_model_config", JsonUtil.toString(normalized.getChatAppConfig())));
        return true;
    }

    private Map<String, ChatApp> mergeActiveChatApps(AgentDO agentDO) {
        Map<String, ChatApp> chatAppConfig =
                JsonUtil.toMap(agentDO.getChatModelConfig(), String.class, ChatApp.class);
        if (chatAppConfig == null) {
            chatAppConfig = new LinkedHashMap<>();
        } else {
            chatAppConfig = new LinkedHashMap<>(chatAppConfig);
        }
        List<ChatAppConfigDO> activeApps = chatAppConfigMapper.selectList(
                new LambdaQueryWrapper<ChatAppConfigDO>()
                        .eq(ChatAppConfigDO::getAgentId, agentDO.getId())
                        .eq(ChatAppConfigDO::getStatus, AgentVersionServiceImpl.ACTIVE));
        if (activeApps != null) {
            for (ChatAppConfigDO activeApp : activeApps) {
                ChatApp app = chatAppConfig.get(activeApp.getAppKey());
                if (app == null) {
                    app = ChatAppManager.getApp(activeApp.getAppKey())
                            .map(template -> ChatApp.builder()
                                    .name(template.getName())
                                    .description(template.getDescription())
                                    .appModule(template.getAppModule())
                                    .build())
                            .orElseGet(ChatApp::new);
                }
                app.setPrompt(activeApp.getPrompt());
                app.setChatModelId(activeApp.getChatModelId() == null
                        ? null : activeApp.getChatModelId().intValue());
                app.setEnable(Boolean.TRUE.equals(activeApp.getEnable()));
                app.setIntercept(activeApp.getIntercept());
                app.setResultCorrectionEnabled(activeApp.getResultCorrectionEnabled());
                app.setTemperature(activeApp.getTemperature());
                app.setSelfConsistencyNumber(activeApp.getSelfConsistencyNumber());
                chatAppConfig.put(activeApp.getAppKey(), app);
            }
        }
        return chatAppConfig;
    }
}
