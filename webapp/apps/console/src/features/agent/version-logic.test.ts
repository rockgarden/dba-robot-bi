// 问答配置版本化纯逻辑测试(切片 p3-2,计划 §0.c 第一批;红线:断言不含 prompt 值,仅结构/空串)。
import { describe, expect, it } from 'vitest';
import type { Agent, ModelAppConfig } from './api';
import {
  buildCreateVersionPayload,
  buildQaDraft,
  computeQaDirty,
  emptyQaDraft,
  formatDiffValue,
  normalizeChatAppForCompare,
  resolveCreateVersionOutcome,
  snapshotToQaDraft,
} from './version-logic';

const templates: Record<string, ModelAppConfig> = {
  S2SQL_PARSER: { name: '语义SQL解析', description: 'd1', enable: true, prompt: 'TPL' },
  SMALL_TALK: { name: '闲聊与能力引导', description: 'd2', enable: true, prompt: 'TPL2' },
};

function agentWith(config: Record<string, unknown>, promptProfile = ''): Agent {
  return {
    id: 1,
    toolConfig: '{"tools":[]}',
    visualConfig: { promptProfile },
    chatAppConfig: config,
  } as unknown as Agent;
}

describe('normalizeChatAppForCompare(七字段归一)', () => {
  it('字符串数字/空串/null/undefined 归一,避免假 dirty', () => {
    expect(
      normalizeChatAppForCompare({
        enable: 1 as unknown as boolean,
        chatModelId: undefined,
        prompt: undefined,
        intercept: undefined,
        resultCorrectionEnabled: undefined,
        temperature: '0.7' as unknown as number,
        selfConsistencyNumber: '3' as unknown as number,
      }),
    ).toEqual({
      enable: true,
      chatModelId: null,
      prompt: '',
      intercept: null,
      resultCorrectionEnabled: null,
      temperature: 0.7,
      selfConsistencyNumber: 3,
    });
  });

  it('selfConsistencyNumber 截断;temperature 非数值→null', () => {
    expect(
      normalizeChatAppForCompare({ selfConsistencyNumber: 3.9, temperature: 'abc' as unknown as number }),
    ).toMatchObject({ selfConsistencyNumber: 3, temperature: null });
  });
});

describe('buildQaDraft / emptyQaDraft / snapshotToQaDraft', () => {
  it('键集=模板∪现配置;模板做底、当前覆盖;promptProfile 取 visualConfig 优先', () => {
    const draft = buildQaDraft(
      agentWith({ S2SQL_PARSER: { prompt: 'CUR', enable: true }, EXTRA_KEY: { prompt: '', enable: true } }, 'zh-cn'),
      templates,
    );
    expect(Object.keys(draft.chatAppConfig).sort()).toEqual(['EXTRA_KEY', 'S2SQL_PARSER', 'SMALL_TALK']);
    expect(draft.chatAppConfig.S2SQL_PARSER).toMatchObject({ prompt: 'CUR', description: 'd1' });
    expect(draft.chatAppConfig.SMALL_TALK).toMatchObject({ prompt: 'TPL2', enable: true });
    expect(draft.promptProfile).toBe('zh-cn');
  });

  it('visualConfig.promptProfile 缺省回退旧字段 promptProfile', () => {
    const agent = { promptProfile: 'en-us', chatAppConfig: {} } as unknown as Agent;
    expect(buildQaDraft(agent, templates).promptProfile).toBe('en-us');
  });

  it('emptyPrompt 仅对不在现配置中的键清空 prompt(红线:模板 prompt 不自动采集)', () => {
    const draft = buildQaDraft(agentWith({ S2SQL_PARSER: { prompt: 'CUR' } }), templates, {
      emptyPrompt: true,
    });
    expect(draft.chatAppConfig.S2SQL_PARSER?.prompt).toBe('CUR');
    expect(draft.chatAppConfig.SMALL_TALK?.prompt).toBe('');
  });

  it('emptyQaDraft:模板键集全量,prompt 全空串', () => {
    const draft = emptyQaDraft(templates);
    expect(Object.keys(draft.chatAppConfig).sort()).toEqual(['S2SQL_PARSER', 'SMALL_TALK']);
    expect(Object.values(draft.chatAppConfig).every((app) => app.prompt === '')).toBe(true);
  });

  it('snapshotToQaDraft:模板∪快照键,promptProfile 取快照', () => {
    const draft = snapshotToQaDraft(
      { promptProfile: 'auto', chatAppConfig: { NEW_KEY: { prompt: '', enable: true } } },
      templates,
    );
    expect(Object.keys(draft.chatAppConfig).sort()).toEqual(['NEW_KEY', 'S2SQL_PARSER', 'SMALL_TALK']);
    expect(draft.chatAppConfig.S2SQL_PARSER).toMatchObject({ prompt: 'TPL', enable: true });
    expect(draft.promptProfile).toBe('auto');
  });
});

describe('computeQaDirty', () => {
  it('场景级 dirty + promptProfile dirty + 计数', () => {
    const baseline = buildQaDraft(agentWith({ S2SQL_PARSER: { prompt: 'CUR', enable: true } }), templates);
    const current: typeof baseline = {
      promptProfile: baseline.promptProfile,
      chatAppConfig: {
        ...baseline.chatAppConfig,
        S2SQL_PARSER: { ...baseline.chatAppConfig.S2SQL_PARSER!, enable: false },
      },
    };
    expect(computeQaDirty(baseline, current)).toEqual({ dirtyKeys: ['S2SQL_PARSER'], promptProfileDirty: false, count: 1 });
    expect(
      computeQaDirty(baseline, { ...current, promptProfile: 'zh-cn' }),
    ).toMatchObject({ promptProfileDirty: true, count: 2 });
  });

  it('归一等价不误报:字符串数字 vs 数字', () => {
    const baseline = buildQaDraft(agentWith({ S2SQL_PARSER: { temperature: 0.7, enable: true } }), templates);
    const current: typeof baseline = {
      promptProfile: baseline.promptProfile,
      chatAppConfig: {
        ...baseline.chatAppConfig,
        S2SQL_PARSER: { ...baseline.chatAppConfig.S2SQL_PARSER!, temperature: '0.70' as unknown as number },
      },
    };
    expect(computeQaDirty(baseline, current).dirtyKeys).toEqual([]);
  });
});

