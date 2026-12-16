package com.tencent.supersonic.chat.server.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.agent.VisualConfig;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentVersionDO;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentDOMapper;
import com.tencent.supersonic.chat.server.persistence.mapper.AgentVersionMapper;
import com.tencent.supersonic.chat.server.pojo.AgentVersionCreateReq;
import com.tencent.supersonic.chat.server.pojo.AgentVersionDiffResp;
import com.tencent.supersonic.chat.server.pojo.AgentVersionSnapshot;
import com.tencent.supersonic.chat.server.service.AgentService;
import com.tencent.supersonic.chat.server.service.AgentVersionPermissionService;
import com.tencent.supersonic.chat.server.service.AgentVersionService;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.util.JsonUtil;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@Service
public class AgentVersionServiceImpl implements AgentVersionService {

    public static final String ACTIVE = "active";
    public static final String SNAPSHOT = "snapshot";
    private static final int MAX_REMARK_LENGTH = 500;

    @Autowired
    private AgentVersionMapper agentVersionMapper;

    @Autowired
    private AgentDOMapper agentDOMapper;

    @Autowired
    private AgentVersionPermissionService permissionService;

    @Autowired
    @Lazy
    private AgentService agentService;

    @Override
    public List<AgentVersionDO> listVersions(Integer agentId, User user) {
        validateAgentId(agentId);
        permissionService.requireAdmin(agentId, user);
        List<AgentVersionDO> versions = agentVersionMapper.selectList(
                new LambdaQueryWrapper<AgentVersionDO>()
                        .eq(AgentVersionDO::getAgentId, agentId)
                        .orderByDesc(AgentVersionDO::getVersion));
        versions.forEach(version -> version.setSnapshot(null));
        return versions;
    }

    @Override
    public Map<String, Object> getVersionDetail(Integer agentId, Integer version, User user) {
        validateVersionKey(agentId, version);
        permissionService.requireAdmin(agentId, user);
        AgentVersionDO selected = getVersion(agentId, version, false);
        AgentVersionDO active = getActiveVersion(agentId);
        AgentVersionSnapshot selectedSnapshot =
                AgentVersionSnapshotHelper.normalizeSnapshot(readSnapshot(selected));
        AgentVersionSnapshot activeSnapshot =
                active == null ? null : AgentVersionSnapshotHelper.normalizeSnapshot(readSnapshot(active));
        AgentVersionDiffResp diff = AgentVersionSnapshotHelper.diff(
                agentId,
                active == null ? null : active.getVersion(),
                active == null ? null : active.getRemark(),
                activeSnapshot,
                selected.getVersion(),
                selected.getRemark(),
                selectedSnapshot);

        Map<String, Object> result = new LinkedHashMap<>();
        AgentVersionDO versionMeta = copyWithoutSnapshot(selected);
        result.put("version", versionMeta);
        result.put("snapshot", selectedSnapshot);
        result.put("diff", diff);
        return result;
    }

    @Override
    public AgentVersionDiffResp diffVersions(Integer agentId, Integer baseVersion,
            Integer targetVersion, User user) {
        validateVersionKey(agentId, baseVersion);
        validateVersionKey(agentId, targetVersion);
        permissionService.requireAdmin(agentId, user);
        AgentVersionDO base = getVersion(agentId, baseVersion, false);
        AgentVersionDO target = getVersion(agentId, targetVersion, false);
        return AgentVersionSnapshotHelper.diff(
                agentId,
                base.getVersion(),
                base.getRemark(),
                readSnapshot(base),
                target.getVersion(),
                target.getRemark(),
                readSnapshot(target));
    }

    @Override
    @Transactional
    public AgentVersionDO createVersion(AgentVersionCreateReq req, User user) {
        if (req == null || req.getAgentId() == null || req.getAgentId() < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Agent id is required");
        }
        Integer agentId = req.getAgentId();
        permissionService.requireAdmin(agentId, user);
        return createVersionInternal(req, user);
    }

