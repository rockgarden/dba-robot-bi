package com.tencent.supersonic.chat.server.service.impl;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import com.alibaba.fastjson.serializer.SerializerFeature;
import com.tencent.supersonic.chat.server.agent.VisualConfig;
import com.tencent.supersonic.chat.server.pojo.AgentVersionDiffResp;
import com.tencent.supersonic.chat.server.pojo.AgentVersionSnapshot;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.util.JsonUtil;
import org.springframework.http.HttpStatus;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

/**
 * Utility for normalizing, validating, hashing, merging, and diffing whole-bundle
 * AgentVersionSnapshot instances.
 */
public final class AgentVersionSnapshotHelper {

    private AgentVersionSnapshotHelper() {
    }

    public static String normalizePromptProfile(String promptProfile, VisualConfig visualConfig) {
        String value = promptProfile;
        if (value == null && visualConfig != null) {
            value = visualConfig.getPromptProfile();
        }
        return value == null ? "" : value.trim();
    }

    /**
     * Extract canonical JSON containing only the output-affecting `tools` array from toolConfig,
     * stripping UI display flags such as `simpleMode` and `debugMode`.
     */
    public static String canonicalizeToolConfig(String toolConfig) {
        List<Object> tools = extractToolsList(toolConfig);
        Map<String, Object> canonical = new LinkedHashMap<>();
        canonical.put("tools", tools);
        return JSON.toJSONString(canonical, SerializerFeature.MapSortField);
    }

    public static List<Object> extractToolsList(String toolConfig) {
        if (!StringUtils.hasText(toolConfig)) {
            return Collections.emptyList();
        }
        try {
            JSONObject obj = JSON.parseObject(toolConfig);
            if (obj == null) {
                return Collections.emptyList();
            }
            JSONArray tools = obj.getJSONArray("tools");
            if (tools == null) {
                return Collections.emptyList();
            }
            return tools;
        } catch (Exception e) {
            return Collections.emptyList();
        }
    }

    /**
     * Merge snapshot `tools` onto existing s2_agent.tool_config while preserving UI display flags
     * (`simpleMode`, `debugMode`, etc.).
     */
    public static String mergeToolConfigTools(String existingToolConfig, String snapshotToolConfig) {
        JSONObject base = new JSONObject();
        if (StringUtils.hasText(existingToolConfig)) {
            try {
                JSONObject parsed = JSON.parseObject(existingToolConfig);
                if (parsed != null) {
                    base.putAll(parsed);
                }
            } catch (Exception ignored) {
                // ignore malformed legacy JSON
            }
        }
        base.put("tools", extractToolsList(snapshotToolConfig));
        return base.toJSONString();
    }

    /**
     * Merge snapshot `promptProfile` onto existing VisualConfig while preserving non-versioned
     * display metadata (`enableSimpleMode`, `showDebugInfo`, `categoryLabel`). Category label is
     * explicitly saved outside the version bundle, so version activation/conversion must not drop it.
     */
    public static VisualConfig mergePromptProfile(VisualConfig existingVisualConfig,
            String snapshotPromptProfile) {
        VisualConfig merged = new VisualConfig();
        if (existingVisualConfig != null) {
            merged.setEnableSimpleMode(existingVisualConfig.getEnableSimpleMode());
            merged.setShowDebugInfo(existingVisualConfig.getShowDebugInfo());
            merged.setCategoryLabel(existingVisualConfig.getCategoryLabel());
        }
        merged.setPromptProfile(normalizePromptProfile(snapshotPromptProfile, null));
        return merged;
    }

