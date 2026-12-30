// 全链路流水线调试面板（P6-3，等价平移 chat-sdk PipelineDebugPanel + mockup ⓎⓏ 增强）：
// - Ⓨ：无第二层遮罩——固定右侧面板（无 backdrop、ESC/返回按钮关闭），P6-4 复用内容体进 Copilot 窗口；
// - Ⓩ：全局阶段耗时占比条 + legend（点击跳转选中节点并展开父链）；
// - mockup 增强：节点文本搜索（名称/类名/摘要，含匹配路径保留）。
// 纯逻辑导出供单测（matchesFilter/formatReadableLog/phaseDecorations/mergedChatApps/buildTraceFileName）。
import { useEffect, useMemo, useRef, useState } from 'react';
import type { QueryDebugTraceRespType, TraceNodeType } from '../types';
import {
  type ChatAppConfigMap,
  type ChatAppRuntimeMeta,
} from '../utils/chat-app-pipeline';
import { resolveTraceNodeMeta } from '../utils/trace-node-meta';
import { getChatAppList, getDebugTrace } from '../service';
import TraceArtifactView from './debug-artifact-view';

export type DebugFilterMode = 'ALL' | 'CONFIG' | 'LLM' | 'ERROR';

export const STATUS_LABELS: Record<string, string> = {
  SUCCESS: '成功',
  FAILED: '失败',
  SKIPPED: '跳过',
  FALLBACK: '降级',
  INTERCEPTED: '拦截',
};

const KIND_CLASS: Record<string, string> = {
  PHASE: 'cu-dbg-kind-phase',
  LLM: 'cu-dbg-kind-llm',
  SPI: 'cu-dbg-kind-spi',
  SQL: 'cu-dbg-kind-sql',
  CACHE: 'cu-dbg-kind-cache',
  SUB_QUESTION: 'cu-dbg-kind-sub',
  PROCESSOR: 'cu-dbg-kind-processor',
};

export const matchesFilter = (
  node: TraceNodeType,
  filter: DebugFilterMode,
  hideSkipped: boolean,
  query: string,
  runtimeChatApps?: ChatAppConfigMap
): boolean => {
  if (hideSkipped && node.status === 'SKIPPED') {
    return false;
  }
  const q = query.trim().toLowerCase();
  const textOk =
    !q ||
    [node.name, node.summary].some((x) => String(x || '').toLowerCase().includes(q));
  const selfMatch =
    textOk &&
    (filter === 'ALL' ||
      (filter === 'CONFIG' && Boolean(resolveTraceNodeMeta(node, runtimeChatApps).config)) ||
      (filter === 'LLM' && node.kind === 'LLM') ||
      (filter === 'ERROR' &&
        (node.status === 'FAILED' || node.status === 'FALLBACK' || node.status === 'INTERCEPTED')));
  if (selfMatch) {
    return true;
  }
  return Boolean(
    node.children?.some((child) => matchesFilter(child, filter, hideSkipped, query, runtimeChatApps))
  );
};

/** 重复 stage 的 phase 追加 #1/#2 后缀（重复 id 场景的视觉区分，legacy 同款）。 */
export const phaseDecorations = (trace?: QueryDebugTraceRespType): string[] => {
  const phases = trace?.phases || [];
  const stageCounts: Record<string, number> = {};
  phases.forEach((phase) => {
    if (phase?.stage) {
      stageCounts[phase.stage] = (stageCounts[phase.stage] || 0) + 1;
    }
  });
  const stageSeen: Record<string, number> = {};
  return phases.map((phase) => {
    const stage = phase?.stage || '';
    if (!stage || (stageCounts[stage] || 0) <= 1) {
      return '';
    }
    stageSeen[stage] = (stageSeen[stage] || 0) + 1;
    return `#${stageSeen[stage]}`;
  });
};