    @Override
    @Transactional
    public AgentVersionDO syncActiveVersionFromAgent(Agent agent, User user, String remark) {
        if (agent == null || agent.getId() == null) {
            return null;
        }
        AgentVersionCreateReq req = new AgentVersionCreateReq();
        req.setAgentId(agent.getId());
        req.setPromptProfile(agent.getPromptProfile());
        req.setToolConfig(agent.getToolConfig());
        req.setChatAppConfig(agent.getChatAppConfig());
        req.setRemark(remark);
        req.setActivate(Boolean.TRUE);
        return createVersionInternal(req, user);
    }

    private AgentVersionDO createVersionInternal(AgentVersionCreateReq req, User user) {
        Integer agentId = req.getAgentId();
        AgentDO currentAgent = agentDOMapper.selectByIdForUpdate(agentId);
        if (currentAgent == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Agent not found");
        }

        boolean activate = !Boolean.FALSE.equals(req.getActivate());
        String remark = normalizeRemark(req.getRemark());
        AgentVersionSnapshot snapshot = buildNormalizedSnapshot(req, currentAgent);
        String contentHash = AgentVersionSnapshotHelper.computeContentHash(snapshot);

        List<AgentVersionDO> existingVersions = agentVersionMapper.selectList(
                new LambdaQueryWrapper<AgentVersionDO>()
                        .eq(AgentVersionDO::getAgentId, agentId)
                        .orderByDesc(AgentVersionDO::getVersion));

        AgentVersionDO matched = findMatchingVersion(existingVersions, contentHash);
        if (matched != null) {
            if (activate && !ACTIVE.equals(matched.getStatus())) {
                promoteExistingVersion(currentAgent, matched, user);
            }
            matched.setCreated(Boolean.FALSE);
            return matched;
        }

        int nextVersion = existingVersions.stream()
                .map(AgentVersionDO::getVersion)
                .filter(Objects::nonNull)
                .max(Integer::compareTo)
                .orElse(0) + 1;

        if (activate) {
            demoteActiveVersions(agentId, null);
        }

        AgentVersionDO created = new AgentVersionDO();
        created.setAgentId(agentId.longValue());
        created.setVersion(nextVersion);
        created.setStatus(activate ? ACTIVE : SNAPSHOT);
        created.setSnapshot(JsonUtil.toString(snapshot));
        created.setRemark(remark);
        created.setContentHash(contentHash);
        created.setCreatedBy(user == null ? "system" : user.getName());
        created.setCreatedAt(new Date());

        try {
            agentVersionMapper.insert(created);
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Concurrent version creation conflict; please retry", e);
        }

        if (activate) {
            syncSnapshotToAgent(currentAgent, snapshot, user);
            agentService.refreshAgentExamples(agentId);
        }

        created.setCreated(Boolean.TRUE);
        return created;
    }

    @Override
    @Transactional
    public AgentVersionDO activateVersion(Integer agentId, Integer version, User user) {
        validateVersionKey(agentId, version);
        permissionService.requireAdmin(agentId, user);
        AgentDO currentAgent = agentDOMapper.selectByIdForUpdate(agentId);
        if (currentAgent == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Agent not found");
        }
        AgentVersionDO target = getVersion(agentId, version, true);
        if (ACTIVE.equals(target.getStatus())) {
            target.setCreated(Boolean.FALSE);
            return target;
        }
        promoteExistingVersion(currentAgent, target, user);
        target.setCreated(Boolean.FALSE);
        return target;
    }

