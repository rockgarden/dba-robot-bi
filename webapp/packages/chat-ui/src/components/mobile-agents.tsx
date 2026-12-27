// 移动端「智能助理」底部抽屉（P6-4，等价移植 chat-sdk Chat/MobileAgents；
// legacy antd Drawer bottom 85% → 手写 cu-mob-agents-*，零 antd）。
import type { AgentType } from '../types';

type Props = {
  open: boolean;
  agentList: AgentType[];
  currentAgent?: AgentType;
  onSelectAgent: (agent: AgentType) => void;
  onClose: () => void;
};

const MobileAgents = ({ open, agentList, currentAgent, onSelectAgent, onClose }: Props) => {
  if (!open) {
    return null;
  }
  return (
    <div className="cu-mob-agents" data-testid="chat-mobile-agents" role="dialog" aria-label="智能助理">
      <div className="cu-mob-agents-mask" onClick={onClose} />
      <div className="cu-mob-agents-sheet">
        <div className="cu-mob-agents-header">
          <span>智能助理</span>
          <button type="button" className="cu-mob-agents-close" aria-label="关闭" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="cu-mob-agents-list">
          {agentList.map((agent, index) => (
            <button
              type="button"
              key={agent.id}
              className={`cu-mob-agents-item${currentAgent?.id === agent.id ? ' cu-mob-agents-item-active' : ''}`}
              data-testid="chat-mobile-agent-item"
              onClick={() => {
                onSelectAgent(agent);
                onClose();
              }}
            >
              <span className="cu-mob-agents-avatar" aria-hidden>
                {['🤖', '📊', '🧭', '🛰'][index % 4]}
              </span>
              <span className="cu-mob-agents-meta">
                <span className="cu-mob-agents-name">{agent.name}</span>
                {agent.description && (
                  <span className="cu-mob-agents-desc">{agent.description}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default MobileAgents;
