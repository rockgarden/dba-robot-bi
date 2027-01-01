package com.tencent.supersonic.chat.server.service.impl;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryFilter;
import com.tencent.supersonic.chat.api.pojo.request.ChatParseReq;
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
import com.tencent.supersonic.chat.server.pojo.ChatMemory;
import com.tencent.supersonic.chat.server.service.AgentService;
import com.tencent.supersonic.chat.server.service.AgentVersionPermissionService;
import com.tencent.supersonic.chat.server.service.AgentVersionService;
import com.tencent.supersonic.chat.server.service.ChatQueryService;
import com.tencent.supersonic.chat.server.service.MemoryService;
import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.AuthType;
import com.tencent.supersonic.common.service.ChatModelService;
import com.tencent.supersonic.common.util.ChatAppManager;
import com.tencent.supersonic.common.util.JsonUtil;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Lazy;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.stream.Collectors;

@Slf4j
@Service
public class AgentServiceImpl extends ServiceImpl<AgentDOMapper, AgentDO> implements AgentService {

    @Autowired
    private MemoryService memoryService;

    @Autowired
    @Lazy
    private ChatQueryService chatQueryService;

    @Autowired
    private ChatModelService chatModelService;

    @Autowired
    private ChatAppConfigMapper chatAppConfigMapper;

    @Autowired
    private ChatMemoryMapper chatMemoryMapper;

    @Autowired
    private AgentVersionMapper agentVersionMapper;

    @Autowired
    @Lazy
    private AgentVersionService agentVersionService;

    @Autowired
    private UserService userService;

    @Autowired
    private AgentVersionPermissionService agentVersionPermissionService;

    @Autowired
    @Qualifier("chatExecutor")
    private ThreadPoolExecutor executor;

    @Override
    public List<Agent> getAgents(User user, AuthType authType) {
        // Visibility filter first: memory counts are only aggregated for agents the user can see.
        List<Agent> visibleAgents = convertList(getAgentDOList()).stream()
                .filter(agent -> filterByAuth(agent, user, authType)).collect(Collectors.toList());
        enrichMemoryCounts(visibleAgents);
        return visibleAgents;
    }

    private boolean filterByAuth(Agent agent, User user, AuthType authType) {
        Set<String> orgIds = userService.getUserAllOrgId(user.getName());

        if (user.isSuperAdmin() || agent.openToAll()
                || user.getName().equals(agent.getCreatedBy())) {
            return true;
        }
        authType = authType == null ? AuthType.VIEWER : authType;
        switch (authType) {
            case ADMIN:
                return checkAdminPermission(orgIds, user, agent);
            case VIEWER:
            default:
                return checkViewPermission(orgIds, user, agent);
        }
    }

    @Override
    public List<Agent> getAgents() {
        List<Agent> agents = convertList(getAgentDOList());
        enrichMemoryCounts(agents);
        return agents;
    }

    /**
     * Populate {@link Agent#getMemoryCount()} (all memory statuses) with one grouped query for the
     * whole list instead of a count query per agent. Agents absent from the aggregation (zero
     * memories) and agents without an id default to 0.
     */
    private void enrichMemoryCounts(List<Agent> agents) {
        if (CollectionUtils.isEmpty(agents)) {
            return;
        }
        agents.forEach(agent -> agent.setMemoryCount(0L));
        if (chatMemoryMapper == null) {
            return;
        }
        List<Integer> agentIds = agents.stream().map(Agent::getId).filter(Objects::nonNull)
                .distinct().collect(Collectors.toList());
        if (agentIds.isEmpty()) {
            return;
        }
        List<AgentMemoryCountDO> counts = chatMemoryMapper.countByAgentIds(agentIds);
        if (CollectionUtils.isEmpty(counts)) {
            return;
        }
        Map<Integer, Long> countByAgentId = counts.stream()
                .filter(count -> count.getAgentId() != null && count.getMemoryCount() != null)
                .collect(Collectors.toMap(AgentMemoryCountDO::getAgentId,
                        AgentMemoryCountDO::getMemoryCount, (first, second) -> first));
        agents.forEach(
                agent -> agent.setMemoryCount(countByAgentId.getOrDefault(agent.getId(), 0L)));
    }

