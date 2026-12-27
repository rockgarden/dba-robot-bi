// trace-node-meta / chat-app-pipeline / debug-panel 纯逻辑单测（P6-3）——
// chat-sdk PipelineDebugPanel.test 六例高价值子集的纯函数等价口径（组件渲染面由 e2e 覆盖）。
// fixture 全占位串零真实业务名（红线 2）。
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHAT_APP_LABELS,
  getChatAppStageTitle,
  isKnownChatAppKey,
  type ChatAppConfigMap,
} from './chat-app-pipeline';
import { resolveTraceNodeMeta } from './trace-node-meta';
import type { QueryDebugTraceRespType, TraceNodeType } from '../types';
import {
  buildTraceFileName,
  formatReadableLog,
  matchesFilter,
  mergedChatApps,
  phaseDecorations,
} from '../components/debug-panel';

const node = (over: Partial<TraceNodeType>): TraceNodeType => ({
  id: 'n1',
  stage: 'PARSE',
  name: '占位节点',
  kind: 'PROCESSOR',
  status: 'SUCCESS',
  startTime: 0,
  costMs: 12,
  ...over,
});

describe('chat-app-pipeline', () => {
  it('分组 stage 标题与未知键兜底', () => {
    expect(getChatAppStageTitle('S2SQL_PARSER')).toBe('03 SQL 生成与修正');
    expect(getChatAppStageTitle('SMALL_TALK')).toBe('条件分支');
    expect(getChatAppStageTitle('UNKNOWN_KEY_X')).toBe('其他场景');
    expect(isKnownChatAppKey('SMALL_TALK')).toBe(true);
    expect(isKnownChatAppKey('UNKNOWN_KEY_X')).toBe(false);
    // 运行时注册的键也算已知（后端 getModelAppList 动态键）
    expect(isKnownChatAppKey('UNKNOWN_KEY_X', { UNKNOWN_KEY_X: { name: '占位场景' } })).toBe(true);
  });

  it('DEFAULT_CHAT_APP_LABELS 覆盖全部主流水线与分支键', () => {
    expect(DEFAULT_CHAT_APP_LABELS.DATA_INTERPRETER).toBe('结果数据解读');
    expect(DEFAULT_CHAT_APP_LABELS.MEMORY_REVIEW).toBe('记忆启用评估');
  });
});

describe('resolveTraceNodeMeta', () => {
  const runtime: ChatAppConfigMap = {
    REWRITE_MULTI_TURN: { name: '占位多轮改写' },
    S2SQL_PARSER: { name: '占位SQL解析' },
  };

  it('静态映射：useSceneLabel 运行时名 + LLM 自动追加后缀', () => {
    const meta = resolveTraceNodeMeta(node({ name: 'MultiTurnRewrite' }), runtime);
    expect(meta.displayName).toBe('占位多轮改写');
    expect(meta.hasAlias).toBe(true);
    expect(meta.rawName).toBe('MultiTurnRewrite');

    const llm = resolveTraceNodeMeta(node({ name: 'QueryRewrite', kind: 'LLM' }), runtime);
    expect(llm.displayName).toBe('占位多轮改写 LLM');
    // legacy tagText 语义：displayName ≠ sceneLabel 时标 sceneLabel（带 LLM 后缀故不相等）
    expect(llm.configTagText).toBe('问答配置 · 占位多轮改写');
  });

  it('静态中文 displayName 优先、无配置时 LLM 补后缀', () => {
    const meta = resolveTraceNodeMeta(node({ name: 'OnePassSCSqlGenStrategy' }), runtime);
    expect(meta.displayName).toBe('语义SQL生成');
    expect(meta.configTagText).toBe('问答配置 · 占位SQL解析');
    expect(meta.configPathText).toBe('03 SQL 生成与修正 → 占位SQL解析 (S2SQL_PARSER)');
  });

  it('动态 span 名：轮次/候选/子问题编号', () => {
    expect(resolveTraceNodeMeta(node({ name: 'Text2SQLRound#2' })).displayName).toBe('语义SQL生成 第2轮');
    expect(resolveTraceNodeMeta(node({ name: 'Candidate#3' })).displayName).toBe('候选方案 #3');
    expect(resolveTraceNodeMeta(node({ name: 'SubQuestion#1' })).displayName).toBe('子问题 #1');
    // DATA_INTERPRET PHASE 兜底 + 问答配置关联
    const di = resolveTraceNodeMeta(node({ name: '', kind: 'PHASE', stage: 'DATA_INTERPRET' }));
    expect(di.displayName).toBe('结果数据解读');
    expect(di.configTagText).toBe('问答配置 · 04 结果与回答');
  });

  it('promptMeta 兜底：attrs / llm_io artifact / summary 三通道提取 appKey', () => {
    const viaAttrs = resolveTraceNodeMeta(
      node({ name: '占位未登记节点', attrs: { promptMeta: 'id=SMALL_TALK' } })
    );
    expect(viaAttrs.config?.appKey).toBe('SMALL_TALK');

    const viaArtifact = resolveTraceNodeMeta(
      node({
        name: '占位未登记节点',
        artifacts: [{ title: '占位IO', type: 'llm_io', data: { promptMeta: 'id=MEMORY_REVIEW' } }],
      })
    );
    expect(viaArtifact.config?.appKey).toBe('MEMORY_REVIEW');

    const viaSummary = resolveTraceNodeMeta(
      node({ name: '占位未登记节点', summary: '场景 id=UNIT_COMPLETION_PARSER 执行完成' })
    );
    expect(viaSummary.config?.appKey).toBe('UNIT_COMPLETION_PARSER');
  });
});