    @Override
    @Transactional
    public AgentVersionDO createInitialVersion(Agent agent, User user) {
        if (agent == null || agent.getId() == null) {
            return null;
        }
        AgentVersionSnapshot raw = new AgentVersionSnapshot();
        raw.setPromptProfile(agent.getPromptProfile());
        raw.setToolConfig(agent.getToolConfig());
        raw.setChatAppConfig(agent.getChatAppConfig());
        AgentVersionSnapshot normalized = AgentVersionSnapshotHelper.normalizeSnapshot(raw);
        String contentHash = AgentVersionSnapshotHelper.computeContentHash(normalized);

        AgentVersionDO initial = new AgentVersionDO();
        initial.setAgentId(agent.getId().longValue());
        initial.setVersion(1);
        initial.setStatus(ACTIVE);
        initial.setSnapshot(JsonUtil.toString(normalized));
        initial.setRemark("初始版本");
        initial.setContentHash(contentHash);
        initial.setCreatedBy(user == null ? "system" : user.getName());
        initial.setCreatedAt(new Date());
        agentVersionMapper.insert(initial);
        initial.setCreated(Boolean.TRUE);
        return initial;
    }

    private void promoteExistingVersion(AgentDO currentAgent, AgentVersionDO target, User user) {
        Integer agentId = currentAgent.getId();
        AgentVersionSnapshot targetSnapshot = resolveSnapshotForActivation(target, currentAgent);
        demoteActiveVersions(agentId, target.getVersion());
        agentVersionMapper.update(null,
                new UpdateWrapper<AgentVersionDO>()
                        .eq("id", target.getId())
                        .set("status", ACTIVE));
        target.setStatus(ACTIVE);
        syncSnapshotToAgent(currentAgent, targetSnapshot, user);
        agentService.refreshAgentExamples(agentId);
    }

    private void demoteActiveVersions(Integer agentId, Integer excludeVersion) {
        UpdateWrapper<AgentVersionDO> wrapper = new UpdateWrapper<AgentVersionDO>()
                .eq("agent_id", agentId)
                .eq("status", ACTIVE)
                .set("status", SNAPSHOT);
        if (excludeVersion != null) {
            wrapper.ne("version", excludeVersion);
        }
        agentVersionMapper.update(null, wrapper);
    }

    private AgentVersionSnapshot buildNormalizedSnapshot(AgentVersionCreateReq req,
            AgentDO currentAgent) {
        VisualConfig existingVisual =
                JsonUtil.toObject(currentAgent.getVisualConfig(), VisualConfig.class);
        String promptProfile = req.getPromptProfile() != null
                ? req.getPromptProfile()
                : AgentVersionSnapshotHelper.normalizePromptProfile(null, existingVisual);
        String toolConfig = req.getToolConfig() != null
                ? req.getToolConfig()
                : currentAgent.getToolConfig();
        Map<String, ChatApp> chatAppConfig = req.getChatAppConfig();
        if (chatAppConfig == null) {
            chatAppConfig = JsonUtil.toMap(
                    currentAgent.getChatModelConfig(), String.class, ChatApp.class);
        }
        AgentVersionSnapshot raw = new AgentVersionSnapshot();
        raw.setPromptProfile(promptProfile);
        raw.setToolConfig(toolConfig);
        raw.setChatAppConfig(chatAppConfig);
        return AgentVersionSnapshotHelper.normalizeSnapshot(raw);
    }

    private AgentVersionSnapshot resolveSnapshotForActivation(AgentVersionDO target,
            AgentDO currentAgent) {
        AgentVersionSnapshot parsed = readSnapshot(target);
        if (!AgentVersionSnapshotHelper.hasChatAppConfig(target.getSnapshot())) {
            Map<String, ChatApp> fallbackApps = JsonUtil.toMap(
                    currentAgent.getChatModelConfig(), String.class, ChatApp.class);
            parsed.setChatAppConfig(fallbackApps);
        }
        return AgentVersionSnapshotHelper.normalizeSnapshot(parsed);
    }