    @Override
    @Transactional
    public Agent createAgent(Agent agent, User user) {
        agent.createdBy(user.getName());
        AgentDO agentDO = convert(agent);
        save(agentDO);
        agent.setId(agentDO.getId());
        if (agentVersionService != null) {
            AgentVersionDO initial = agentVersionService.createInitialVersion(agent, user);
            if (initial != null) {
                agent.setConfigVersion(initial.getVersion());
            }
        }
        executeAgentExamplesAsync(agent);
        agent.setMemoryCount(0L);
        return agent;
    }

    @Override
    @Transactional
    public Agent updateAgent(Agent agent, User user) {
        // backend-fix-plan B3-1：旧写路径补对象级权限（复用版本五接口的 requireAdmin，
        // superAdmin/创建人/admins/adminOrgs 语义），非 admin 更新连同版本自动同步一并拦下
        agentVersionPermissionService.requireAdmin(agent.getId(), user);
        agent.updatedBy(user.getName());
        preserveCategoryLabelWhenOmitted(agent);
        updateById(convert(agent));
        if (agentVersionService != null && agent.getId() != null) {
            AgentVersionDO synced =
                    agentVersionService.syncActiveVersionFromAgent(agent, user, "API更新");
            if (synced != null) {
                agent.setConfigVersion(synced.getVersion());
            }
        }
        executeAgentExamplesAsync(agent);
        enrichMemoryCounts(List.of(agent));
        return agent;
    }

    /**
     * Category label is non-versioned display metadata: a full update whose visualConfig omits it
     * (null) must not wipe the stored label. An explicit blank value still clears it (normalized
     * to null in {@link #convert(Agent)}).
     */
    private void preserveCategoryLabelWhenOmitted(Agent agent) {
        if (agent.getId() == null
                || (agent.getVisualConfig() != null
                        && agent.getVisualConfig().getCategoryLabel() != null)) {
            return;
        }
        AgentDO existing = getById(agent.getId());
        if (existing == null) {
            return;
        }
        VisualConfig existingVisual =
                JsonUtil.toObject(existing.getVisualConfig(), VisualConfig.class);
        if (existingVisual != null) {
            if (agent.getVisualConfig() == null) {
                agent.setVisualConfig(existingVisual);
            } else {
                agent.getVisualConfig().setCategoryLabel(existingVisual.getCategoryLabel());
            }
        }
    }

    @Override
    @Transactional
    public void updateNonVersionedFields(Agent agent, User user) {
        AgentDO existing = baseMapper.selectByIdForUpdate(agent.getId());
        if (existing == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Agent not found");
        }
        UpdateWrapper<AgentDO> update = new UpdateWrapper<>();
        update.eq("id", agent.getId());
        if (StringUtils.hasText(agent.getName())) {
            update.set("name", agent.getName().trim());
        }
        if (agent.getDescription() != null) {
            update.set("description", agent.getDescription());
        }
        if (agent.getStatus() != null) {
            update.set("status", agent.getStatus());
        }
        if (agent.getEnableSearch() != null) {
            update.set("enable_search", agent.getEnableSearch());
        }
        if (agent.getEnableFeedback() != null) {
            update.set("enable_feedback", agent.getEnableFeedback());
        }
        if (agent.getVisualConfig() != null) {
            VisualConfig existingVisual =
                    JsonUtil.toObject(existing.getVisualConfig(), VisualConfig.class);
            VisualConfig mergedVisual = existingVisual == null ? new VisualConfig() : existingVisual;
            if (agent.getVisualConfig().getEnableSimpleMode() != null) {
                mergedVisual.setEnableSimpleMode(agent.getVisualConfig().getEnableSimpleMode());
            }
            if (agent.getVisualConfig().getShowDebugInfo() != null) {
                mergedVisual.setShowDebugInfo(agent.getVisualConfig().getShowDebugInfo());
            }
            // categoryLabel: null = not provided (preserve stored label),
            // blank = explicit clear, otherwise store the trimmed label.
            if (agent.getVisualConfig().getCategoryLabel() != null) {
                String categoryLabel = agent.getVisualConfig().getCategoryLabel().trim();
                mergedVisual.setCategoryLabel(categoryLabel.isEmpty() ? null : categoryLabel);
            }
            update.set("visual_config", JsonUtil.toString(mergedVisual));
        }
        if (StringUtils.hasText(agent.getToolConfig())) {
            String mergedToolConfig = mergeNonVersionedToolDisplayFlags(
                    existing.getToolConfig(), agent.getToolConfig());
            if (mergedToolConfig != null) {
                update.set("tool_config", mergedToolConfig);
            }
        }
        if (agent.getExamples() != null) {
            update.set("examples", JsonUtil.toString(agent.getExamples()));
        }
        if (agent.getAdmins() != null) {
            update.set("admin", JsonUtil.toString(agent.getAdmins()));
        }
        if (agent.getViewers() != null) {
            update.set("viewer", JsonUtil.toString(agent.getViewers()));
        }
        if (agent.getAdminOrgs() != null) {
            update.set("admin_org", JsonUtil.toString(agent.getAdminOrgs()));
        }
        if (agent.getViewOrgs() != null) {
            update.set("view_org", JsonUtil.toString(agent.getViewOrgs()));
        }
        if (agent.getIsOpen() != null) {
            update.set("is_open", agent.getIsOpen());
        }
        update.set("updated_by", user.getName()).set("updated_at", new Date());
        update(update);
        if (agent.getExamples() != null) {
            refreshAgentExamples(agent.getId());
        }
    }

