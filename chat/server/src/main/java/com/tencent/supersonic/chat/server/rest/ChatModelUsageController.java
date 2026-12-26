package com.tencent.supersonic.chat.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.service.AgentService;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.ChatModelUsageResp;
import com.tencent.supersonic.common.pojo.ChatModelUsageResp.AgentUsage;
import com.tencent.supersonic.common.pojo.ChatModelUsageResp.AppUsage;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.AuthType;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 查询各对话大模型被助理引用的情况（放在 chat-server 以避免 headless-server 反向依赖 chat-server）。
 */
@RestController
@RequestMapping("/api/chat/model")
public class ChatModelUsageController {

    @Autowired
    private AgentService agentService;

    @GetMapping("/usages")
    public Map<Integer, ChatModelUsageResp> getModelUsages(
            HttpServletRequest httpServletRequest, HttpServletResponse httpServletResponse) {
        User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
        if (user == null) {
            throw new InvalidPermissionException("请先登录后再查看模型引用情况");
        }
        List<Agent> agents = agentService.getAgents(user, AuthType.VIEWER);
        return aggregateUsages(agents);
    }

    static Map<Integer, ChatModelUsageResp> aggregateUsages(List<Agent> agents) {
        Map<Integer, ChatModelUsageResp> result = new LinkedHashMap<>();
        if (agents == null || agents.isEmpty()) {
            return result;
        }
        List<Agent> sortedAgents = new ArrayList<>(agents);
        sortedAgents.sort(Comparator.comparing(
                Agent::getId, Comparator.nullsLast(Comparator.naturalOrder())));

        for (Agent agent : sortedAgents) {
            if (agent == null || agent.getChatAppConfig() == null) {
                continue;
            }
            Map<Integer, List<AppUsage>> appsByModelId = new LinkedHashMap<>();
            for (Map.Entry<String, ChatApp> entry : agent.getChatAppConfig().entrySet()) {
                ChatApp app = entry.getValue();
                if (app == null || app.getChatModelId() == null) {
                    continue;
                }
                String appKey = entry.getKey();
                String appName = StringUtils.isNotBlank(app.getName()) ? app.getName() : appKey;
                appsByModelId.computeIfAbsent(app.getChatModelId(), k -> new ArrayList<>())
                        .add(AppUsage.builder()
                                .appKey(appKey)
                                .appName(appName)
                                .enable(app.isEnable())
                                .build());
            }

            for (Map.Entry<Integer, List<AppUsage>> entry : appsByModelId.entrySet()) {
                Integer modelId = entry.getKey();
                List<AppUsage> apps = entry.getValue();
                apps.sort(Comparator.comparing(AppUsage::isEnable).reversed()
                        .thenComparing(AppUsage::getAppKey,
                                Comparator.nullsLast(Comparator.naturalOrder())));

                ChatModelUsageResp usage = result.computeIfAbsent(modelId,
                        id -> ChatModelUsageResp.builder().modelId(id).build());
                usage.getAgents().add(AgentUsage.builder()
                        .agentId(agent.getId())
                        .agentName(agent.getName())
                        .agentStatus(agent.getStatus())
                        .apps(apps)
                        .build());
                usage.setAgentCount(usage.getAgentCount() + 1);
                for (AppUsage app : apps) {
                    if (app.isEnable()) {
                        usage.setEnabledAppCount(usage.getEnabledAppCount() + 1);
                    } else {
                        usage.setDisabledAppCount(usage.getDisabledAppCount() + 1);
                    }
                }
            }
        }
        return result;
    }
}
