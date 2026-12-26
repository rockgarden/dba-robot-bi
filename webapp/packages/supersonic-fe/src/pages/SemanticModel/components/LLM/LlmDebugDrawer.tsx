import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Descriptions,
  Divider,
  Drawer,
  Input,
  InputNumber,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import { history } from '@umijs/max';
import { debugLLMConn } from '@/services/system';

const { TextArea } = Input;
const { Text } = Typography;

export type LlmDebugErrorType =
  | 'NONE'
  | 'CONFIG_INVALID'
  | 'DNS_ERROR'
  | 'CONNECTION_REFUSED'
  | 'CONNECT_TIMEOUT'
  | 'READ_TIMEOUT'
  | 'AUTH_ERROR'
  | 'MODEL_OR_PATH_NOT_FOUND'
  | 'HTTP_CLIENT_ERROR'
  | 'HTTP_SERVER_ERROR'
  | 'UNKNOWN_ERROR';

export interface LlmDebugResult {
  success: boolean;
  errorType: LlmDebugErrorType;
  httpStatus?: number | null;
  latencyMs: number;
  resolvedEndpoint?: string | null;
  effectiveConfig?: {
    provider?: string;
    baseUrl?: string;
    modelName?: string;
    temperature?: number;
    timeoutSeconds?: number;
    enableThinking?: boolean;
    reasoningEffort?: string;
    apiKeyConfigured?: boolean;
    apiKeyMasked?: string;
  } | null;
  responsePreview?: string | null;
  tokenUsage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  } | null;
  errorMessage?: string | null;
  suggestion?: string | null;
}

export interface LlmAppUsage {
  appKey: string;
  appName: string;
  enable: boolean;
}

export interface LlmAgentUsage {
  agentId: number;
  agentName: string;
  agentStatus?: number;
  apps: LlmAppUsage[];
}

export interface LlmModelUsage {
  modelId: number;
  agentCount: number;
  enabledAppCount: number;
  disabledAppCount: number;
  agents: LlmAgentUsage[];
}

export const LLM_DEBUG_ERROR_LABELS: Record<LlmDebugErrorType, string> = {
  NONE: '正常',
  CONFIG_INVALID: '配置不完整',
  DNS_ERROR: '域名解析失败',
  CONNECTION_REFUSED: '拒绝连接',
  CONNECT_TIMEOUT: '建连超时',
  READ_TIMEOUT: '响应超时',
  AUTH_ERROR: '鉴权失败',
  MODEL_OR_PATH_NOT_FOUND: '路径或模型不存在',
  HTTP_CLIENT_ERROR: '请求参数异常',
  HTTP_SERVER_ERROR: '服务端错误',
  UNKNOWN_ERROR: '未知错误',
};

type Props = {
  open: boolean;
  llmItem?: any;
  usage?: LlmModelUsage;
  onClose: () => void;
};

const DEFAULT_PROMPT = 'Hi, please reply with OK.';