    private void syncSnapshotToAgent(AgentDO currentAgent, AgentVersionSnapshot snapshot,
            User user) {
        String mergedToolConfig = AgentVersionSnapshotHelper.mergeToolConfigTools(
                currentAgent.getToolConfig(), snapshot.getToolConfig());
        VisualConfig existingVisual =
                JsonUtil.toObject(currentAgent.getVisualConfig(), VisualConfig.class);
        VisualConfig mergedVisual = AgentVersionSnapshotHelper.mergePromptProfile(
                existingVisual, snapshot.getPromptProfile());
        String chatModelConfigJson = JsonUtil.toString(snapshot.getChatAppConfig());

        UpdateWrapper<AgentDO> update = new UpdateWrapper<>();
        update.eq("id", currentAgent.getId())
                .set("tool_config", mergedToolConfig)
                .set("visual_config", JsonUtil.toString(mergedVisual))
                .set("chat_model_config", chatModelConfigJson)
                .set("updated_by", user == null ? "system" : user.getName())
                .set("updated_at", new Date());
        agentDOMapper.update(null, update);
    }

    private AgentVersionDO findMatchingVersion(List<AgentVersionDO> versions, String contentHash) {
        if (versions == null || versions.isEmpty()) {
            return null;
        }
        for (AgentVersionDO version : versions) {
            String existingHash = version.getContentHash();
            if (!StringUtils.hasText(existingHash)
                    && AgentVersionSnapshotHelper.hasChatAppConfig(version.getSnapshot())) {
                AgentVersionSnapshot parsed =
                        AgentVersionSnapshotHelper.parseSnapshot(version.getSnapshot());
                if (parsed != null) {
                    existingHash = AgentVersionSnapshotHelper.computeContentHash(parsed);
                }
            }
            if (Objects.equals(contentHash, existingHash)) {
                return version;
            }
        }
        return null;
    }

    private AgentVersionDO getActiveVersion(Integer agentId) {
        return agentVersionMapper.selectOne(new LambdaQueryWrapper<AgentVersionDO>()
                .eq(AgentVersionDO::getAgentId, agentId)
                .eq(AgentVersionDO::getStatus, ACTIVE));
    }

    private AgentVersionDO getVersion(Integer agentId, Integer version, boolean forUpdate) {
        AgentVersionDO result = forUpdate
                ? agentVersionMapper.selectByAgentAndVersionForUpdate(agentId.longValue(), version)
                : agentVersionMapper.selectOne(
                        new LambdaQueryWrapper<AgentVersionDO>()
                                .eq(AgentVersionDO::getAgentId, agentId)
                                .eq(AgentVersionDO::getVersion, version));
        if (result == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Agent version not found");
        }
        return result;
    }

    private AgentVersionSnapshot readSnapshot(AgentVersionDO version) {
        AgentVersionSnapshot snapshot =
                AgentVersionSnapshotHelper.parseSnapshot(version.getSnapshot());
        if (snapshot == null) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR,
                    "Agent version snapshot is invalid");
        }
        return snapshot;
    }

    private AgentVersionDO copyWithoutSnapshot(AgentVersionDO source) {
        AgentVersionDO meta = new AgentVersionDO();
        meta.setId(source.getId());
        meta.setAgentId(source.getAgentId());
        meta.setVersion(source.getVersion());
        meta.setStatus(source.getStatus());
        meta.setRemark(source.getRemark());
        meta.setContentHash(source.getContentHash());
        meta.setCreatedBy(source.getCreatedBy());
        meta.setCreatedAt(source.getCreatedAt());
        return meta;
    }

    private String normalizeRemark(String remark) {
        if (!StringUtils.hasText(remark)) {
            return null;
        }
        String trimmed = remark.trim();
        if (trimmed.length() > MAX_REMARK_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Remark must not exceed " + MAX_REMARK_LENGTH + " characters");
        }
        return trimmed;
    }

    private void validateAgentId(Integer agentId) {
        if (agentId == null || agentId < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Positive agent id is required");
        }
    }

    private void validateVersionKey(Integer agentId, Integer version) {
        if (agentId == null || agentId < 1 || version == null || version < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Agent id and positive version are required");
        }
    }
}
