// 桌面左侧助理栏：chat-sdk Chat/AgentList 等价移植（iconfont → 色块头像）。
// onAddAgent 缺省时内嵌「正在开发中」轻提示（legacy message.info 等价，零 antd）。
import { useEffect, useRef, useState } from 'react';
import type { AgentType } from '../types';
import { cx } from '../chat-logic';
import { AgentAvatar } from './avatar';
import { Spinner } from './spinner';

export function AgentList({
  agentList,
  currentAgent,
  loading,
  onSelectAgent,
  onAddAgent,
}: {
  agentList: AgentType[];
  currentAgent?: AgentType;
  loading: boolean;
  onSelectAgent: (agent: AgentType) => void;
  onAddAgent?: () => void;
}) {
  const [hintVisible, setHintVisible] = useState(false);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current) {
        clearTimeout(hintTimerRef.current);
      }
    };
  }, []);

  const onAdd = () => {
    if (onAddAgent) {
      onAddAgent();
      return;
    }
    setHintVisible(true);
    if (hintTimerRef.current) {
      clearTimeout(hintTimerRef.current);
    }
    hintTimerRef.current = setTimeout(() => setHintVisible(false), 2000);
  };

  return (
    <aside className="cu-agent-list" data-testid="chat-agent-list">
      <div className="cu-agent-list-head">
        <span className="cu-agent-list-title">智能助理</span>
        <span className="cu-agent-list-head-right">
          {!loading && (
            <span className="cu-agent-list-count">{agentList.length} 个可用</span>
          )}
          <button type="button" className="cu-agent-list-add" aria-label="新建助理" onClick={onAdd}>
            ＋ 助理
          </button>
        </span>
      </div>
      {hintVisible && <div className="cu-agent-list-hint">正在开发中</div>}
      <div className="cu-agent-list-items">
        {loading && (
          <div className="cu-agent-list-loading" role="status">
            <Spinner /> <span>助理加载中…</span>
          </div>
        )}
        {agentList.map((agent, index) => (
          <button
            type="button"
            key={agent.id}
            className={cx('cu-agent-item', currentAgent?.id === agent.id && 'cu-agent-item-active')}
            onClick={() => onSelectAgent(agent)}
          >
            <AgentAvatar name={agent.name} index={index} />
            <span className="cu-agent-item-name" title={agent.description}>
              {agent.name}
            </span>
          </button>
        ))}
      </div>
    </aside>
  );
}
