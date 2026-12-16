import { ArrowLeftOutlined } from '@ant-design/icons';
import { Modal, Switch, message } from 'antd';
import { useState } from 'react';
import styles from './style.less';
import { AgentType } from './type';
import AgentForm from './AgentForm';
import { updateAgentNonVersionedFields } from './service';

type Props = {
  currentAgent?: AgentType;
  onSaveAgent: (agent: AgentType, noTip?: boolean) => Promise<void>;
  onRefreshAgent: (agentId: number) => Promise<void>;
  goBack: () => void;
};

const AgentDetail: React.FC<Props> = ({ currentAgent, onSaveAgent, onRefreshAgent, goBack }) => {
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const handleStatusChange = async (value: boolean) => {
    if (!currentAgent) {
      return;
    }
    const nextStatus = value ? 1 : 0;
    if (currentAgent.id) {
      const { code } = await updateAgentNonVersionedFields({
        id: currentAgent.id,
        status: nextStatus,
      });
      if (code === 200) {
        await onRefreshAgent(currentAgent.id);
      } else {
        message.error('状态更新失败');
      }
      return;
    }
    await onSaveAgent({ ...currentAgent, status: nextStatus }, true);
  };

  const handleBackClick = () => {
    if (hasUnsavedChanges) {
      Modal.confirm({
        title: '有未保存的配置修改',
        content: '离开当前页面将丢失尚未保存的修改，确定要返回助理列表吗？',
        okText: '放弃修改并返回',
        cancelText: '留在当前页',
        onOk: () => goBack(),
      });
      return;
    }
    goBack();
  };

  return (
    <div className={styles.toolsSection}>
      <div className={styles.toolsSectionTitleBar}>
        <ArrowLeftOutlined className={styles.backIcon} onClick={handleBackClick} />
        <div className={styles.agentTitle}>{currentAgent?.name || '新建助理'}</div>
        {currentAgent?.id && (
          <div className={styles.toggleStatus}>
            {currentAgent?.status === 0 ? '已禁用' : <span className={styles.online}>已启用</span>}
            <span
              onClick={(e) => {
                e.stopPropagation();
              }}
            >
              <Switch
                size="small"
                checked={currentAgent?.status !== 0}
                onChange={handleStatusChange}
              />
            </span>
          </div>
        )}
      </div>
      <div className={styles.basicInfo}>
        <AgentForm
          onSaveAgent={onSaveAgent}
          onRefreshAgent={onRefreshAgent}
          editAgent={currentAgent}
          onDirtyChange={setHasUnsavedChanges}
        />
      </div>
    </div>
  );
};

export default AgentDetail;
