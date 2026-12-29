// 「对话测试」模态（P6-1 挂载点；p3-3 预览卡按钮本刀落地）：
// 懒加载 @supersonic/chat-ui 的 Chat，agentIds=[id] 单助理过滤——助理侧栏因 length>1
// 才渲染而自然隐藏（chat-sdk 同款语义）。壳内高度 70vh，不发真实业务名数据（红线 2）。
import { lazy, Suspense } from 'react';
import { getToken } from '../../app/auth';
import { t } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';

const Chat = lazy(() => import('@supersonic/chat-ui').then((m) => ({ default: m.Chat })));

export function AgentChatTestModal({
  agentId,
  onClose,
}: {
  agentId: number;
  onClose: () => void;
}) {
  return (
    <Modal
      open
      onClose={onClose}
      closeOnMaskClick
      ariaLabel={t('agent.chatTest.title')}
      dialogTestId="agent-chat-test-modal"
      dialogClassName="s2-modal s2-chat-test-modal"
    >
      <header className="s2-sql-head">
        <h2 className="s2-sql-title">{t('agent.chatTest.title')}</h2>
        <button type="button" className="s2-link" aria-label={t('database.action.cancel')} onClick={onClose}>
          ✕
        </button>
      </header>
      <div className="s2-chat-test-body">
        {/* fallback 在 chat-ui 懒 chunk 就绪前渲染，用 global.css 自包含 spinner（红线 5） */}
        <Suspense fallback={<span className="s2-spinner" role="status" aria-label={t('common.loading')} />}>
          <Chat
            token={getToken() ?? ''}
            agentIds={[agentId]}
            initialAgentId={agentId}
            isDeveloper
            disableUrlSync
          />
        </Suspense>
      </div>
    </Modal>
  );
}