    /**
     * Normalize ChatApp map into a sorted map containing only canonical persistent fields
     * and validate parameter bounds.
     */
    public static Map<String, ChatApp> normalizeAndValidateChatAppConfig(
            Map<String, ChatApp> rawChatAppConfig) {
        Map<String, ChatApp> result = new TreeMap<>();
        if (rawChatAppConfig == null || rawChatAppConfig.isEmpty()) {
            return result;
        }
        for (Map.Entry<String, ChatApp> entry : rawChatAppConfig.entrySet()) {
            String appKey = entry.getKey();
            ChatApp source = entry.getValue();
            if (!StringUtils.hasText(appKey) || source == null) {
                continue;
            }
            validateChatApp(appKey, source);
            ChatApp canonical = ChatApp.builder()
                    .name(source.getName())
                    .description(source.getDescription())
                    .prompt(normalizePrompt(source.getPrompt()))
                    .enable(source.isEnable())
                    .intercept(source.getIntercept())
                    .resultCorrectionEnabled(source.getResultCorrectionEnabled())
                    .chatModelId(source.getChatModelId())
                    .temperature(source.getTemperature())
                    .selfConsistencyNumber(source.getSelfConsistencyNumber())
                    .build();
            result.put(appKey, canonical);
        }
        return result;
    }

