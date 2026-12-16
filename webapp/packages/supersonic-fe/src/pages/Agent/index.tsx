import { message } from 'antd';
import { useEffect, useState } from 'react';
import { history, useLocation } from '@umijs/max';
import AgentsSection from './AgentsSection';
import { deleteAgent, getAgentList, saveAgent } from './service';
import styles from './style.less';
import AgentDetail from './AgentDetail';
import { AgentType } from './type';

const Agent = () => {
  const [agents, setAgents] = useState<AgentType[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentAgent, setCurrentAgent] = useState<AgentType>();
  const [showDetail, setShowDetail] = useState<boolean>(false);
  const location = useLocation();

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    if (searchParams.get('action') === 'create') {
      setCurrentAgent(undefined);
      setShowDetail(true);
      history.replace('/agent');
    }
  }, [location.search]);

  const updateData = async () => {
    setLoading(true);
    try {
      const agentList = await getAgentList();
      setAgents(agentList);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '获取助理列表失败');
    } finally {
      setLoading(false);
    }
  };

  const refreshAgent = async (agentId: number) => {
    const agentList = await getAgentList();
    setAgents(agentList);
    const refreshedAgent = agentList.find((agent) => agent.id === agentId);
    if (refreshedAgent) {
      setCurrentAgent(refreshedAgent);
    }
  };

  useEffect(() => {
    updateData();
  }, []);

  const onSaveAgent = async (agent: AgentType, noTip?: boolean) => {
    const { data, code } = await saveAgent(agent);
    if (code === 200) {
      setCurrentAgent({
        ...data,
      });
      updateData();
    }
    if (!noTip) {
      message.success('保存成功');
    }
  };

  const onDeleteAgent = async (id: number) => {
    await deleteAgent(id);
    message.success('删除成功');
    updateData();
  };

  return (
    <div className={styles.agent}>
      {!showDetail ? (
        <AgentsSection
          agents={agents}
          loading={loading}
          onSelectAgent={(agent) => {
            setCurrentAgent(agent);
            setShowDetail(true);
          }}
          onDeleteAgent={onDeleteAgent}
          onSaveAgent={onSaveAgent}
          onCreatBtnClick={() => {
            setCurrentAgent(undefined);
            setShowDetail(true);
          }}
        />
      ) : (
        <AgentDetail
          currentAgent={currentAgent}
          onSaveAgent={onSaveAgent}
          onRefreshAgent={refreshAgent}
          goBack={() => {
            setShowDetail(false);
            setCurrentAgent(undefined);
          }}
        />
      )}
    </div>
  );
};

export default Agent;