/** 助理落库 chatAppConfig（宽松 Record）与后端 getModelAppList 合并；服务端 name 优先。 */
export const mergedChatApps = (
  chatAppConfig?: Record<string, unknown>,
  serverChatApps?: ChatAppConfigMap
): ChatAppConfigMap | undefined => {
  if (!chatAppConfig && !serverChatApps) {
    return undefined;
  }
  const merged: ChatAppConfigMap = {};
  Object.entries(chatAppConfig || {}).forEach(([key, val]) => {
    if (val && typeof val === 'object') {
      merged[key] = val as ChatAppRuntimeMeta;
    }
  });
  Object.entries(serverChatApps || {}).forEach(([key, val]) => {
    merged[key] = {
      ...(merged[key] || {}),
      ...(val || {}),
      name: val?.name || merged[key]?.name,
    };
  });
  return Object.keys(merged).length > 0 ? merged : undefined;
};

export const formatReadableLog = (
  trace: QueryDebugTraceRespType,
  runtimeChatApps?: ChatAppConfigMap
): string => {
  const lines: string[] = [
    '=== Supersonic Pipeline Debug Trace ===',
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
    node.artifacts?.forEach((art) => {
      lines.push(`${indent}  artifact[${art.type}] ${art.title}:`);
      const text = typeof art.data === 'string' ? art.data : JSON.stringify(art.data, null, 2);
      lines.push(text.split('\n').map((l) => `${indent}    ${l}`).join('\n'));
    });
    node.children?.forEach((child) => walk(child, depth + 1));
  };
  trace.phases?.forEach((phase) => walk(phase, 0));
  return lines.join('\n');
};

export const buildTraceFileName = (
  agentId: number | undefined,
  queryId: number | undefined,
  ext: 'log' | 'json'
): string => {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `supersonic-trace-${ts}-a${agentId || 0}-q${queryId || 0}.${ext}`;
};

const exportTextFile = (content: string, fileName: string) => {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
};

// 后端 getModelAppList 模块级缓存 + inflight 去重（legacy fetchServerChatAppsOnce 同款）
let cachedServerChatApps: ChatAppConfigMap | undefined;
let inflightServerChatAppsPromise: Promise<ChatAppConfigMap | undefined> | null = null;

