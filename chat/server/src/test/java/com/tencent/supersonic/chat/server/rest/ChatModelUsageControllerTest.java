package com.tencent.supersonic.chat.server.rest;

import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.ChatModelUsageResp;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ChatModelUsageControllerTest {

    @Test
    void aggregateUsagesGroupsAgentsAndAppsByModelId() {
        Agent agent1 = new Agent();
        agent1.setId(1);
        agent1.setName("超音数分析助手");
        agent1.setStatus(1);
        Map<String, ChatApp> apps1 = new LinkedHashMap<>();
        apps1.put("MEMORY_REVIEW", ChatApp.builder()
                .name("记忆评估").enable(false).chatModelId(1).build());
        apps1.put("S2SQL_PARSER", ChatApp.builder()
                .name("语义SQL解析").enable(true).chatModelId(1).build());
        apps1.put("DATA_INTERPRETER", ChatApp.builder()
                .name("结果数据解读").enable(true).chatModelId(2).build());
        agent1.setChatAppConfig(apps1);

        Agent agent2 = new Agent();
        agent2.setId(2);
        agent2.setName("企业分析助手");
        agent2.setStatus(1);
        Map<String, ChatApp> apps2 = new LinkedHashMap<>();
        apps2.put("QUERY_PLANNER", ChatApp.builder()
                .name("意图与问题规划").enable(true).chatModelId(1).build());
        agent2.setChatAppConfig(apps2);

        Map<Integer, ChatModelUsageResp> usages =
                ChatModelUsageController.aggregateUsages(Arrays.asList(agent2, agent1));

        assertEquals(2, usages.size());

        ChatModelUsageResp model1 = usages.get(1);
        assertNotNull(model1);
        assertEquals(2, model1.getAgentCount());
        assertEquals(2, model1.getEnabledAppCount());
        assertEquals(1, model1.getDisabledAppCount());
        assertEquals(1, model1.getAgents().get(0).getAgentId());
        assertEquals(2, model1.getAgents().get(1).getAgentId());
        // 启用的场景排在未启用之前
        assertTrue(model1.getAgents().get(0).getApps().get(0).isEnable());
        assertFalse(model1.getAgents().get(0).getApps().get(1).isEnable());

        ChatModelUsageResp model2 = usages.get(2);
        assertNotNull(model2);
        assertEquals(1, model2.getAgentCount());
        assertEquals(1, model2.getEnabledAppCount());
        assertEquals(0, model2.getDisabledAppCount());
        assertEquals("DATA_INTERPRETER", model2.getAgents().get(0).getApps().get(0).getAppKey());
    }
}
