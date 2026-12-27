// 用户端预览卡 Ⓛ + 权限摘要卡 Ⓚ(切片 p3-3,任务包 §3 mockup:4032-4074):
// 纯前端示意卡随基本信息表单实时变化(name/desc/示例/联想开关/标签);
// 「对话测试」按钮随 P6-1 落地(签字点 4 内嵌入口,模态在 agent-chat-test-modal);
// Ⓚ 摘要「全员公开|指定范围 n·n」+「前往权限管理 →」切换页签。演示数据不实现(签字点 1)。
import { registerMessages, t } from '../../shared/i18n';
import { zhCNAgent } from '../../shared/i18n/zh-CN-agent';
import type { PermSummary } from './permission';

// p3-3:本卡文案随懒加载 chunk 懒注册,不进首屏 bundle(总账 270KB 红线)。
registerMessages(zhCNAgent);

export type AgentPreviewCardProps = {
  name: string;
  description: string;
  examples: string[];
  enableSearch: boolean;
  simpleMode: boolean;
  debugMode: boolean;
  summary: PermSummary | null;
  onGotoPerm: () => void;
  /** P6-1:发起对话测试(仅编辑态既有助理;新建态不渲染)。 */
  onChatTest?: () => void;
};

export function AgentPreviewCard(props: AgentPreviewCardProps) {
  const { name, description, examples, enableSearch, simpleMode, debugMode, summary, onGotoPerm, onChatTest } = props;
  const shownExamples = examples.map((question) => question.trim()).filter((question) => question !== '');
  return (
    <aside className="s2-preview-aside">
      <div className="s2-card s2-preview" data-testid="agent-preview-card">
        <div className="s2-preview-head">
          <span className="s2-preview-badge">{t('agent.preview.badge')}</span>
          {onChatTest && (
            <button
              type="button"
              className="s2-btn s2-btn-secondary"
              data-testid="agent-preview-chat-test"
              onClick={onChatTest}
            >
              {t('agent.preview.chatTest')}
            </button>
          )}
        </div>
        <div className="s2-preview-name">{name || t('agent.preview.unnamed')}</div>
        {description && <p className="s2-preview-desc">{description}</p>}
        {shownExamples.length > 0 && (
          <div className="s2-preview-examples">
            {shownExamples.map((question) => (
              <span key={question} className="s2-chip">
                {question}
              </span>
            ))}
          </div>
        )}
        <div className="s2-preview-row">
          <span className="s2-hint">{t('agent.preview.search')}</span>
          <span className={enableSearch ? 's2-badge s2-badge-ok' : 's2-badge'}>
            {enableSearch ? t('agent.preview.on') : t('agent.preview.off')}
          </span>
        </div>
        <div className="s2-preview-tags">
          <span className="s2-badge">{t('agent.preview.tag.confirm')}</span>
          <span className="s2-badge">
            {simpleMode ? t('agent.preview.tag.simple') : debugMode ? t('agent.preview.tag.debug') : t('agent.preview.tag.plain')}
          </span>
        </div>
      </div>

      {summary && (
        <div className="s2-card s2-preview" data-testid="agent-perm-summary-card">
          <div className="s2-preview-head">
            <span className="s2-preview-badge">{t('agent.permSummary.badge')}</span>
          </div>
          <p className="s2-preview-desc">
            {summary.open
              ? t('agent.permSummary.open')
              : t('agent.permSummary.scoped', { n: summary.adminsCount, m: summary.viewersCount })}
          </p>
          <button type="button" className="s2-link" data-testid="agent-perm-summary-goto" onClick={onGotoPerm}>
            {t('agent.permSummary.goto')} →
          </button>
        </div>
      )}
    </aside>
  );
}

// React.lazy 边界约定 default 导出;测试用具名导出。
export default AgentPreviewCard;