const LlmDebugDrawer: React.FC<Props> = ({ open, llmItem, usage, onClose }) => {
  const [prompt, setPrompt] = useState<string>(DEFAULT_PROMPT);
  const [timeoutSeconds, setTimeoutSeconds] = useState<number>(30);
  const [loading, setLoading] = useState<boolean>(false);
  const [result, setResult] = useState<LlmDebugResult | null>(null);
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    requestSeqRef.current += 1;
    setLoading(false);
    setResult(null);
    if (open && llmItem) {
      const configuredTimeout = Number(llmItem?.config?.timeOut);
      const initialTimeout =
        Number.isFinite(configuredTimeout) && configuredTimeout > 0
          ? Math.min(configuredTimeout, 30)
          : 30;
      setTimeoutSeconds(initialTimeout);
      setPrompt(DEFAULT_PROMPT);
    }
  }, [open, llmItem?.id]);

  const handleDebug = async () => {
    if (!llmItem?.id) {
      return;
    }
    const seq = ++requestSeqRef.current;
    setLoading(true);
    try {
      const res = await debugLLMConn({
        modelId: llmItem.id,
        prompt,
        timeoutSeconds,
      });
      if (seq !== requestSeqRef.current) {
        return;
      }
      if (res?.code === 200 && res?.data) {
        setResult(res.data);
      } else {
        message.error(res?.msg || '调试请求失败');
      }
    } catch (error) {
      if (seq !== requestSeqRef.current) {
        return;
      }
      message.error('发起调试请求失败，请检查服务是否正常');
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const handleCopy = (text: string) => {
    if (!text) {
      return;
    }
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => message.success('已复制到剪贴板'))
        .catch(() => message.warning('复制失败，请手动复制'));
    }
  };

  const handleGoAgent = () => {
    onClose();
    history.push('/agent');
  };

  const cfg = llmItem?.config || {};

  return (
    <Drawer
      width={680}
      open={open}
      onClose={onClose}
      destroyOnClose
      title={
        <Space size={8}>
          <span>连接调试</span>
          {llmItem?.name && <Tag color="blue">{llmItem.name}</Tag>}
          {llmItem?.id && <Text type="secondary">ID: {llmItem.id}</Text>}
        </Space>
      }
    >
      <Descriptions
        size="small"
        bordered
        column={2}
        title="连接配置摘要"
        style={{ marginBottom: 16 }}
      >
        <Descriptions.Item label="接口协议">{cfg.provider || '-'}</Descriptions.Item>
        <Descriptions.Item label="模型名称">{cfg.modelName || '-'}</Descriptions.Item>
        <Descriptions.Item label="BaseUrl" span={2}>
          <Text copyable={Boolean(cfg.baseUrl)}>{cfg.baseUrl || '-'}</Text>
        </Descriptions.Item>
        <Descriptions.Item label="默认超时">
          {cfg.timeOut ? `${cfg.timeOut} 秒` : '-'}
        </Descriptions.Item>
        <Descriptions.Item label="Thinking 模式">
          {cfg.enableThinking === true || cfg.enableThinking === 'true' ? '开启' : '关闭'}
        </Descriptions.Item>
      </Descriptions>

      <div style={{ marginBottom: 12 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <Text strong>单次探测调试（不重试，快速定位问题）</Text>
          <Space size={8}>
            <Text type="secondary">超时(秒):</Text>
            <InputNumber
              size="small"
              min={1}
              max={60}
              precision={0}
              value={timeoutSeconds}
              onChange={(val) => setTimeoutSeconds(Number(val) || 30)}
              style={{ width: 72 }}
            />
            <Button type="primary" loading={loading} onClick={handleDebug}>
              发起调试
            </Button>
          </Space>
        </div>
        <TextArea
          rows={2}
          value={prompt}
          maxLength={2000}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="输入测试提示词，默认：Hi, please reply with OK."
        />
      </div>

      {result && (
        <div style={{ marginBottom: 20 }}>
          <Alert
            showIcon
            type={result.success ? 'success' : 'error'}
            style={{ marginBottom: 12 }}
            message={
              <Space wrap size={8}>
                <span>
                  {result.success
                    ? '连接正常'
                    : `连接失败：${LLM_DEBUG_ERROR_LABELS[result.errorType] || result.errorType}`}
                </span>
                <Tag>{result.latencyMs} ms</Tag>
                {result.httpStatus ? <Tag>HTTP {result.httpStatus}</Tag> : null}
                {result.tokenUsage && result.tokenUsage.totalTokens != null ? (
                  <Tag>
                    Tokens: {result.tokenUsage.inputTokens ?? '-'} /{' '}
                    {result.tokenUsage.outputTokens ?? '-'} (总 {result.tokenUsage.totalTokens})
                  </Tag>
                ) : null}
              </Space>
            }
            description={
              <div>
                {result.resolvedEndpoint && (
                  <div style={{ marginBottom: 4 }}>
                    <Text type="secondary">实际请求地址：</Text>
                    <Text code copyable>
                      {result.resolvedEndpoint}
                    </Text>
                  </div>
                )}
                {result.effectiveConfig && (
                  <div style={{ marginBottom: 4 }}>
                    <Text type="secondary">API Key：</Text>
                    <Text>
                      {result.effectiveConfig.apiKeyConfigured
                        ? `已配置 (${result.effectiveConfig.apiKeyMasked})`
                        : '未配置'}
                    </Text>
                  </div>
                )}
                {result.suggestion && (
                  <div style={{ marginTop: 4 }}>
                    <Text strong>排查建议：</Text>
                    <Text>{result.suggestion}</Text>
                  </div>
                )}
              </div>
            }
          />

          {result.success && result.responsePreview && (
            <div style={{ marginBottom: 8 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: 4,
                }}
              >
                <Text type="secondary">模型返回预览</Text>
                <a onClick={() => handleCopy(result.responsePreview || '')}>复制</a>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: '8px 12px',
                  background: '#f6ffed',
                  border: '1px solid #b7eb8f',
                  borderRadius: 6,
                  maxHeight: 180,
                  overflow: 'auto',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontSize: 12,
                }}
              >
                {result.responsePreview}
              </pre>
            </div>
          )}

          {!result.success && result.errorMessage && (
            <div style={{ marginBottom: 8 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: 4,
                }}
              >
                <Text type="secondary">原始错误详情</Text>
                <a onClick={() => handleCopy(result.errorMessage || '')}>复制</a>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: '8px 12px',
                  background: '#fff2f0',
                  border: '1px solid #ffccc7',
                  borderRadius: 6,
                  maxHeight: 200,
                  overflow: 'auto',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontSize: 12,
                }}
              >
                {result.errorMessage}
              </pre>
            </div>
          )}
        </div>
      )}

      <Divider style={{ margin: '16px 0' }} />

      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <Space size={8}>
            <Text strong>被助理调用（绑定）情况</Text>
            {usage && usage.agentCount > 0 ? (
              <Text type="secondary">
                {usage.agentCount} 个助理 · {usage.enabledAppCount} 个已启用场景
                {usage.disabledAppCount > 0 ? ` / ${usage.disabledAppCount} 个未启用` : ''}
              </Text>
            ) : null}
          </Space>
          <Button type="link" size="small" onClick={handleGoAgent}>
            前往助理管理
          </Button>
        </div>

        {!usage || usage.agentCount === 0 ? (
          <Alert
            type="info"
            showIcon
            message="当前没有任何助理绑定此模型连接"
            description="如果希望对话查询使用该模型，请前往「助理管理」编辑目标助理，在问答配置中使用「批量应用模型」切换到此连接并保存。"
          />
        ) : (
          <Space direction="vertical" style={{ width: '100%' }} size={10}>
            {usage.agents.map((agent) => {
              const enabledCount = agent.apps.filter((a) => a.enable).length;
              return (
                <div
                  key={agent.agentId}
                  style={{
                    padding: '10px 12px',
                    border: '1px solid #f0f0f0',
                    borderRadius: 6,
                    background: '#fafafa',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 8,
                    }}
                  >
                    <Space size={8}>
                      <Text strong>{agent.agentName}</Text>
                      <Text type="secondary">ID: {agent.agentId}</Text>
                      {agent.agentStatus === 1 ? (
                        <Tag color="green">已启用</Tag>
                      ) : (
                        <Tag>未启用</Tag>
                      )}
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        已启用 {enabledCount}/{agent.apps.length} 个场景
                      </Text>
                    </Space>
                    <a onClick={handleGoAgent}>去配置</a>
                  </div>
                  <Space wrap size={[6, 6]}>
                    {agent.apps.map((app) => (
                      <Tag
                        key={app.appKey}
                        color={app.enable ? 'blue' : 'default'}
                        style={app.enable ? undefined : { opacity: 0.65 }}
                      >
                        {app.appName}
                        {app.enable ? '' : '（未启用）'}
                      </Tag>
                    ))}
                  </Space>
                </div>
              );
            })}
          </Space>
        )}
      </div>
    </Drawer>
  );
};

export default LlmDebugDrawer;