    public static void validateChatApp(String appKey, ChatApp app) {
        if (app == null) {
            return;
        }
        if (app.getTemperature() != null
                && (app.getTemperature() < 0.0 || app.getTemperature() > 2.0)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    appKey + ": Temperature must be between 0.0 and 2.0");
        }
        if (app.getSelfConsistencyNumber() != null
                && (app.getSelfConsistencyNumber() < 1 || app.getSelfConsistencyNumber() > 10)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    appKey + ": Self-consistency number must be between 1 and 10");
        }
    }

    public static AgentVersionSnapshot normalizeSnapshot(AgentVersionSnapshot raw) {
        AgentVersionSnapshot normalized = new AgentVersionSnapshot();
        if (raw == null) {
            normalized.setPromptProfile("");
            normalized.setToolConfig(canonicalizeToolConfig(null));
            normalized.setChatAppConfig(new TreeMap<>());
            return normalized;
        }
        normalized.setPromptProfile(
                normalizePromptProfile(raw.getPromptProfile(), raw.getVisualConfig()));
        normalized.setToolConfig(canonicalizeToolConfig(raw.getToolConfig()));
        normalized.setChatAppConfig(normalizeAndValidateChatAppConfig(raw.getChatAppConfig()));
        return normalized;
    }

    /**
     * Build a canonical behavioral map used both for SHA-256 content hashing and equality checks.
     * Excludes purely cosmetic fields (e.g. ChatApp name/description) so hash reflects output behavior.
     */
    public static Map<String, Object> toBehavioralMap(AgentVersionSnapshot snapshot) {
        AgentVersionSnapshot normalized = normalizeSnapshot(snapshot);
        Map<String, Object> root = new LinkedHashMap<>();
        root.put("promptProfile", normalized.getPromptProfile());
        root.put("tools", extractToolsList(normalized.getToolConfig()));
        Map<String, Object> apps = new TreeMap<>();
        for (Map.Entry<String, ChatApp> entry : normalized.getChatAppConfig().entrySet()) {
            apps.put(entry.getKey(), toChatAppBehavioralMap(entry.getValue()));
        }
        root.put("chatAppConfig", apps);
        return root;
    }

    private static Map<String, Object> toChatAppBehavioralMap(ChatApp app) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("enable", app.isEnable());
        map.put("chatModelId", app.getChatModelId());
        map.put("prompt", normalizePrompt(app.getPrompt()));
        map.put("intercept", app.getIntercept());
        map.put("resultCorrectionEnabled", app.getResultCorrectionEnabled());
        map.put("temperature", app.getTemperature());
        map.put("selfConsistencyNumber", app.getSelfConsistencyNumber());
        return map;
    }

    public static String computeContentHash(AgentVersionSnapshot snapshot) {
        Map<String, Object> behavioral = toBehavioralMap(snapshot);
        String canonicalJson = JSON.toJSONString(behavioral,
                SerializerFeature.MapSortField, SerializerFeature.WriteMapNullValue);
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(canonicalJson.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 algorithm unavailable", e);
        }
    }

    public static AgentVersionDiffResp diff(Integer agentId, Integer baseVersion,
            String baseRemark, AgentVersionSnapshot baseRaw, Integer targetVersion,
            String targetRemark, AgentVersionSnapshot targetRaw) {
        AgentVersionSnapshot base = normalizeSnapshot(baseRaw);
        AgentVersionSnapshot target = normalizeSnapshot(targetRaw);

        AgentVersionDiffResp resp = new AgentVersionDiffResp();
        resp.setAgentId(agentId);
        resp.setBaseVersion(baseVersion);
        resp.setTargetVersion(targetVersion);
        resp.setBaseRemark(baseRemark);
        resp.setTargetRemark(targetRemark);

        boolean changed = false;
        if (!Objects.equals(base.getPromptProfile(), target.getPromptProfile())) {
            resp.setPromptProfileDiff(new AgentVersionDiffResp.FieldDiff(
                    base.getPromptProfile(), target.getPromptProfile()));
            changed = true;
        }
        if (!Objects.equals(base.getToolConfig(), target.getToolConfig())) {
            resp.setToolConfigDiff(new AgentVersionDiffResp.FieldDiff(
                    extractToolsList(base.getToolConfig()),
                    extractToolsList(target.getToolConfig())));
            changed = true;
        }

        Set<String> allKeys = new TreeSet<>();
        allKeys.addAll(base.getChatAppConfig().keySet());
        allKeys.addAll(target.getChatAppConfig().keySet());
        Map<String, Map<String, AgentVersionDiffResp.FieldDiff>> chatAppDiffs =
                new LinkedHashMap<>();
        for (String appKey : allKeys) {
            ChatApp baseApp = base.getChatAppConfig().get(appKey);
            ChatApp targetApp = target.getChatAppConfig().get(appKey);
            Map<String, AgentVersionDiffResp.FieldDiff> fieldDiffs = diffChatApp(baseApp, targetApp);
            if (!fieldDiffs.isEmpty()) {
                chatAppDiffs.put(appKey, fieldDiffs);
                changed = true;
            }
        }
        resp.setChatAppDiffs(chatAppDiffs);
        resp.setHasChanges(changed);
        return resp;
    }

    private static Map<String, AgentVersionDiffResp.FieldDiff> diffChatApp(ChatApp baseApp,
            ChatApp targetApp) {
        Map<String, AgentVersionDiffResp.FieldDiff> diffs = new LinkedHashMap<>();
        compareField(diffs, "enable", baseApp == null ? null : baseApp.isEnable(),
                targetApp == null ? null : targetApp.isEnable());
        compareField(diffs, "chatModelId", baseApp == null ? null : baseApp.getChatModelId(),
                targetApp == null ? null : targetApp.getChatModelId());
        compareField(diffs, "intercept", baseApp == null ? null : baseApp.getIntercept(),
                targetApp == null ? null : targetApp.getIntercept());
        compareField(diffs, "resultCorrectionEnabled",
                baseApp == null ? null : baseApp.getResultCorrectionEnabled(),
                targetApp == null ? null : targetApp.getResultCorrectionEnabled());
        compareField(diffs, "temperature", baseApp == null ? null : baseApp.getTemperature(),
                targetApp == null ? null : targetApp.getTemperature());
        compareField(diffs, "selfConsistencyNumber",
                baseApp == null ? null : baseApp.getSelfConsistencyNumber(),
                targetApp == null ? null : targetApp.getSelfConsistencyNumber());
        compareField(diffs, "prompt", baseApp == null ? "" : normalizePrompt(baseApp.getPrompt()),
                targetApp == null ? "" : normalizePrompt(targetApp.getPrompt()));
        return diffs;
    }

    private static void compareField(Map<String, AgentVersionDiffResp.FieldDiff> diffs,
            String fieldName, Object before, Object after) {
        if (!Objects.equals(before, after)) {
            diffs.put(fieldName, new AgentVersionDiffResp.FieldDiff(before, after));
        }
    }

    public static boolean hasChatAppConfig(String snapshotJson) {
        if (!StringUtils.hasText(snapshotJson)) {
            return false;
        }
        try {
            JSONObject obj = JSON.parseObject(snapshotJson);
            return obj != null && obj.containsKey("chatAppConfig");
        } catch (Exception e) {
            return false;
        }
    }

    public static AgentVersionSnapshot parseSnapshot(String snapshotJson) {
        if (!StringUtils.hasText(snapshotJson)) {
            return null;
        }
        return JsonUtil.toObject(snapshotJson, AgentVersionSnapshot.class);
    }

    private static String normalizePrompt(String prompt) {
        return prompt == null ? "" : prompt;
    }
}
