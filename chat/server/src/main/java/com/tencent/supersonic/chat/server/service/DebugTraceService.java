package com.tencent.supersonic.chat.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.tencent.supersonic.chat.api.pojo.response.QueryDebugTraceResp;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatDebugTraceDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatQueryDO;
import com.tencent.supersonic.chat.server.persistence.mapper.ChatDebugTraceMapper;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.trace.TraceNode;
import com.tencent.supersonic.common.util.JsonUtil;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/**
 * Append-only phase storage and authorized query service for QA pipeline debug traces.
 * Automatically falls back to a bounded in-memory LRU cache if the DDL table is not yet present.
 */
@Slf4j
@Service
public class DebugTraceService {

    static final int MAX_TRACE_JSON_CHARS = 512 * 1024;

    private final Cache<Long, List<TraceNode>> fallbackCache = Caffeine.newBuilder()
            .maximumSize(500)
            .expireAfterWrite(1, TimeUnit.HOURS)
            .build();

    @Autowired(required = false)
    private ChatDebugTraceMapper chatDebugTraceMapper;

    @Autowired(required = false)
    private ChatManageService chatManageService;

    @Autowired(required = false)
    private AgentVersionPermissionService agentVersionPermissionService;

    public void savePhase(Long queryId, String phase, TraceNode root) {
        if (queryId == null || StringUtils.isBlank(phase) || root == null) {
            return;
        }
        String json = serializeWithSizeLimit(root);
        if (StringUtils.isBlank(json)) {
            return;
        }
        if (chatDebugTraceMapper != null) {
            try {
                ChatDebugTraceDO record = new ChatDebugTraceDO();
                record.setQuestionId(queryId);
                record.setPhase(phase);
                record.setTraceJson(json);
                record.setCreateTime(new Date());
                chatDebugTraceMapper.insert(record);
                return;
            } catch (Exception e) {
                log.warn("Failed to persist debug trace to DB for queryId={}, phase={}, falling back to memory cache: {}",
                        queryId, phase, e.getMessage());
            }
        }
        TraceNode copy = JsonUtil.toObject(json, TraceNode.class);
        if (copy != null) {
            List<TraceNode> list = fallbackCache.get(queryId,
                    k -> Collections.synchronizedList(new ArrayList<>()));
            if (list != null) {
                list.add(copy);
            }
        }
    }

    public QueryDebugTraceResp getDebugTrace(Long queryId, User user) {
        if (queryId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "queryId is required");
        }
        ChatQueryDO chatQueryDO = chatManageService == null
                ? null : chatManageService.getChatQueryDO(queryId);
        if (chatQueryDO == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Query not found");
        }
        checkViewPermission(chatQueryDO, user);