    @Override
    public Agent getAgent(Integer id) {
        return getAgent(id, null);
    }

    @Override
    public Agent getAgent(Integer id, Integer version) {
        if (id == null) {
            return null;
        }
        AgentDO agentDO = getById(id);
        if (agentDO == null) {
            return null;
        }
        if (version == null) {
            Agent agent = convert(agentDO);
            enrichMemoryCounts(List.of(agent));
            return agent;
        }
        if (version < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Version must be positive");
        }
        if (agentVersionMapper == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Agent version not found");
        }
        AgentVersionDO targetVersion = agentVersionMapper.selectOne(
                new LambdaQueryWrapper<AgentVersionDO>()
                        .eq(AgentVersionDO::getAgentId, id)
                        .eq(AgentVersionDO::getVersion, version));
        if (targetVersion == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "Agent version not found: agentId=" + id + ", version=" + version);
        }
        Agent agent = convertWithVersion(agentDO, targetVersion);
        enrichMemoryCounts(List.of(agent));
        return agent;
    }

    @Override
    public void refreshAgentExamples(Integer id) {
        Agent agent = getAgent(id);
        if (agent != null) {
            executeAgentExamplesAsync(agent);
        }
    }

    @Override
    @Transactional
    public void deleteAgent(Integer id, User user) {
        // backend-fix-plan B3-1：删除前对象级权限校验（requireAdmin 内含 404/403 语义）
        agentVersionPermissionService.requireAdmin(id, user);
        agentVersionMapper.delete(
                new LambdaQueryWrapper<AgentVersionDO>().eq(AgentVersionDO::getAgentId, id));
        chatAppConfigMapper.delete(
                new LambdaQueryWrapper<ChatAppConfigDO>()
                        .eq(ChatAppConfigDO::getAgentId, id));
        removeById(id);
    }

    /**
     * the example in the agent will be executed by default, if the result is correct, it will be
     * put into memory as a reference for LLM
     *
     * @param agent
     */
    private void executeAgentExamplesAsync(Agent agent) {
        if (executor == null) {
            return;
        }
        executor.execute(() -> doExecuteAgentExamples(agent));
    }

    private synchronized void doExecuteAgentExamples(Agent agent) {
        if (!agent.containsDatasetTool() || !agent.enableMemoryReview()
                || CollectionUtils.isEmpty(agent.getExamples())) {
            return;
        }

        List<String> examples = agent.getExamples();
        ChatMemoryFilter chatMemoryFilter =
                ChatMemoryFilter.builder().agentId(agent.getId()).questions(examples).build();
        List<String> memoriesExisted = memoryService.getMemories(chatMemoryFilter).stream()
                .map(ChatMemory::getQuestion).collect(Collectors.toList());
        for (String example : examples) {
            if (memoriesExisted.contains(example)) {
                continue;
            }
            try {
                chatQueryService
                        .parseAndExecute(ChatParseReq.builder().chatId(-1).agentId(agent.getId())
                                .queryText(example).user(User.getDefaultUser()).build());
            } catch (Exception e) {
                log.warn("agent:{} example execute failed:{}", agent.getName(), example);
            }
        }
    }

    private List<AgentDO> getAgentDOList() {
        return list();
    }

    private List<Agent> convertList(List<AgentDO> agentDOs) {
        if (CollectionUtils.isEmpty(agentDOs)) {
            return java.util.Collections.emptyList();
        }
        Map<Long, AgentVersionDO> activeVersionByAgentId = new LinkedHashMap<>();
        if (agentVersionMapper != null) {
            List<Long> agentIds = agentDOs.stream()
                    .map(AgentDO::getId)
                    .filter(Objects::nonNull)
                    .map(Integer::longValue)
                    .collect(Collectors.toList());
            if (!agentIds.isEmpty()) {
                List<AgentVersionDO> activeVersions = agentVersionMapper.selectList(
                        new LambdaQueryWrapper<AgentVersionDO>()
                                .in(AgentVersionDO::getAgentId, agentIds)
                                .eq(AgentVersionDO::getStatus, AgentVersionServiceImpl.ACTIVE));
                if (activeVersions != null) {
                    for (AgentVersionDO active : activeVersions) {
                        if (active.getAgentId() != null) {
                            activeVersionByAgentId.put(active.getAgentId(), active);
                        }
                    }
                }
            }
        }
        return agentDOs.stream()
                .map(agentDO -> convert(agentDO,
                        agentDO.getId() == null
                                ? null : activeVersionByAgentId.get(agentDO.getId().longValue())))
                .collect(Collectors.toList());
    }

    private Agent convert(AgentDO agentDO) {
        if (agentDO == null) {
            return null;
        }
        AgentVersionDO activeVersion = null;
        if (agentVersionMapper != null && agentDO.getId() != null) {
            activeVersion = agentVersionMapper.selectOne(
                    new LambdaQueryWrapper<AgentVersionDO>()
                            .eq(AgentVersionDO::getAgentId, agentDO.getId())
                            .eq(AgentVersionDO::getStatus, AgentVersionServiceImpl.ACTIVE));
        }
        return convert(agentDO, activeVersion);
    }

    private Agent convert(AgentDO agentDO, AgentVersionDO activeVersion) {
        if (agentDO == null) {
            return null;
        }
        if (activeVersion != null
                && AgentVersionSnapshotHelper.hasChatAppConfig(activeVersion.getSnapshot())) {
            return convertWithVersion(agentDO, activeVersion);
        }
        Agent agent = convertLegacy(agentDO);
        if (activeVersion != null) {
            agent.setConfigVersion(activeVersion.getVersion());
        }
        return agent;
    }

    private Agent convertWithVersion(AgentDO agentDO, AgentVersionDO versionDO) {
        Agent agent = copyBaseAgentFields(agentDO);
        AgentVersionSnapshot snapshot =
                AgentVersionSnapshotHelper.parseSnapshot(versionDO.getSnapshot());
        if (snapshot == null) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR,
                    "Agent version snapshot is invalid");
        }
        String mergedToolConfig = AgentVersionSnapshotHelper.mergeToolConfigTools(
                agentDO.getToolConfig(), snapshot.getToolConfig());
        agent.setToolConfig(mergedToolConfig);

        VisualConfig existingVisual =
                JsonUtil.toObject(agentDO.getVisualConfig(), VisualConfig.class);
        VisualConfig mergedVisual = AgentVersionSnapshotHelper.mergePromptProfile(
                existingVisual,
                AgentVersionSnapshotHelper.normalizePromptProfile(
                        snapshot.getPromptProfile(), snapshot.getVisualConfig()));
        agent.setVisualConfig(mergedVisual);

        Map<String, ChatApp> chatAppConfig = new LinkedHashMap<>();
        Map<String, ChatApp> snapshotApps = AgentVersionSnapshotHelper.hasChatAppConfig(
                versionDO.getSnapshot())
                ? snapshot.getChatAppConfig()
                : JsonUtil.toMap(agentDO.getChatModelConfig(), String.class, ChatApp.class);
        if (snapshotApps != null) {
            for (Map.Entry<String, ChatApp> entry : snapshotApps.entrySet()) {
                if (!StringUtils.hasText(entry.getKey()) || entry.getValue() == null) {
                    continue;
                }
                ChatApp source = entry.getValue();
                ChatApp hydrated = hydrateChatAppTemplate(entry.getKey(), source);
                hydrated.setVersion(versionDO.getVersion());
                hydrated.setStatus(versionDO.getStatus());
                chatAppConfig.put(entry.getKey(), hydrated);
            }
        }
        agent.setChatAppConfig(chatAppConfig);
        hydrateChatModelConfigs(agent);
        agent.setConfigVersion(versionDO.getVersion());
        return agent;
    }

    private Agent convertLegacy(AgentDO agentDO) {
        Agent agent = copyBaseAgentFields(agentDO);
        agent.setToolConfig(agentDO.getToolConfig());
        Map<String, ChatApp> chatAppConfig =
                JsonUtil.toMap(agentDO.getChatModelConfig(), String.class, ChatApp.class);
        if (chatAppConfig == null) {
            chatAppConfig = new LinkedHashMap<>();
        } else {
            chatAppConfig = new LinkedHashMap<>(chatAppConfig);
        }
        if (chatAppConfigMapper != null && agentDO.getId() != null) {
            List<ChatAppConfigDO> activeApps = chatAppConfigMapper.selectList(
                    new LambdaQueryWrapper<ChatAppConfigDO>()
                            .eq(ChatAppConfigDO::getAgentId, agentDO.getId())
                            .eq(ChatAppConfigDO::getStatus, "active"));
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
                    app.setChatModelId(activeApp.getChatModelId() == null ? null
                            : activeApp.getChatModelId().intValue());
                    app.setEnable(Boolean.TRUE.equals(activeApp.getEnable()));
                    app.setIntercept(activeApp.getIntercept());
                    app.setResultCorrectionEnabled(activeApp.getResultCorrectionEnabled());
                    app.setTemperature(activeApp.getTemperature());
                    app.setSelfConsistencyNumber(activeApp.getSelfConsistencyNumber());
                    app.setVersion(activeApp.getVersion());
                    app.setStatus(activeApp.getStatus());
                    chatAppConfig.put(activeApp.getAppKey(), app);
                }
            }
        }
        agent.setChatAppConfig(chatAppConfig);
        agent.setVisualConfig(JsonUtil.toObject(agentDO.getVisualConfig(), VisualConfig.class));
        hydrateChatModelConfigs(agent);
        return agent;
    }

    private Agent copyBaseAgentFields(AgentDO agentDO) {
        Agent agent = new Agent();
        BeanUtils.copyProperties(agentDO, agent);
        agent.setExamples(JsonUtil.toList(agentDO.getExamples(), String.class));
        agent.setAdmins(JsonUtil.toList(agentDO.getAdmin(), String.class));
        agent.setViewers(JsonUtil.toList(agentDO.getViewer(), String.class));
        agent.setAdminOrgs(JsonUtil.toList(agentDO.getAdminOrg(), String.class));
        agent.setViewOrgs(JsonUtil.toList(agentDO.getViewOrg(), String.class));
        agent.setIsOpen(agentDO.getIsOpen());
        return agent;
    }

    private ChatApp hydrateChatAppTemplate(String appKey, ChatApp source) {
        ChatApp hydrated = new ChatApp();
        BeanUtils.copyProperties(source, hydrated);
        ChatAppManager.getApp(appKey).ifPresent(template -> {
            if (!StringUtils.hasText(hydrated.getName())) {
                hydrated.setName(template.getName());
            }
            if (!StringUtils.hasText(hydrated.getDescription())) {
                hydrated.setDescription(template.getDescription());
            }
            if (hydrated.getAppModule() == null) {
                hydrated.setAppModule(template.getAppModule());
            }
        });
        return hydrated;
    }

    private void hydrateChatModelConfigs(Agent agent) {
        if (agent.getChatAppConfig() == null || chatModelService == null) {
            return;
        }
        agent.getChatAppConfig().values().forEach(c -> {
            if (c.isEnable()) {
                ChatModel chatModel = chatModelService.getChatModel(c.getChatModelId());
                if (Objects.nonNull(chatModel)) {
                    com.tencent.supersonic.common.pojo.ChatModelConfig modelConfig =
                            chatModel.getConfig();
                    if (Objects.nonNull(modelConfig) && Objects.nonNull(c.getTemperature())) {
                        com.tencent.supersonic.common.pojo.ChatModelConfig overridden =
                                new com.tencent.supersonic.common.pojo.ChatModelConfig();
                        BeanUtils.copyProperties(modelConfig, overridden);
                        overridden.setTemperature(c.getTemperature());
                        modelConfig = overridden;
                    }
                    c.setChatModelConfig(modelConfig);
                }
            }
        });
    }

    private String mergeNonVersionedToolDisplayFlags(String existingToolConfig,
            String incomingToolConfig) {
        try {
            JSONObject incoming = JSON.parseObject(incomingToolConfig);
            if (incoming == null) {
                return null;
            }
            boolean hasDisplayFlags =
                    incoming.containsKey("simpleMode") || incoming.containsKey("debugMode");
            if (!hasDisplayFlags) {
                return null;
            }
            JSONObject base = StringUtils.hasText(existingToolConfig)
                    ? JSON.parseObject(existingToolConfig) : new JSONObject();
            if (base == null) {
                base = new JSONObject();
            }
            if (incoming.containsKey("simpleMode")) {
                base.put("simpleMode", incoming.get("simpleMode"));
            }
            if (incoming.containsKey("debugMode")) {
                base.put("debugMode", incoming.get("debugMode"));
            }
            return base.toJSONString();
        } catch (Exception e) {
            return null;
        }
    }

    private AgentDO convert(Agent agent) {
        AgentDO agentDO = new AgentDO();
        BeanUtils.copyProperties(agent, agentDO);
        if (agent.getVisualConfig() != null
                && agent.getVisualConfig().getCategoryLabel() != null) {
            String categoryLabel = agent.getVisualConfig().getCategoryLabel().trim();
            agent.getVisualConfig()
                    .setCategoryLabel(categoryLabel.isEmpty() ? null : categoryLabel);
        }
        agentDO.setToolConfig(agent.getToolConfig());
        agentDO.setExamples(JsonUtil.toString(agent.getExamples()));
        agentDO.setChatModelConfig(JsonUtil.toString(agent.getChatAppConfig()));
        agentDO.setVisualConfig(JsonUtil.toString(agent.getVisualConfig()));
        agentDO.setAdmin(JsonUtil.toString(agent.getAdmins()));
        agentDO.setViewer(JsonUtil.toString(agent.getViewers()));
        agentDO.setAdminOrg(JsonUtil.toString(agent.getAdminOrgs()));
        agentDO.setViewOrg(JsonUtil.toString(agent.getViewOrgs()));
        agentDO.setIsOpen(agent.getIsOpen());
        if (agentDO.getStatus() == null) {
            agentDO.setStatus(1);
        }
        return agentDO;
    }

    private boolean checkAdminPermission(Set<String> orgIds, User user, Agent agent) {
        List<String> admins = agent.getAdmins();
        List<String> adminOrgs = agent.getAdminOrgs();
        if (user.isSuperAdmin()) {
            return true;
        }
        if (admins.contains(user.getName()) || agent.getCreatedBy().equals(user.getName())) {
            return true;
        }
        if (CollectionUtils.isEmpty(adminOrgs)) {
            return false;
        }
        for (String orgId : orgIds) {
            if (adminOrgs.contains(orgId)) {
                return true;
            }
        }
        return false;
    }

    private boolean checkViewPermission(Set<String> orgIds, User user, Agent agent) {
        if (checkAdminPermission(orgIds, user, agent)) {
            return true;
        }
        List<String> viewers = agent.getViewers();
        List<String> viewOrgs = agent.getViewOrgs();
        if (agent.openToAll()) {
            return true;
        }
        if (viewers.contains(user.getName())) {
            return true;
        }
        if (CollectionUtils.isEmpty(viewOrgs)) {
            return false;
        }
        for (String orgId : orgIds) {
            if (viewOrgs.contains(orgId)) {
                return true;
            }
        }
        return false;
    }
}