describe('buildCreateVersionPayload(9 键白名单/透传/备注)', () => {
  it('chatAppConfig 逐场景 9 键;toolConfig 只读透传;remark 去空格、空则不带键', () => {
    const agent = agentWith({}, '');
    const draft = emptyQaDraft(templates);
    const payload = buildCreateVersionPayload(7, agent, draft, { remark: '  备注  ', activate: true });
    expect(payload.agentId).toBe(7);
    expect(payload.toolConfig).toBe('{"tools":[]}');
    expect(payload.remark).toBe('备注');
    expect(payload.activate).toBe(true);
    const app = (payload.chatAppConfig as Record<string, Record<string, unknown>>).S2SQL_PARSER!;
    expect(Object.keys(app).sort()).toEqual(
      [
        'name',
        'description',
        'prompt',
        'enable',
        'chatModelId',
        'intercept',
        'resultCorrectionEnabled',
        'temperature',
        'selfConsistencyNumber',
      ].sort(),
    );
    // 红线:仅断言结构,不断言 prompt 值(此处为空串以外不校验)
    expect(typeof app.prompt).toBe('string');
  });

  it('remark 仅空白 → 键省略', () => {
    const payload = buildCreateVersionPayload(7, agentWith({}, ''), emptyQaDraft(templates), {
      remark: '   ',
      activate: false,
    });
    expect(payload).not.toHaveProperty('remark');
  });

  it('p3-3:toolsDraft 提供时 toolConfig=白名单序列化(根恰 {tools};历史类型原样保留)', () => {
    const agent = {
      ...agentWith({}, ''),
      toolConfig: '{"tools":[{"id":"old","name":"旧","type":"NL2SQL_RULE"}],"simpleMode":true}',
    };
    const payload = buildCreateVersionPayload(7, agent, emptyQaDraft(templates), {
      activate: true,
      toolsDraft: [
        { id: 't1', name: ' 问答 ', type: 'DATASET', dataSetIds: [3, 1], exampleQuestions: [' a ', ''] },
        { id: 't2', name: '插件', type: 'PLUGIN', plugins: [7] },
      ],
    });
    expect(JSON.parse(payload.toolConfig ?? '{}')).toEqual({
      tools: [
        { id: 't1', name: '问答', type: 'DATASET', dataSetIds: [3, 1], exampleQuestions: ['a'] },
        { id: 't2', name: '插件', type: 'PLUGIN', plugins: [7] },
      ],
    });
  });

  it('p3-3:toolsDraft 未提供时保持只读透传(未知历史类型不动)', () => {
    const raw = '{"tools":[{"id":"old","name":"旧","type":"NL2SQL_RULE"}],"simpleMode":true}';
    const payload = buildCreateVersionPayload(
      7,
      { ...agentWith({}, ''), toolConfig: raw },
      emptyQaDraft(templates),
      {
        activate: true,
      },
    );
    expect(payload.toolConfig).toBe(raw);
  });
});

describe('resolveCreateVersionOutcome(四分支归一)', () => {
  it.each([
    [undefined, true, 5, 1, 'saved-activated'],
    [true, true, 1, 1, 'same-as-current'],
    [true, true, 3, 1, 'reuse-historical'],
    [false, false, 4, 1, 'saved-candidate'],
    [true, false, 4, 1, 'reuse-candidate'],
  ] as const)('created=%s activate=%s version=%s prevActive=%s → %s', (created, activate, version, prevActive, expected) => {
    expect(resolveCreateVersionOutcome(created, activate, version, prevActive)).toBe(expected);
  });
});

describe('formatDiffValue', () => {
  const llmNameOf = (id: number) => (id === 1 ? '模型A' : undefined);

  it('chatModelId:名称 (#id)/#id/未设置', () => {
    expect(formatDiffValue('chatModelId', 1, llmNameOf)).toBe('模型A (#1)');
    expect(formatDiffValue('chatModelId', 9, llmNameOf)).toBe('#9');
    expect(formatDiffValue('chatModelId', null, llmNameOf)).toBe('未设置 / 继承');
  });

  it('enable/intercept 三态;resultCorrectionEnabled 三态', () => {
    expect(formatDiffValue('enable', null)).toBe('未设置(跟随全局)');
    expect(formatDiffValue('enable', true)).toBe('开启');
    expect(formatDiffValue('intercept', false)).toBe('关闭');
    expect(formatDiffValue('resultCorrectionEnabled', undefined)).toBe('跟随全局设置');
    expect(formatDiffValue('resultCorrectionEnabled', true)).toBe('开启');
  });

  it('promptProfile 选项映射;prompt 空串→跟随系统默认;其余 null→未设置', () => {
    expect(formatDiffValue('promptProfile', 'zh-cn')).toContain('zh-cn');
    expect(formatDiffValue('promptProfile', '')).toBe('跟随系统全局配置');
    // 红线:不写 prompt 值进断言,仅校验空串/占位语义
    expect(formatDiffValue('prompt', '')).toBe('(跟随系统默认模板)');
    expect(formatDiffValue('temperature', null)).toBe('(未设置 / 继承默认)');
    expect(formatDiffValue('temperature', 0.5)).toBe('0.5');
  });
});