        List<TraceNode> phases = loadPhases(queryId);
        Map<String, TraceNode> latestByStage = latestPhasesByStage(phases);
        long totalCostMs = latestByStage.values().stream()
                .mapToLong(TraceNode::getCostMs).sum();
        String status = deriveOverallStatus(latestByStage);
        return QueryDebugTraceResp.builder()
                .queryId(queryId)
                .agentId(chatQueryDO.getAgentId())
                .queryText(chatQueryDO.getQueryText())
                .totalCostMs(totalCostMs)
                .status(status)
                .phases(phases)
                .build();
    }

    void checkViewPermission(ChatQueryDO chatQueryDO, User user) {
        if (user == null || StringUtils.isBlank(user.getName())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Debug trace permission required");
        }
        if (user.isSuperAdmin() || Objects.equals(user.getName(), chatQueryDO.getUserName())) {
            return;
        }
        if (chatQueryDO.getAgentId() != null && agentVersionPermissionService != null) {
            agentVersionPermissionService.requireAdmin(chatQueryDO.getAgentId(), user);
            return;
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Debug trace permission required");
    }

    private List<TraceNode> loadPhases(Long queryId) {
        List<TraceNode> result = new ArrayList<>();
        if (chatDebugTraceMapper != null) {
            try {
                List<ChatDebugTraceDO> rows = chatDebugTraceMapper.selectList(
                        new LambdaQueryWrapper<ChatDebugTraceDO>()
                                .eq(ChatDebugTraceDO::getQuestionId, queryId)
                                .orderByAsc(ChatDebugTraceDO::getId));
                if (!CollectionUtils.isEmpty(rows)) {
                    for (ChatDebugTraceDO row : rows) {
                        TraceNode node = JsonUtil.toObject(row.getTraceJson(), TraceNode.class);
                        if (node != null) {
                            result.add(node);
                        }
                    }
                }
            } catch (Exception e) {
                log.warn("Failed to query debug trace from DB for queryId={}: {}",
                        queryId, e.getMessage());
            }
        }
        List<TraceNode> cached = fallbackCache.getIfPresent(queryId);
        if (!CollectionUtils.isEmpty(cached)) {
            Set<String> seenKeys = new HashSet<>();
            for (TraceNode existing : result) {
                seenKeys.add(phaseDedupKey(existing));
            }
            boolean mergedAny = false;
            synchronized (cached) {
                for (TraceNode cachedNode : cached) {
                    if (cachedNode != null && seenKeys.add(phaseDedupKey(cachedNode))) {
                        result.add(cachedNode);
                        mergedAny = true;
                    }
                }
            }
            if (mergedAny && result.size() > 1) {
                result.sort(Comparator.comparingLong(TraceNode::getStartTime));
            }
        }
        return result;
    }

    private String phaseDedupKey(TraceNode node) {
        if (node == null) {
            return "";
        }
        return StringUtils.defaultString(node.getId()) + "|"
                + StringUtils.defaultString(node.getStage()) + "|"
                + node.getStartTime() + "|"
                + node.getCostMs();
    }

    private Map<String, TraceNode> latestPhasesByStage(List<TraceNode> phases) {
        Map<String, TraceNode> latestByStage = new LinkedHashMap<>();
        if (CollectionUtils.isEmpty(phases)) {
            return latestByStage;
        }
        int index = 0;
        for (TraceNode phase : phases) {
            if (phase == null) {
                continue;
            }
            String key = StringUtils.isNotBlank(phase.getStage())
                    ? phase.getStage() : "PHASE_" + (index++);
            latestByStage.put(key, phase);
        }
        return latestByStage;
    }

    private String deriveOverallStatus(Map<String, TraceNode> latestByStage) {
        if (latestByStage == null || latestByStage.isEmpty()) {
            return "EMPTY";
        }
        boolean hasFailed = latestByStage.values().stream()
                .anyMatch(phase -> phase.getStatus() == TraceNode.TraceStatus.FAILED);
        if (hasFailed) {
            return "FAILED";
        }
        boolean hasPartialDecomposition = latestByStage.values().stream()
                .anyMatch(phase -> phase.getAttrs() != null
                        && ("PARTIAL".equals(phase.getAttrs().get("decompositionStatus"))
                                || "PARTIAL_SUCCESS".equals(
                                        phase.getAttrs().get("overallStatus"))));
        if (hasPartialDecomposition) {
            return "PARTIAL";
        }
        boolean hasIntercepted = latestByStage.values().stream()
                .anyMatch(phase -> phase.getStatus() == TraceNode.TraceStatus.INTERCEPTED);
        return hasIntercepted ? "INTERCEPTED" : "SUCCESS";
    }

    String serializeWithSizeLimit(TraceNode root) {
        String json = JsonUtil.toString(root);
        if (json == null || json.length() <= MAX_TRACE_JSON_CHARS) {
            return json;
        }
        TraceNode trimmed = JsonUtil.toObject(json, TraceNode.class);
        if (trimmed == null) {
            return null;
        }
        stripLlmPayloads(trimmed);
        return JsonUtil.toString(trimmed);
    }

    private void stripLlmPayloads(TraceNode node) {
        if (node == null) {
            return;
        }
        if (!CollectionUtils.isEmpty(node.getArtifacts())) {
            for (TraceNode.TraceArtifact art : node.getArtifacts()) {
                if ("llm_io".equals(art.getType())) {
                    art.setData("...(omitted due to trace size limit)");
                }
            }
        }
        if (!CollectionUtils.isEmpty(node.getChildren())) {
            node.getChildren().forEach(this::stripLlmPayloads);
        }
    }
}
