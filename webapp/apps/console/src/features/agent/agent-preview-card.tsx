// VA-F28 用户端预览与成员范围摘要：严格按 mockup 几何，保存语义按真实模型表述。
import { registerMessages, t } from '../../shared/i18n';
import { zhCNAgent } from '../../shared/i18n/zh-CN-agent';
import type { PermSummary } from './permission';

registerMessages(zhCNAgent);

export type AgentPreviewCardProps = {
  name: string;
  description: string;
  examples: string[];
  enableSearch: boolean;
  enableFeedback: boolean;
  simpleMode: boolean;
  debugMode: boolean;
  summary: PermSummary | null;
  onGotoPerm: () => void;
};

export function AgentPreviewCard(props: AgentPreviewCardProps) {
  const { name, description, examples, enableSearch, enableFeedback, simpleMode, debugMode, summary, onGotoPerm } = props;
  const shownExamples = examples.map((question) => question.trim()).filter(Boolean);
  const displayName = name || t('agent.preview.unnamed');
  const scopeText = summary
    ? summary.open
      ? t('agent.permSummary.open')
      : t('agent.permSummary.scoped', { n: summary.adminsCount, m: summary.viewersCount })
    : '';
  return (
    <aside className="s2-preview-aside">
      {summary && (
        <section className="s2-card s2-preview s2-preview-member" data-testid="agent-perm-summary-card">
          <div className="s2-preview-card-head">
            <h2 className="s2-basic-card-title">{t('agent.preview.memberTitle')}</h2>
            <span className="s2-badge s2-badge-muted">{t('agent.preview.memberBadge')}</span>
          </div>
          <div className="s2-preview-scope">
            <span>{t('agent.preview.currentScope')}</span>
            <span className={`s2-badge ${summary.open ? 's2-badge-primary' : 's2-badge-warning'}`}>{scopeText}</span>
            <p>{t('agent.preview.memberDesc')}</p>
          </div>
          <div className="s2-preview-member-foot">
            <button type="button" className="s2-btn s2-btn-secondary" data-testid="agent-perm-summary-goto" onClick={onGotoPerm}>
              {t('agent.permSummary.goto')} →
            </button>
          </div>
        </section>
      )}
      <section className="s2-card s2-preview s2-preview-chat" data-testid="agent-preview-card">
        <div className="s2-preview-card-head">
          <h2 className="s2-basic-card-title">{t('agent.preview.badge')}</h2>
          <span className="s2-preview-only">{t('agent.preview.only')}</span>
        </div>
        <div className="s2-preview-inner">
          <div className="s2-preview-hero">
            <span className="s2-preview-avatar" aria-hidden="true">AI</span>
            <div className="s2-preview-hero-meta">
              <div className="s2-preview-name">{displayName}</div>
              {description && <p className="s2-preview-desc">{description}</p>}
            </div>
          </div>
          {shownExamples.length > 0 && (
            <>
              <div className="s2-preview-try">{t('agent.preview.tryAsk')}</div>
              <div className="s2-preview-examples">
                {shownExamples.map((question) => (
                  <span key={question} className="s2-preview-example-pill">{question}</span>
                ))}
              </div>
            </>
          )}
          <div className="s2-preview-mock-input">
            <span>{t('agent.preview.inputPlaceholder')}</span>
            <span className="s2-badge s2-badge-muted">
              {t('agent.preview.search')}：{enableSearch ? t('agent.preview.on') : t('agent.preview.off')}
            </span>
          </div>
          <div className="s2-preview-tags">
            {enableFeedback && <span className="s2-badge s2-badge-muted">{t('agent.preview.tag.confirm')}</span>}
            {simpleMode && <span className="s2-badge s2-badge-muted">{t('agent.preview.tag.simple')}</span>}
            {debugMode && !simpleMode && <span className="s2-badge s2-badge-muted">{t('agent.preview.tag.debug')}</span>}
            {!simpleMode && !debugMode && <span className="s2-badge s2-badge-muted">{t('agent.preview.tag.plain')}</span>}
          </div>
        </div>
      </section>
    </aside>
  );
}

export default AgentPreviewCard;