const fetchServerChatAppsOnce = async (): Promise<ChatAppConfigMap | undefined> => {
  if (cachedServerChatApps) {
    return cachedServerChatApps;
  }
  if (!inflightServerChatAppsPromise) {
    inflightServerChatAppsPromise = getChatAppList()
      .then((res) => {
        if (res?.code === 200 && res.data && Object.keys(res.data).length > 0) {
          cachedServerChatApps = res.data as ChatAppConfigMap;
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

const PHASE_COLORS = [
  'var(--s2-color-primary)',
  'var(--s2-color-success)',
  'var(--s2-color-warning)',
  'var(--s2-color-accent)',
];

function collectAllIds(nodes: TraceNodeType[]): string[] {
  const ids: string[] = [];
  const walk = (list: TraceNodeType[]) => {
    list.forEach((n) => {
      ids.push(n.id);
      if (n.children?.length) {
        walk(n.children);
      }
    });
  };
  walk(nodes);
  return ids;
}

function findNodeById(nodes: TraceNodeType[], targetId?: string): TraceNodeType | undefined {
  if (!targetId) {
    return undefined;
  }
  for (const node of nodes) {
    if (node.id === targetId) {
      return node;
    }
    if (node.children?.length) {
      const hit = findNodeById(node.children, targetId);
      if (hit) {
        return hit;
      }
    }
  }
  return undefined;
}

function extractSqlSummaries(nodes: TraceNodeType[]): string[] {
  const sqls: string[] = [];
  const walk = (list: TraceNodeType[]) => {
    list.forEach((n) => {
      n.artifacts?.forEach((art) => {
        if (art.type === 'sql' && typeof art.data === 'string' && art.data.trim()) {
          sqls.push(art.data.trim());
        }
      });
      if (n.children?.length) {
        walk(n.children);
      }
    });
  };
  walk(nodes);
  return sqls.slice(0, 3);
}

function collectParentIds(
  nodes: TraceNodeType[],
  targetId: string,
  trail: string[] = []
): string[] | undefined {
  for (const node of nodes) {
    if (node.id === targetId) {
      return trail;
    }
    if (node.children?.length) {
      const hit = collectParentIds(node.children, targetId, [...trail, node.id]);
      if (hit) {
        return hit;
      }
    }
  }
  return undefined;
}

function TraceTreeRow({
  node,
  depth,
  totalCostMs,
  filter,
  hideSkipped,
  query,
  runtimeChatApps,
  displayNameSuffix,
  selectedId,
  expandedIds,
  onToggle,
  onSelect,
}: {
  node: TraceNodeType;
  depth: number;
  totalCostMs: number;
  filter: DebugFilterMode;
  hideSkipped: boolean;
  query: string;
  runtimeChatApps?: ChatAppConfigMap;
  displayNameSuffix?: string;
  selectedId?: string;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
}) {
  if (!matchesFilter(node, filter, hideSkipped, query, runtimeChatApps)) {
    return null;
  }

  const statusLabel = STATUS_LABELS[node.status] || node.status;
  const nodeMeta = resolveTraceNodeMeta(node, runtimeChatApps);
  const widthPct =
    totalCostMs > 0 ? Math.min(100, Math.max(2, (node.costMs / totalCostMs) * 100)) : 0;
  const hasDetails =
    Boolean(node.error) ||
    Boolean(node.attrs && Object.keys(node.attrs).length > 0) ||
    Boolean(node.artifacts && node.artifacts.length > 0);
  const hasChildren = Boolean(node.children && node.children.length > 0);
  const expandable = hasDetails || hasChildren;
  const expanded = expandedIds.has(node.id);
  const isSelected = selectedId === node.id;

  return (
    <div className="cu-dbg-node" data-node-id={node.id}>
      <div
        className={`cu-dbg-node-row${node.status === 'SKIPPED' ? ' cu-dbg-node-skipped' : ''}${
          isSelected ? ' cu-dbg-node-selected' : ''
        }`}
        style={{ paddingLeft: depth * 16 + 8 }}
        onClick={() => onSelect(node.id)}
      >
        <span
          className="cu-dbg-caret"
          onClick={(e) => {
            if (expandable) {
              e.stopPropagation();
              onToggle(node.id);
            }
          }}
        >
          {expandable ? (expanded ? '▾' : '▸') : '·'}
        </span>
        <span className={`cu-dbg-dot cu-dbg-dot-${node.status.toLowerCase()}`} title={statusLabel} />
        <span className={`cu-dbg-kind-tag ${KIND_CLASS[node.kind] || 'cu-dbg-kind-default'}`}>
          {node.kind}
        </span>
        <span className="cu-dbg-node-name" title={nodeMeta.displayName}>
          {nodeMeta.displayName}
          {displayNameSuffix || ''}
        </span>
        {nodeMeta.hasAlias && <span className="cu-dbg-node-raw">{nodeMeta.rawName}</span>}
        {nodeMeta.config && nodeMeta.configTagText && (
          <span className="cu-dbg-config-tag" title={`对应助理配置 → 问答配置 → ${nodeMeta.configPathText}`}>
            {nodeMeta.configTagText}
          </span>
        )}
        {node.summary && (
          <span className="cu-dbg-node-summary" title={node.summary}>
            {node.summary}
          </span>
        )}
        <div className="cu-dbg-bar-wrap">
          <div className="cu-dbg-bar" style={{ width: `${widthPct}%` }} />
          <span className="cu-dbg-cost">{node.costMs}ms</span>
        </div>
      </div>

      {expanded && hasDetails && (
        <div className="cu-dbg-node-details" style={{ marginLeft: depth * 16 + 24 }}>
          {node.error && (
            <div className="cu-dbg-error" role="alert">
              {node.error}
            </div>
          )}
          {(nodeMeta.configPathText || (node.attrs && Object.keys(node.attrs).length > 0)) && (
            <div className="cu-dbg-kv-list">
              {nodeMeta.configPathText && (
                <div className="cu-dbg-kv-row">
                  <span className="cu-dbg-kv-key">对应问答配置</span>
                  <span className="cu-dbg-kv-val">助理配置 → 问答配置 → {nodeMeta.configPathText}</span>
                </div>
              )}
              {node.attrs &&
                Object.entries(node.attrs).map(([k, v]) => (
                  <div className="cu-dbg-kv-row" key={k}>
                    <span className="cu-dbg-kv-key">{k}</span>
                    <span className="cu-dbg-kv-val">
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
            query={query}
            runtimeChatApps={runtimeChatApps}
            selectedId={selectedId}
            expandedIds={expandedIds}
            onToggle={onToggle}
            onSelect={onSelect}
          />
        ))}
    </div>
  );
}

type Props = {
  queryId?: number;
  agentId?: number;
  question?: string;
  parseTimeMs?: number;
  queryTimeMs?: number;
  interpretStreaming?: boolean;
  chatAppConfig?: Record<string, unknown>;
};

const DebugPanel = ({
  queryId,
  agentId,
  question,
  parseTimeMs,
  queryTimeMs,
  interpretStreaming,
  chatAppConfig,
}: Props) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [trace, setTrace] = useState<QueryDebugTraceRespType>();
  const [serverChatApps, setServerChatApps] = useState<ChatAppConfigMap | undefined>(
    cachedServerChatApps
  );
  const [filter, setFilter] = useState<DebugFilterMode>('ALL');
  const [hideSkipped, setHideSkipped] = useState(true);
  const [search, setSearch] = useState('');
  const [sideBySide, setSideBySide] = useState(false);
  const [mobilePane, setMobilePane] = useState<'tree' | 'inspector'>('tree');
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const prevStreamingRef = useRef(Boolean(interpretStreaming));
  const mountedRef = useRef(true);
  const treeBodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runtimeChatApps = useMemo(
    () => mergedChatApps(chatAppConfig, serverChatApps),
    [chatAppConfig, serverChatApps]
  );

  const loadTrace = async () => {
    if (!queryId) {
      return;
    }
    if (!serverChatApps) {
      fetchServerChatAppsOnce().then((apps) => {
        if (mountedRef.current && apps) {
          setServerChatApps(apps);
        }
      });
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await getDebugTrace(queryId);
      if (!mountedRef.current) {
        return;
      }
      if (res?.code === 200 && res.data) {
        setTrace(res.data);
        const phases = res.data.phases || [];
        // 初始展开语义（legacy）：第一层 phase 全展开；FAILED 节点展开
        const initial = new Set<string>();
        const walk = (nodes: TraceNodeType[], depth: number) => {
          nodes.forEach((n) => {
            if (depth < 1 || n.status === 'FAILED') {
              initial.add(n.id);
            }
            if (n.children?.length) {
              walk(n.children, depth + 1);
            }
          });
        };
        walk(phases, 0);
        setExpandedIds(initial);
      } else {
        setErrorMsg(res?.msg || '未能加载全链路调试信息');
      }
    } catch (e) {
      if (mountedRef.current) {
        const err = e as { response?: { data?: { msg?: string } }; message?: string };
        setErrorMsg(err?.response?.data?.msg || err?.message || '暂无权限或调试信息加载失败');
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };

  const handleOpen = () => {
    setOpen(true);
    void loadTrace();
  };

  useEffect(() => {
    setTrace(undefined);
    setErrorMsg('');
    setSelectedId(undefined);
  }, [queryId]);

  // 流式解读结束后自动刷新 DATA_INTERPRET 阶段（legacy 300ms 延迟同款）
  useEffect(() => {
    const wasStreaming = prevStreamingRef.current;
    prevStreamingRef.current = Boolean(interpretStreaming);
    if (wasStreaming && !interpretStreaming && open && queryId) {
      const timer = setTimeout(() => {
        void loadTrace();
      }, 300);
      return () => clearTimeout(timer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interpretStreaming, open, queryId]);

  // 捕获阶段独占消费 Escape，防止击穿关闭外层 Copilot 或「对话测试」Modal
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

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

  const decorations = useMemo(() => phaseDecorations(trace), [trace]);
  const allNodeIds = useMemo(() => collectAllIds(trace?.phases || []), [trace]);
  const allExpanded = allNodeIds.length > 0 && expandedIds.size >= allNodeIds.length;
  const selectedNode = useMemo(
    () => findNodeById(trace?.phases || [], selectedId) ?? trace?.phases?.[0],
    [trace, selectedId],
  );
  const selectedMeta = useMemo(
    () => (selectedNode ? resolveTraceNodeMeta(selectedNode, runtimeChatApps) : undefined),
    [selectedNode, runtimeChatApps],
  );
  const sqlSummaries = useMemo(() => extractSqlSummaries(trace?.phases || []), [trace]);

  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(allNodeIds));
    }
  };

  // Ⓩ 占比条/legend 点击：选中节点 + 展开父链 + 滚动到位
  const jumpToNode = (id: string) => {
    setSelectedId(id);
    const parents = collectParentIds(trace?.phases || [], id) || [];
    setExpandedIds((prev) => {
      const next = new Set(prev);
      parents.forEach((p) => next.add(p));
      next.add(id);
      return next;
    });
    requestAnimationFrame(() => {
      treeBodyRef.current
        ?.querySelector(`[data-node-id="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  };

  if (!queryId) {
    return null;
  }

  const llmCount = (function countLlm(nodes: TraceNodeType[]): number {
    return nodes.reduce(
      (acc, n) => acc + (n.kind === 'LLM' ? 1 : 0) + (n.children ? countLlm(n.children) : 0),
      0
    );
  })(trace?.phases || []);

  return (
    <div className="cu-dbg-trigger-bar" data-testid="chat-debug">
      <button type="button" className="cu-dbg-trigger-btn" onClick={handleOpen}>
        全链路调试
      </button>
      {Boolean(parseTimeMs) && <span className="cu-dbg-mini-cost">解析 {parseTimeMs}ms</span>}
      {Boolean(queryTimeMs) && <span className="cu-dbg-mini-cost">执行 {queryTimeMs}ms</span>}

      {open && (
        <div
          className="cu-dbg-panel"
          role="dialog"
          aria-label="全链路流水线调试"
          data-testid="chat-debug-panel"
        >
          <div className="cu-dbg-header">
            <button type="button" className="cu-dbg-btn" onClick={() => setOpen(false)}>
              ← 返回对话
            </button>
            <span className="cu-dbg-title">全链路流水线调试</span>
            {trace?.status && (
              <span
                className={`cu-dbg-status-badge cu-dbg-status-${trace.status.toLowerCase()}`}
                data-testid="chat-debug-status"
              >
                {trace.status}
              </span>
            )}
            {Boolean(trace?.totalCostMs) && (
              <span className="cu-dbg-cost-badge">{trace?.totalCostMs} ms</span>
            )}
            {llmCount > 0 && (
              <span className="cu-dbg-cost-badge">LLM 调用 {llmCount} 次</span>
            )}
            <div className="cu-dbg-header-actions">
              <button
                type="button"
                className={`cu-dbg-btn${sideBySide ? ' cu-dbg-btn-active' : ''}`}
                data-testid="chat-debug-side-by-side"
                aria-pressed={sideBySide}
                onClick={() => setSideBySide((prev) => !prev)}
              >
                ⊞ 与对话并排
              </button>
              <button
                type="button"
                className="cu-dbg-btn"
                onClick={() => void loadTrace()}
                disabled={loading}
              >
                {loading ? '刷新中…' : '刷新'}
              </button>
              {trace && (
                <>
                  <button
                    type="button"
                    className="cu-dbg-btn"
                    onClick={() =>
                      exportTextFile(
                        formatReadableLog(trace, runtimeChatApps),
                        buildTraceFileName(agentId, queryId, 'log'),
                      )
                    }
                  >
                    导出日志
                  </button>
                  <button
                    type="button"
                    className="cu-dbg-btn"
                    onClick={() =>
                      exportTextFile(
                        JSON.stringify(trace, null, 2),
                        buildTraceFileName(agentId, queryId, 'json'),
                      )
                    }
                  >
                    JSON
                  </button>
                </>
              )}
            </div>
          </div>

          <div className={`cu-dbg-body${sideBySide ? ' cu-dbg-body-split' : ''}`}>
            {sideBySide && (
              <aside className="cu-dbg-chat-ref" data-testid="chat-debug-chat-ref">
                <div className="cu-dbg-ref-head">
                  <span className="cu-dbg-ref-title">💬 当前问答对照</span>
                  <button
                    type="button"
                    className="cu-link"
                    onClick={() => setSideBySide(false)}
                  >
                    收起
                  </button>
                </div>
                <div className="cu-dbg-ref-body">
                  {(trace?.queryText || question) && (
                    <div className="cu-dbg-ref-card">
                      <div className="cu-dbg-ref-label">用户问题</div>
                      <div className="cu-dbg-ref-bubble">{trace?.queryText || question}</div>
                    </div>
                  )}
                  <div className="cu-dbg-ref-card">
                    <div className="cu-dbg-ref-label">执行概览</div>
                    <div className="cu-dbg-ref-stats">
                      <span>状态：{STATUS_LABELS[trace?.status || ''] || trace?.status || '-'}</span>
                      <span>总耗时：{totalCostMs} ms</span>
                      <span>阶段数：{trace?.phases?.length ?? 0}</span>
                      <span>LLM 调用：{llmCount} 次</span>
                    </div>
                  </div>
                  {sqlSummaries.length > 0 && (
                    <div className="cu-dbg-ref-card">
                      <div className="cu-dbg-ref-label">生成 SQL 摘要</div>
                      {sqlSummaries.map((sql, i) => (
                        <pre key={i} className="cu-dbg-ref-sql">
                          {sql}
                        </pre>
                      ))}
                    </div>
                  )}
                </div>
              </aside>
            )}

            <div className="cu-dbg-workbench">
              {(trace?.queryText || question) && (
                <div className="cu-dbg-question-banner">
                  <strong>问题：</strong>
                  {trace?.queryText || question}
                </div>
              )}

              {interpretStreaming && (
                <div className="cu-dbg-streaming-tip" role="status" data-testid="chat-debug-streaming">
                  流式结果解读进行中，完成后将自动刷新 DATA_INTERPRET 阶段
                </div>
              )}

              <div className="cu-dbg-phase-block" data-testid="chat-debug-phase-bar">
                <div className="cu-dbg-phase-bar">
                  {(trace?.phases || []).map((phase, i) => {
                    const total = Math.max(trace?.totalCostMs || 1, 1);
                    const pct = Math.max(2, ((phase?.costMs || 0) / total) * 100);
                    return (
                      <button
                        type="button"
                        key={`${phase?.id}-${i}`}
                        className="cu-dbg-phase-seg"
                        title={`${phase?.name || phase?.stage}：${phase?.costMs}ms（${Math.round(pct)}%）`}
                        style={{
                          width: `${pct}%`,
                          background: PHASE_COLORS[i % PHASE_COLORS.length],
                        }}
                        onClick={() => phase && jumpToNode(phase.id)}
                      />
                    );
                  })}
                </div>
                <div className="cu-dbg-phase-legend">
                  {(trace?.phases || []).map((phase, i) => {
                    const total = Math.max(trace?.totalCostMs || 1, 1);
                    const pct = Math.round(((phase?.costMs || 0) / total) * 100);
                    return (
                      <button
                        type="button"
                        key={`${phase?.id}-${i}`}
                        className="cu-dbg-phase-legend-item"
                        onClick={() => phase && jumpToNode(phase.id)}
                      >
                        <span
                          className="cu-dbg-legend-dot"
                          style={{ background: PHASE_COLORS[i % PHASE_COLORS.length] }}
                        />
                        <span>{phase?.name || phase?.stage || `阶段 ${i + 1}`}</span>
                        <span className="cu-dbg-legend-cost">
                          {phase?.costMs}ms（{pct}%）
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="cu-dbg-toolbar">
                <div className="cu-dbg-filter-group">
                  {(['ALL', 'CONFIG', 'LLM', 'ERROR'] as DebugFilterMode[]).map((mode) => (
                    <button
                      type="button"
                      key={mode}
                      aria-pressed={filter === mode}
                      className={`cu-dbg-filter-btn${filter === mode ? ' cu-dbg-filter-active' : ''}`}
                      onClick={() => setFilter(mode)}
                    >
                      {mode === 'ALL'
                        ? '全部'
                        : mode === 'CONFIG'
                          ? '仅问答配置'
                          : mode === 'LLM'
                            ? '仅 LLM'
                            : '异常或降级'}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  className="cu-dbg-search"
                  placeholder="搜索节点名或摘要…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  data-testid="chat-debug-search"
                />
                <button
                  type="button"
                  className="cu-dbg-btn"
                  data-testid="chat-debug-toggle-all"
                  onClick={toggleExpandAll}
                >
                  {allExpanded ? '折叠全部' : '展开全部'}
                </button>
                <label className="cu-dbg-switch-label">
                  <span>隐藏跳过节点</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hideSkipped}
                    className={`cu-dbg-switch${hideSkipped ? ' cu-dbg-switch-on' : ''}`}
                    onClick={() => setHideSkipped(!hideSkipped)}
                  >
                    <span className="cu-dbg-switch-thumb" />
                  </button>
                </label>
              </div>

              <div className="cu-dbg-pane-switcher" data-testid="chat-debug-pane-switcher">
                <button
                  type="button"
                  aria-pressed={mobilePane === 'tree'}
                  className={`cu-dbg-pane-tab${mobilePane === 'tree' ? ' cu-dbg-pane-tab-active' : ''}`}
                  onClick={() => setMobilePane('tree')}
                >
                  执行树
                </button>
                <button
                  type="button"
                  aria-pressed={mobilePane === 'inspector'}
                  className={`cu-dbg-pane-tab${mobilePane === 'inspector' ? ' cu-dbg-pane-tab-active' : ''}`}
                  onClick={() => setMobilePane('inspector')}
                >
                  节点详情
                </button>
              </div>

              <div className={`cu-dbg-main cu-dbg-pane-${mobilePane}`}>
                <div className="cu-dbg-tree" ref={treeBodyRef}>
                  {loading && <div className="cu-dbg-loading">加载调试信息中…</div>}
                  {errorMsg && (
                    <div className="cu-dbg-warn" role="alert">
                      {errorMsg}
                    </div>
                  )}
                  {!loading && !errorMsg && (!trace?.phases || trace.phases.length === 0) && (
                    <div className="cu-dbg-empty">
                      暂无该查询的流水线调试记录（可能是开启调试前或历史记录）
                    </div>
                  )}
                  {trace?.phases?.map((phase, idx) => (
                    <TraceTreeRow
                      key={`${phase.id}-${idx}`}
                      node={phase}
                      depth={0}
                      totalCostMs={barScaleBaseMs}
                      filter={filter}
                      hideSkipped={hideSkipped}
                      query={search}
                      runtimeChatApps={runtimeChatApps}
                      displayNameSuffix={decorations[idx]}
                      selectedId={selectedId}
                      expandedIds={expandedIds}
                      onToggle={(id) => {
                        setExpandedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(id)) {
                            next.delete(id);
                          } else {
                            next.add(id);
                          }
                          return next;
                        });
                      }}
                      onSelect={(id) => {
                        setSelectedId(id);
                        setMobilePane('inspector');
                        setExpandedIds((prev) => {
                          if (prev.has(id)) {
                            return prev;
                          }
                          const next = new Set(prev);
                          next.add(id);
                          return next;
                        });
                      }}
                    />
                  ))}
                </div>

                <aside className="cu-dbg-inspector" data-testid="chat-debug-inspector">
                  {selectedNode && selectedMeta ? (
                    <>
                      <div className="cu-dbg-inspector-head">
                        <div className="cu-dbg-inspector-title-row">
                          <button
                            type="button"
                            className="cu-dbg-btn cu-dbg-back-tree-btn"
                            onClick={() => setMobilePane('tree')}
                          >
                            ← 返回节点树
                          </button>
                          <span
                            className={`cu-dbg-kind-tag ${KIND_CLASS[selectedNode.kind] || 'cu-dbg-kind-default'}`}
                          >
                            {selectedNode.kind}
                          </span>
                          <span className="cu-dbg-inspector-title">{selectedMeta.displayName}</span>
                        </div>
                        <div className="cu-dbg-inspector-meta">
                          <span
                            className={`cu-dbg-status-badge cu-dbg-status-${selectedNode.status.toLowerCase()}`}
                          >
                            {STATUS_LABELS[selectedNode.status] || selectedNode.status}
                          </span>
                          <span className="cu-dbg-cost-badge">{selectedNode.costMs} ms</span>
                        </div>
                      </div>
                      <div className="cu-dbg-inspector-body">
                        {selectedNode.error && (
                          <div className="cu-dbg-error" role="alert">
                            {selectedNode.error}
                          </div>
                        )}
                        {selectedMeta.hasAlias && (
                          <div className="cu-dbg-kv-row">
                            <span className="cu-dbg-kv-key">节点标识</span>
                            <span className="cu-dbg-kv-val">{selectedMeta.rawName}</span>
                          </div>
                        )}
                        {selectedNode.summary && (
                          <div className="cu-dbg-kv-row">
                            <span className="cu-dbg-kv-key">执行摘要</span>
                            <span className="cu-dbg-kv-val">{selectedNode.summary}</span>
                          </div>
                        )}
                        {selectedMeta.configPathText && (
                          <div className="cu-dbg-kv-row">
                            <span className="cu-dbg-kv-key">所属配置</span>
                            <span className="cu-dbg-kv-val">{selectedMeta.configPathText}</span>
                          </div>
                        )}
                        {selectedNode.attrs && Object.keys(selectedNode.attrs).length > 0 && (
                          <div className="cu-dbg-kv-list">
                            {Object.entries(selectedNode.attrs).map(([k, v]) => (
                              <div className="cu-dbg-kv-row" key={k}>
                                <span className="cu-dbg-kv-key">{k}</span>
                                <span className="cu-dbg-kv-val">
                                  {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        {selectedNode.artifacts && selectedNode.artifacts.length > 0 && (
                          <div className="cu-dbg-inspector-arts">
                            <div className="cu-dbg-ref-label">
                              挂载载荷（{selectedNode.artifacts.length} 项）
                            </div>
                            {selectedNode.artifacts.map((art, i) => (
                              <TraceArtifactView
                                key={`${art.title}-${i}`}
                                artifact={art}
                                suppressTestId
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="cu-dbg-empty">点击左侧节点查看详情摘要</div>
                  )}
                </aside>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DebugPanel;
