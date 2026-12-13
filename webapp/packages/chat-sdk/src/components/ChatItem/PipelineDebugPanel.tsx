import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Drawer, Empty, Space, Spin, Switch, Tag, Tooltip } from 'antd';
import {
  BugOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  DownloadOutlined,
  ExclamationCircleFilled,
  MinusCircleOutlined,
  ReloadOutlined,
  SettingOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { QueryDebugTraceRespType, TraceNodeType, TraceStatusType } from '../../common/type';
import { ChatAppConfigMap } from '../../common/chatAppPipeline';
import { getChatAppList, getDebugTrace } from '../../service';
import { exportTextFile } from '../../utils/utils';
import TraceArtifactView from './TraceArtifactView';
import { resolveTraceNodeMeta } from './traceNodeMeta';
import './PipelineDebugPanel.less';

type Props = {
  queryId?: number;
  agentId?: number;
  question?: string;
  parseTimeMs?: number;
  queryTimeMs?: number;
  interpretStreaming?: boolean;
  chatAppConfig?: ChatAppConfigMap;
};

let cachedServerChatApps: ChatAppConfigMap | undefined;
let inflightServerChatAppsPromise: Promise<ChatAppConfigMap | undefined> | null = null;

export const resetChatAppListCache = () => {
  cachedServerChatApps = undefined;
  inflightServerChatAppsPromise = null;
};

const fetchServerChatAppsOnce = async (): Promise<ChatAppConfigMap | undefined> => {
  if (cachedServerChatApps) {
    return cachedServerChatApps;
  }
  if (!inflightServerChatAppsPromise) {
    inflightServerChatAppsPromise = getChatAppList()
      .then(res => {
        if (
          res?.code === 200 &&
          res.data &&
          typeof res.data === 'object' &&
          Object.keys(res.data).length > 0
        ) {
          cachedServerChatApps = res.data;
          return cachedServerChatApps;
        }
        return undefined;
      })
      .catch(() => undefined)
      .finally(() => {
        inflightServerChatAppsPromise = null;
      });
  }
  return inflightServerChatAppsPromise;
};

type FilterMode = 'ALL' | 'CONFIG' | 'LLM' | 'ERROR';

const STATUS_META: Record<
  TraceStatusType,
  { color: string; label: string; icon: React.ReactNode }
> = {
  SUCCESS: { color: 'success', label: '成功', icon: <CheckCircleFilled style={{ color: '#52c41a' }} /> },
  FAILED: { color: 'error', label: '失败', icon: <CloseCircleFilled style={{ color: '#ff4d4f' }} /> },
  SKIPPED: { color: 'default', label: '跳过', icon: <MinusCircleOutlined style={{ color: '#bfbfbf' }} /> },
  FALLBACK: { color: 'warning', label: '降级', icon: <ExclamationCircleFilled style={{ color: '#faad14' }} /> },
  INTERCEPTED: { color: 'processing', label: '拦截', icon: <StopOutlined style={{ color: '#1677ff' }} /> },
};

const KIND_COLOR: Record<string, string> = {
  PHASE: 'geekblue',
  LLM: 'purple',
  SPI: 'cyan',
  SQL: 'blue',
  CACHE: 'gold',
  SUB_QUESTION: 'magenta',
  RULE: 'default',
  PROCESSOR: 'lime',
};

const matchesFilter = (
  node: TraceNodeType,
  filter: FilterMode,
  hideSkipped: boolean,
  runtimeChatApps?: ChatAppConfigMap
): boolean => {
  if (hideSkipped && node.status === 'SKIPPED') {
    return false;
  }
  const selfMatch =
    filter === 'ALL' ||
    (filter === 'CONFIG' && Boolean(resolveTraceNodeMeta(node, runtimeChatApps).config)) ||
    (filter === 'LLM' && node.kind === 'LLM') ||
    (filter === 'ERROR' && (node.status === 'FAILED' || node.status === 'FALLBACK' || node.status === 'INTERCEPTED'));
  if (selfMatch) {
    return true;
  }
  return Boolean(
    node.children?.some(child => matchesFilter(child, filter, hideSkipped, runtimeChatApps))
  );
};

const formatReadableLog = (
  trace: QueryDebugTraceRespType,
  runtimeChatApps?: ChatAppConfigMap
): string => {
  const lines: string[] = [
    `=== Supersonic Pipeline Debug Trace ===`,
    `queryId: ${trace.queryId}`,
    `agentId: ${trace.agentId ?? ''}`,
    `question: ${trace.queryText ?? ''}`,
    `status: ${trace.status} | totalCostMs: ${trace.totalCostMs}ms`,
    '',
  ];
  const walk = (node: TraceNodeType, depth: number) => {
    const indent = '  '.repeat(depth);
    const nodeMeta = resolveTraceNodeMeta(node, runtimeChatApps);
    const label = nodeMeta.hasAlias
      ? `${nodeMeta.displayName} (${nodeMeta.rawName})`
      : nodeMeta.displayName;
    const configSuffix = nodeMeta.configPathText ? ` [问答配置: ${nodeMeta.configPathText}]` : '';
    lines.push(
      `${indent}[${node.stage}/${node.kind}] ${label}${configSuffix} (${node.status}, ${node.costMs}ms)${
        node.summary ? ` - ${node.summary}` : ''
      }`
    );
    if (node.error) {
      lines.push(`${indent}  ERROR: ${node.error}`);
    }
    if (node.attrs && Object.keys(node.attrs).length > 0) {
      lines.push(`${indent}  attrs: ${JSON.stringify(node.attrs)}`);
    }
    node.artifacts?.forEach(art => {
      lines.push(`${indent}  artifact[${art.type}] ${art.title}:`);
      const text = typeof art.data === 'string' ? art.data : JSON.stringify(art.data, null, 2);
      lines.push(text.split('\n').map(l => `${indent}    ${l}`).join('\n'));
    });
    node.children?.forEach(child => walk(child, depth + 1));
  };
  trace.phases?.forEach(phase => walk(phase, 0));
  return lines.join('\n');
};

const TraceTreeRow: React.FC<{
  node: TraceNodeType;
  depth: number;
  totalCostMs: number;
  filter: FilterMode;
  hideSkipped: boolean;
  displayNameSuffix?: string;
  runtimeChatApps?: ChatAppConfigMap;
}> = ({ node, depth, totalCostMs, filter, hideSkipped, displayNameSuffix, runtimeChatApps }) => {
  const [expanded, setExpanded] = useState(depth < 1 || node.status === 'FAILED');
  if (!matchesFilter(node, filter, hideSkipped, runtimeChatApps)) {
    return null;
  }

  const meta = STATUS_META[node.status] || STATUS_META.SUCCESS;
  const nodeMeta = resolveTraceNodeMeta(node, runtimeChatApps);
  const widthPct = totalCostMs > 0 ? Math.min(100, Math.max(2, (node.costMs / totalCostMs) * 100)) : 0;
  const hasDetails =
    Boolean(node.error) ||
    Boolean(node.attrs && Object.keys(node.attrs).length > 0) ||
    Boolean(node.artifacts && node.artifacts.length > 0);
  const hasChildren = Boolean(node.children && node.children.length > 0);

  return (
    <div className="ss-debug-tree-node">
      <div
        className={`ss-debug-node-row ${node.status === 'SKIPPED' ? 'ss-debug-node-skipped' : ''}`}
        style={{ paddingLeft: depth * 16 + 8 }}
        onClick={() => (hasDetails || hasChildren) && setExpanded(!expanded)}
      >
        <span className="ss-debug-caret">{hasDetails || hasChildren ? (expanded ? '▾' : '▸') : '·'}</span>
        <span className="ss-debug-status-icon">{meta.icon}</span>
        <Tag color={KIND_COLOR[node.kind] || 'default'} className="ss-debug-kind-tag">
          {node.kind}
        </Tag>
        <span className="ss-debug-node-name">
          {nodeMeta.displayName}
          {displayNameSuffix ? ` ${displayNameSuffix}` : ''}
        </span>
        {nodeMeta.hasAlias && (
          <span className="ss-debug-node-raw">{nodeMeta.rawName}</span>
        )}
        {nodeMeta.config && nodeMeta.configTagText && (
          <Tooltip title={`对应助理配置 → 问答配置 → ${nodeMeta.configPathText}`}>
            <Tag icon={<SettingOutlined />} className="ss-debug-config-tag">
              {nodeMeta.configTagText}
            </Tag>
          </Tooltip>
        )}
        {node.summary && (
          <Tooltip title={node.summary}>
            <span className="ss-debug-node-summary">{node.summary}</span>
          </Tooltip>
        )}
        <div className="ss-debug-bar-wrap">
          <div className="ss-debug-bar" style={{ width: `${widthPct}%` }} />
          <span className="ss-debug-cost">{node.costMs}ms</span>
        </div>
      </div>

      {expanded && hasDetails && (
        <div className="ss-debug-node-details" style={{ marginLeft: depth * 16 + 24 }}>
          {node.error && <Alert type="error" showIcon message={node.error} style={{ marginBottom: 8 }} />}
          {(nodeMeta.configPathText || (node.attrs && Object.keys(node.attrs).length > 0)) && (
            <div className="ss-debug-kv-list">
              {nodeMeta.configPathText && (
                <div className="ss-debug-kv-row">
                  <span className="ss-debug-kv-key">对应问答配置</span>
                  <span className="ss-debug-kv-val ss-debug-config-val">
                    助理配置 → 问答配置 → {nodeMeta.configPathText}
                  </span>
                </div>
              )}
              {node.attrs &&
                Object.entries(node.attrs).map(([k, v]) => (
                  <div className="ss-debug-kv-row" key={k}>
                    <span className="ss-debug-kv-key">{k}</span>
                    <span className="ss-debug-kv-val">
                      {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                    </span>
                  </div>
                ))}
            </div>
          )}
          {node.artifacts?.map((art, idx) => (
            <TraceArtifactView key={`${art.title}-${idx}`} artifact={art} />
          ))}
        </div>
      )}

      {expanded &&
        node.children?.map((child, idx) => (
          <TraceTreeRow
            key={`${child.id}-${idx}`}
            node={child}
            depth={depth + 1}
            totalCostMs={totalCostMs}
            filter={filter}
            hideSkipped={hideSkipped}
            runtimeChatApps={runtimeChatApps}
          />
        ))}
    </div>
  );
};

const buildTraceFileName = (
  agentId: number | undefined,
  queryId: number | undefined,
  ext: 'log' | 'json'
) => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `supersonic-trace-${ts}-a${agentId || 0}-q${queryId || 0}.${ext}`;
};

const PipelineDebugPanel: React.FC<Props> = ({
  queryId,
  agentId,
  question,
  parseTimeMs,
  queryTimeMs,
  interpretStreaming,
  chatAppConfig,
}) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [trace, setTrace] = useState<QueryDebugTraceRespType>();
  const [serverChatApps, setServerChatApps] = useState<ChatAppConfigMap | undefined>(
    cachedServerChatApps
  );
  const [filter, setFilter] = useState<FilterMode>('ALL');
  const [hideSkipped, setHideSkipped] = useState(true);
  const prevStreamingRef = useRef<boolean>(Boolean(interpretStreaming));
  const streamRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runtimeChatApps = useMemo<ChatAppConfigMap | undefined>(() => {
    if (!serverChatApps && !chatAppConfig) {
      return undefined;
    }
    // 后端 /getModelAppList 的 name 反映最新 ChatAppManager 注册名，优先于助理历史落库 JSON 中的旧 name
    const merged: ChatAppConfigMap = { ...(chatAppConfig || {}) };
    if (serverChatApps) {
      Object.entries(serverChatApps).forEach(([key, val]) => {
        merged[key] = {
          ...(merged[key] || {}),
          ...(val || {}),
          name: val?.name || merged[key]?.name,
        };
      });
    }
    return merged;
  }, [serverChatApps, chatAppConfig]);

  const ensureServerChatApps = () => {
    if (!serverChatApps) {
      fetchServerChatAppsOnce().then(apps => {
        if (mountedRef.current && apps) {
          setServerChatApps(apps);
        }
      });
    }
  };

  const loadTrace = async () => {
    if (!queryId) {
      return;
    }
    ensureServerChatApps();
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await getDebugTrace(queryId);
      if (!mountedRef.current) {
        return;
      }
      if (res?.code === 200 && res.data) {
        setTrace(res.data);
      } else {
        setErrorMsg(res?.msg || '未能加载全链路调试信息');
      }
    } catch (e: any) {
      if (mountedRef.current) {
        setErrorMsg(e?.response?.data?.msg || e?.message || '暂无权限或调试信息加载失败');
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };

  const handleOpen = () => {
    setOpen(true);
    loadTrace();
  };

  useEffect(() => {
    setTrace(undefined);
    setErrorMsg('');
  }, [queryId]);

  useEffect(() => {
    const wasStreaming = prevStreamingRef.current;
    prevStreamingRef.current = Boolean(interpretStreaming);
    if (wasStreaming && !interpretStreaming && open && queryId) {
      if (streamRefreshTimerRef.current) {
        clearTimeout(streamRefreshTimerRef.current);
      }
      streamRefreshTimerRef.current = setTimeout(() => {
        loadTrace();
      }, 300);
    }
    return () => {
      if (streamRefreshTimerRef.current) {
        clearTimeout(streamRefreshTimerRef.current);
        streamRefreshTimerRef.current = null;
      }
    };
  }, [interpretStreaming, open, queryId]);

  const totalCostMs = useMemo(
    () => trace?.totalCostMs || (parseTimeMs || 0) + (queryTimeMs || 0),
    [trace, parseTimeMs, queryTimeMs]
  );

  const barScaleBaseMs = useMemo(() => {
    const maxPhaseCost = (trace?.phases || []).reduce(
      (max, phase) => Math.max(max, phase?.costMs || 0),
      0
    );
    return Math.max(totalCostMs, maxPhaseCost);
  }, [trace, totalCostMs]);

  const phaseDecorations = useMemo(() => {
    const phases = trace?.phases || [];
    const stageCounts: Record<string, number> = {};
    phases.forEach(phase => {
      if (phase?.stage) {
        stageCounts[phase.stage] = (stageCounts[phase.stage] || 0) + 1;
      }
    });
    const stageSeen: Record<string, number> = {};
    return phases.map(phase => {
      const stage = phase?.stage || '';
      if (!stage || (stageCounts[stage] || 0) <= 1) {
        return '';
      }
      stageSeen[stage] = (stageSeen[stage] || 0) + 1;
      return `#${stageSeen[stage]}`;
    });
  }, [trace]);

  if (!queryId) {
    return null;
  }

  return (
    <div className="ss-debug-trigger-bar">
      <Space size={8} wrap>
        <Button size="small" icon={<BugOutlined />} onClick={handleOpen}>
          全链路调试
        </Button>
        {Boolean(parseTimeMs) && <span className="ss-debug-mini-cost">解析 {parseTimeMs}ms</span>}
        {Boolean(queryTimeMs) && <span className="ss-debug-mini-cost">执行 {queryTimeMs}ms</span>}
      </Space>

      <Drawer
        title={
          <Space>
            <BugOutlined />
            <span>全链路流水线调试</span>
            {trace?.status && (
              <Tag color={trace.status === 'FAILED' ? 'error' : trace.status === 'INTERCEPTED' ? 'processing' : 'success'}>
                {trace.status}
              </Tag>
            )}
            {Boolean(trace?.totalCostMs) && <Tag>{trace?.totalCostMs}ms</Tag>}
          </Space>
        }
        placement="right"
        width={840}
        styles={{ wrapper: { maxWidth: '92vw' } }}
        open={open}
        onClose={() => setOpen(false)}
        extra={
          <Space>
            <Button size="small" icon={<ReloadOutlined />} loading={loading} onClick={loadTrace}>
              刷新
            </Button>
            {trace && (
              <>
                <Button
                  size="small"
                  icon={<DownloadOutlined />}
                  onClick={() =>
                    exportTextFile(
                      formatReadableLog(trace, runtimeChatApps),
                      buildTraceFileName(agentId, queryId, 'log')
                    )
                  }
                >
                  导出日志
                </Button>
                <Button
                  size="small"
                  onClick={() =>
                    exportTextFile(
                      JSON.stringify(trace, null, 2),
                      buildTraceFileName(agentId, queryId, 'json')
                    )
                  }
                >
                  JSON
                </Button>
              </>
            )}
          </Space>
        }
      >
        {(trace?.queryText || question) && (
          <div className="ss-debug-question-banner">
            <strong>问题：</strong>
            {trace?.queryText || question}
          </div>
        )}

        {interpretStreaming && (
          <Alert
            type="info"
            showIcon
            message="流式结果解读进行中，完成后将自动刷新 DATA_INTERPRET 阶段"
            style={{ marginBottom: 12 }}
          />
        )}

        <div className="ss-debug-toolbar">
          <Space size={6}>
            {(['ALL', 'CONFIG', 'LLM', 'ERROR'] as FilterMode[]).map(mode => (
              <Button
                key={mode}
                size="small"
                type={filter === mode ? 'primary' : 'default'}
                onClick={() => setFilter(mode)}
              >
                {mode === 'ALL'
                  ? '全部节点'
                  : mode === 'CONFIG'
                    ? '仅问答配置'
                    : mode === 'LLM'
                      ? '仅 LLM'
                      : '仅异常/降级/拦截'}
              </Button>
            ))}
          </Space>
          <Space size={6}>
            <span className="ss-debug-toolbar-label">隐藏跳过节点</span>
            <Switch size="small" checked={hideSkipped} onChange={setHideSkipped} />
          </Space>
        </div>

        <Spin spinning={loading}>
          {errorMsg && <Alert type="warning" showIcon message={errorMsg} style={{ marginBottom: 12 }} />}
          {!loading && !errorMsg && (!trace?.phases || trace.phases.length === 0) && (
            <Empty description="暂无该查询的流水线调试记录（可能是开启调试前或历史记录）" />
          )}
          {trace?.phases?.map((phase, idx) => (
            <TraceTreeRow
              key={`${phase.id}-${idx}`}
              node={phase}
              depth={0}
              totalCostMs={barScaleBaseMs}
              filter={filter}
              hideSkipped={hideSkipped}
              displayNameSuffix={phaseDecorations[idx]}
              runtimeChatApps={runtimeChatApps}
            />
          ))}
        </Spin>
      </Drawer>
    </div>
  );
};

export default PipelineDebugPanel;
