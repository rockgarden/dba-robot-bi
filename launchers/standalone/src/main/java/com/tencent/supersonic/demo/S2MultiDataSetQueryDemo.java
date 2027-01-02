package com.tencent.supersonic.demo;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import com.alibaba.fastjson.JSONObject;
import com.google.common.collect.Lists;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.agent.AgentToolType;
import com.tencent.supersonic.chat.server.agent.DatasetTool;
import com.tencent.supersonic.chat.server.agent.ToolConfig;
import com.tencent.supersonic.chat.server.executor.PlainTextExecutor;
import com.tencent.supersonic.chat.server.parser.NL2SQLParser;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.enums.AppModule;
import com.tencent.supersonic.common.util.ChatAppManager;
import com.tencent.supersonic.headless.chat.parser.llm.OnePassSCSqlGenStrategy;

import lombok.extern.slf4j.Slf4j;

@Component
@Slf4j
@Order(10)
public class S2MultiDataSetQueryDemo extends S2BaseDemo {

    private static final String AGENT_NAME = "多数据集查询助手";

    public S2MultiDataSetQueryDemo(DemoSupport demoSupport) {
        super(demoSupport);
    }

    public void doRun() {
        Agent agent = new Agent();
        agent.setName(AGENT_NAME);
        agent.setDescription("支持跨超音数、企业、歌手等多数据集进行查询分析");
        agent.setStatus(1);
        agent.setEnableSearch(1);

        // configure tools
        ToolConfig toolConfig = new ToolConfig();
        DatasetTool datasetTool = new DatasetTool();
        datasetTool.setId("1");
        datasetTool.setName("多数据集查询");
        datasetTool.setType(AgentToolType.DATASET);
        List<Long> dataSetIds = dataSetService.getDataSets(
                Lists.newArrayList("超音数数据集", "企业数据集", "歌手数据集", S2DeptBudgetDemo.DATASET_NAME),
                defaultUser).stream()
                .map(dataSet -> dataSet == null ? null : dataSet.getId())
                .filter(id -> id != null).collect(Collectors.toList());
        datasetTool.setDataSetIds(dataSetIds);
        toolConfig.getTools().add(datasetTool);
        agent.setToolConfig(JSONObject.toJSONString(toolConfig));
        agent.setExamples(Lists.newArrayList("利润最高的品牌top 3？统计歌手数据集的歌手数量？访问过超音数的部门有哪些？","杭州有多少辆出租车？"));

        // configure chat apps
        Map<String, ChatApp> chatAppConfig = new HashMap<>(ChatAppManager.getAllApps(AppModule.CHAT));
        chatAppConfig.values().forEach(app -> app.setChatModelId(demoChatModel.getId()));
        chatAppConfig.get(PlainTextExecutor.APP_KEY).setEnable(false);
        chatAppConfig.get(OnePassSCSqlGenStrategy.APP_KEY).setEnable(true);
        chatAppConfig.get(NL2SQLParser.APP_KEY_QUERY_PLANNER).setEnable(true);
        chatAppConfig.get(NL2SQLParser.APP_KEY_QUERY_PLANNER).setIntercept(true);
        chatAppConfig.get(NL2SQLParser.APP_KEY_QUERY_DECOMPOSE).setEnable(false);
        chatAppConfig.get(NL2SQLParser.APP_KEY_DECOMPOSE_NECESSITY).setEnable(false);
        agent.setChatAppConfig(chatAppConfig);
        agent.setAdmins(Lists.newArrayList("jack"));
        agent.setViewers(Lists.newArrayList("alice", "tom"));
        agentService.createAgent(agent, defaultUser);
    }

    @Override
    protected boolean checkNeedToRun() {
        List<Agent> agents = agentService.getAgents();
        for (Agent existing : agents) {
            if (AGENT_NAME.equals(existing.getName())) {
                ensureDatasetToolName(AGENT_NAME, "多数据集查询");
                ensureDeptBudgetDataSetAttached(existing);
                return false;
            }
        }
        return true;
    }

    private void ensureDeptBudgetDataSetAttached(Agent existing) {
        try {
            List<Long> budgetIds = dataSetService.getDataSets(
                    Lists.newArrayList(S2DeptBudgetDemo.DATASET_NAME), defaultUser).stream()
                    .map(ds -> ds == null ? null : ds.getId())
                    .filter(id -> id != null)
                    .collect(Collectors.toList());
            if (budgetIds.isEmpty() || existing.getToolConfig() == null) {
                return;
            }
            Long budgetId = budgetIds.get(0);
            JSONObject toolConfigJson = JSONObject.parseObject(existing.getToolConfig());
            if (toolConfigJson == null) {
                return;
            }
            com.alibaba.fastjson.JSONArray tools = toolConfigJson.getJSONArray("tools");
            if (tools == null) {
                return;
            }
            boolean updated = false;
            for (int i = 0; i < tools.size(); i++) {
                JSONObject toolObj = tools.getJSONObject(i);
                if (toolObj != null && "DATASET".equalsIgnoreCase(toolObj.getString("type"))) {
                    com.alibaba.fastjson.JSONArray ids = toolObj.getJSONArray("dataSetIds");
                    if (ids != null) {
                        boolean exists = false;
                        for (int j = 0; j < ids.size(); j++) {
                            if (budgetId.equals(ids.getLong(j))) {
                                exists = true;
                                break;
                            }
                        }
                        if (!exists) {
                            ids.add(budgetId);
                            updated = true;
                        }
                    }
                }
            }
            if (updated) {
                existing.setToolConfig(toolConfigJson.toJSONString());
                agentService.updateAgent(existing, defaultUser);
                log.info("Attached {} (id={}) to existing agent '{}'",
                        S2DeptBudgetDemo.DATASET_NAME, budgetId, AGENT_NAME);
            }
        } catch (Exception e) {
            log.warn("Failed to auto-attach {} to existing agent '{}': {}",
                    S2DeptBudgetDemo.DATASET_NAME, AGENT_NAME, e.getMessage());
        }
    }

}