describe('mergedChatApps', () => {
  it('助理落库配置与后端列表合并，服务端 name 优先；两端皆空返回 undefined', () => {
    const agentConfig = { S2SQL_PARSER: { name: '旧占位名', enable: false } };
    const server: ChatAppConfigMap = { S2SQL_PARSER: { name: '新占位名', enable: true } };
    const merged = mergedChatApps(agentConfig, server);
    expect(merged?.S2SQL_PARSER).toEqual({ name: '新占位名', enable: true });

    expect(mergedChatApps(agentConfig, undefined)?.S2SQL_PARSER?.name).toBe('旧占位名');
    expect(mergedChatApps(undefined, undefined)).toBeUndefined();
    expect(mergedChatApps({ BAD: 'not-an-object' }, undefined)).toBeUndefined();
  });
});

describe('matchesFilter', () => {
  const runtime: ChatAppConfigMap = { SMALL_TALK: { name: '占位闲聊' } };

  it('LLM/ERROR/CONFIG 三过滤 + hideSkipped', () => {
    expect(matchesFilter(node({ kind: 'LLM' }), 'LLM', false, '')).toBe(true);
    expect(matchesFilter(node({ kind: 'SQL' }), 'LLM', false, '')).toBe(false);
    expect(matchesFilter(node({ status: 'FAILED' }), 'ERROR', false, '')).toBe(true);
    expect(matchesFilter(node({ status: 'FALLBACK' }), 'ERROR', false, '')).toBe(true);
    expect(matchesFilter(node({ status: 'SUCCESS' }), 'ERROR', false, '')).toBe(false);
    expect(matchesFilter(node({ name: 'SMALL_TALK' }), 'CONFIG', false, '', runtime)).toBe(true);
    expect(matchesFilter(node({ status: 'SKIPPED' }), 'ALL', true, '')).toBe(false);
    expect(matchesFilter(node({ status: 'SKIPPED' }), 'ALL', false, '')).toBe(true);
  });

  it('搜索文本命中自身或子节点透传', () => {
    expect(matchesFilter(node({ name: 'SqlExecutor' }), 'ALL', false, 'sql')).toBe(true);
    expect(matchesFilter(node({ name: '占位节点' }), 'ALL', false, '不存在的串')).toBe(false);
    const parent = node({
      name: '占位父节点',
      children: [node({ id: 'c1', name: 'SqlExecutor' })],
    });
    expect(matchesFilter(parent, 'ALL', false, 'executor')).toBe(true);
  });
});

describe('phaseDecorations', () => {
  it('重复 stage 追加 #1/#2 序号；唯一 stage 空后缀', () => {
    const trace = {
      queryId: 1,
      totalCostMs: 100,
      status: 'SUCCESS',
      phases: [
        node({ id: 'p1', stage: 'PARSE' }),
        node({ id: 'p2', stage: 'PARSE' }),
        node({ id: 'p3', stage: 'DATA_INTERPRET' }),
      ],
    } as unknown as QueryDebugTraceRespType;
    expect(phaseDecorations(trace)).toEqual(['#1', '#2', '']);
    expect(phaseDecorations(undefined)).toEqual([]);
  });
});

describe('formatReadableLog / buildTraceFileName', () => {
  it('可读日志含 phase/attr/artifact 分层与问答配置路径', () => {
    const trace: QueryDebugTraceRespType = {
      queryId: 42,
      agentId: 1,
      queryText: '占位问题',
      totalCostMs: 100,
      status: 'SUCCESS',
      phases: [
        node({
          id: 'p1',
          stage: 'PARSE',
          name: 'MultiTurnRewrite',
          attrs: { k: 'v' },
          error: '占位错误',
          artifacts: [{ title: '占位SQL', type: 'sql', data: 'SELECT 1 -- fixture' }],
        }),
      ],
    };
    const log = formatReadableLog(trace, { REWRITE_MULTI_TURN: { name: '占位多轮改写' } });
    expect(log).toContain('queryId: 42');
    expect(log).toContain('占位多轮改写 (MultiTurnRewrite)');
    expect(log).toContain('问答配置: 01 问题理解 → 占位多轮改写 (REWRITE_MULTI_TURN)');
    expect(log).toContain('ERROR: 占位错误');
    expect(log).toContain('artifact[sql] 占位SQL:');
    expect(log).toContain('SELECT 1 -- fixture');
    expect(log).toContain('attrs: {"k":"v"}');
  });

  it('导出文件名含时间戳与 agentId/queryId', () => {
    expect(buildTraceFileName(1, 42, 'log')).toMatch(/^supersonic-trace-\d{8}-\d{6}-a1-q42\.log$/);
    expect(buildTraceFileName(undefined, undefined, 'json')).toMatch(/-a0-q0\.json$/);
  });
});
