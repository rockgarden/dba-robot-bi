// 调试抽屉(切片 p2-3;POST debugConnection 结构化诊断展示,任务包 §0.b-6)。
// 展示后端诊断字段:errorType 分类(11 类枚举)、httpStatus/latencyMs、resolvedEndpoint、
// effectiveConfig(含 apiKeyConfigured/apiKeyMasked——后端已脱敏,可安全渲染)、
// responsePreview、tokenUsage、suggestion。红线:prompt 输入与响应预览不采集遥测内容。
import { useState } from 'react';
import { useMessage } from '../../shared/ui/toast';
import { t } from '../../shared/i18n';
import { reportAction } from '../telemetry/telemetry';
import { debugConnection, type ChatModelDebugReq, type ChatModelDebugResp } from './api';

interface Props {
  request: ChatModelDebugReq;
  onClose: () => void;
  /** 编辑台内嵌形态:平铺分区,不套卡片/编辑台宽度。 */
  inline?: boolean;
}

/** errorType 枚举 → 中文标签(契约 11 类;NONE=成功无错误)。 */
const ERROR_TYPE_LABELS: Record<string, string> = {
  NONE: '无错误',
  CONFIG_INVALID: '配置无效',
  DNS_ERROR: '域名解析失败',
  CONNECTION_REFUSED: '连接被拒绝',
  CONNECT_TIMEOUT: '连接超时',
  READ_TIMEOUT: '读取超时',
  AUTH_ERROR: '鉴权失败',
  MODEL_OR_PATH_NOT_FOUND: '模型或路径不存在',
  HTTP_CLIENT_ERROR: 'HTTP 4xx 客户端错误',
  HTTP_SERVER_ERROR: 'HTTP 5xx 服务端错误',
  UNKNOWN_ERROR: '未知错误',
};

export default function LlmDebugDrawer({ request, onClose, inline }: Props) {
  const message = useMessage();
  const [prompt, setPrompt] = useState('');
  const [debugging, setDebugging] = useState(false);
  const [result, setResult] = useState<ChatModelDebugResp | null>(null);

  const onDebug = async () => {
    if (debugging) {
      return;
    }
    setDebugging(true);
    const start = Date.now();
    try {
      const resp = await debugConnection({ ...request, prompt: prompt || undefined });
      setResult(resp);
      reportAction('llm.debug', resp.success ? 'success' : 'fail', Date.now() - start);
    } catch (error) {
      reportAction('llm.debug', 'fail', Date.now() - start);
      void message.error(error instanceof Error ? error.message : t('llm.debug.fail'));
    } finally {
      setDebugging(false);
    }
  };

  return (
    <div
      className={inline ? 's2-llm-debug-inline' : 's2-card s2-editor s2-llm-debug-panel'}
      role="dialog"
      aria-label={t('llm.debug.open')}
      data-testid="llm-debug-drawer"
    >
      <header className="s2-sql-head">
        <h2 className="s2-sql-title">{t('llm.debug.title')}</h2>
        <button type="button" className="s2-link" onClick={onClose} aria-label={t('llm.close')}>
          ✕
        </button>
      </header>
      <div className="s2-sql-body">
        <label className="s2-field">
          <span className="s2-field-label">{t('llm.debug.prompt')}</span>
          <textarea
            className="s2-input s2-debug-prompt"
            rows={3}
            value={prompt}
            placeholder={t('llm.debug.prompt.placeholder')}
            aria-label={t('llm.debug.prompt')}
            onChange={(event) => setPrompt(event.target.value)}
          />
        </label>
        <button type="button" className="s2-btn" disabled={debugging} onClick={() => void onDebug()}>
          {debugging ? t('llm.debug.running') : t('llm.debug.run')}
        </button>

        {result && (
          <div className="s2-debug-result" data-testid="llm-debug-result">
            <p className={result.success ? 's2-debug-ok' : 's2-debug-fail'}>
              {result.success
                ? t('llm.debug.success')
                : `${t('llm.debug.failed')}:${ERROR_TYPE_LABELS[result.errorType ?? ''] ?? result.errorType ?? '-'}`}
              {result.latencyMs !== undefined && ` (${result.latencyMs}ms)`}
            </p>
            <dl className="s2-debug-meta">
              {result.httpStatus !== undefined && (
                <>
                  <dt>HTTP</dt>
                  <dd>{result.httpStatus}</dd>
                </>
              )}
              {result.resolvedEndpoint && (
                <>
                  <dt>{t('llm.debug.endpoint')}</dt>
                  <dd className="s2-debug-endpoint">{result.resolvedEndpoint}</dd>
                </>
              )}
              {result.effectiveConfig && (
                <>
                  <dt>{t('llm.debug.effective')}</dt>
                  <dd>
                    {result.effectiveConfig.modelName ?? '-'} ·{' '}
                    {result.effectiveConfig.apiKeyConfigured
                      ? t('llm.debug.key.configured', { mask: result.effectiveConfig.apiKeyMasked ?? '' })
                      : t('llm.debug.key.missing')}
                  </dd>
                </>
              )}
              {result.tokenUsage && (
                <>
                  <dt>{t('llm.debug.tokens')}</dt>
                  <dd>
                    {result.tokenUsage.inputTokens ?? 0} + {result.tokenUsage.outputTokens ?? 0} ={' '}
                    {result.tokenUsage.totalTokens ?? 0}
                  </dd>
                </>
              )}
            </dl>
            {result.responsePreview && (
              <>
                <p className="s2-field-label">{t('llm.debug.preview')}</p>
                <pre className="s2-debug-preview">{result.responsePreview}</pre>
              </>
            )}
            {result.suggestion && (
              <p className="s2-debug-suggestion">
                {t('llm.debug.suggestion')}: {result.suggestion}
              </p>
            )}
            {result.errorMessage && <p className="s2-field-error">{result.errorMessage}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
