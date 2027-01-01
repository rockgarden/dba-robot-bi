// 基本信息纯逻辑单测(切片 p3-1 用例 2/4 的 payload 契约锁)。
import { describe, expect, it } from 'vitest';
import {
  buildCreateAgentPayload,
  buildNonVersionedPayload,
  emptyBasicFields,
  isBasicDirty,
  parseToolConfig,
  resolveDisplayFlags,
  toBasicFields,
} from './basic-dirty';
import type { Agent } from './api';

const agentFixture: Agent = {
  id: 2,
  name: '客服助手',
  description: '智能客服问答',
  status: 0,
  createdBy: 'jack',
  enableSearch: 0,
  enableFeedback: 0,
  examples: ['怎么退货'],
  toolConfig: JSON.stringify({ tools: [{ type: 'timeRangeCalculate' }], simpleMode: false, debugMode: false }),
  visualConfig: { enableSimpleMode: false, showDebugInfo: false, promptProfile: '' },
};

describe('parseToolConfig', () => {
  it('null/非法 JSON 按空配置处理;缺省 simpleMode=false、debugMode=true', () => {
    expect(parseToolConfig(null)).toEqual({ simpleMode: false, debugMode: true, tools: [] });
    expect(parseToolConfig('{{{')).toEqual({ simpleMode: false, debugMode: true, tools: [] });
    expect(parseToolConfig('[1,2]')).toEqual({ simpleMode: false, debugMode: true, tools: [] });
  });

  it('解析 tools 与展示开关', () => {
    const parsed = parseToolConfig('{"tools":[{"type":"a"}],"simpleMode":true,"debugMode":false}');
    expect(parsed).toEqual({ simpleMode: true, debugMode: false, tools: [{ type: 'a' }] });
  });
});

describe('resolveDisplayFlags', () => {
  it('精简模式开启时调试信息强制关闭', () => {
    expect(resolveDisplayFlags(true, true)).toEqual({ simpleMode: true, debugMode: false });
    expect(resolveDisplayFlags(false, true)).toEqual({ simpleMode: false, debugMode: true });
    expect(resolveDisplayFlags(false, false)).toEqual({ simpleMode: false, debugMode: false });
  });
});

describe('toBasicFields', () => {
  it('enableSearch!==0 语义(0→关,null/1→开);toolConfig 展示开关进表单', () => {
    expect(toBasicFields(agentFixture)).toMatchObject({
      name: '客服助手',
      enableSearch: false,
      simpleMode: false,
      debugMode: false,
      examples: ['怎么退货'],
    });
    expect(toBasicFields({}).enableSearch).toBe(true);
  });
});

describe('isBasicDirty', () => {
  it('任一字段变化即 dirty;examples 顺序敏感', () => {
    const base = emptyBasicFields();
    expect(isBasicDirty(base, base)).toBe(false);
    expect(isBasicDirty(base, { ...base, name: 'x' })).toBe(true);
    expect(isBasicDirty(base, { ...base, simpleMode: true })).toBe(true);
    expect(isBasicDirty(base, { ...base, examples: [] })).toBe(false);
    expect(isBasicDirty(base, { ...base, examples: ['a'] })).toBe(true);
    expect(
      isBasicDirty({ ...base, examples: ['a', 'b'] }, { ...base, examples: ['b', 'a'] }),
    ).toBe(true);
  });
});

describe('buildNonVersionedPayload', () => {
  it('用例 4 契约:仅非版本化字段;不含 promptProfile/chatAppConfig;不携带版本化内容', () => {
    const current = {
      name: '新名称',
      description: '新描述',
      categoryLabel: '经营分析',
      enableSearch: true,
      enableFeedback: true,
      simpleMode: false,
      debugMode: true,
      examples: ['  ', '问题1'],
    };
    const payload = buildNonVersionedPayload(2, agentFixture, current) as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(
      [
        'description',
        'enableFeedback',
        'enableSearch',
        'examples',
        'id',
        'name',
        'toolConfig',
        'visualConfig',
      ].sort(),
    );
    expect(payload).not.toHaveProperty('promptProfile');
    expect(payload).not.toHaveProperty('chatAppConfig');
    expect((payload.visualConfig as Record<string, unknown>)).toEqual({
      enableSimpleMode: false,
      showDebugInfo: true,
      categoryLabel: '经营分析',
    });
    // p3-3:tools 原样保留(raw 透传,未知类型 timeRangeCalculate 不丢)
    expect(JSON.parse(payload.toolConfig as string)).toEqual({
      tools: [{ type: 'timeRangeCalculate' }],
      simpleMode: false,
      debugMode: true,
    });
    // 空白示例被过滤;enableFeedback 由基本信息页签编辑
    expect(payload.examples).toEqual(['问题1']);
    expect(payload.enableFeedback).toBe(1);
  });

  it('精简模式联动:保存体 debugMode 强制 false(与表单隐藏一致)', () => {
    const current = { ...emptyBasicFields(), simpleMode: true };
    const payload = buildNonVersionedPayload(1, agentFixture, current) as Record<string, unknown>;
    expect(JSON.parse(payload.toolConfig as string)).toEqual({
      tools: [{ type: 'timeRangeCalculate' }],
      simpleMode: true,
      debugMode: false,
    });
    expect(payload.visualConfig).toEqual({ enableSimpleMode: true, showDebugInfo: false, categoryLabel: '' });
  });

  it('p3-3:无 toolConfig 的助理保存后 tools 为空数组(不写 undefined)', () => {
    const bare = { ...agentFixture, toolConfig: undefined } as Agent;
    const payload = buildNonVersionedPayload(2, bare, emptyBasicFields()) as Record<string, unknown>;
    expect(JSON.parse(payload.toolConfig as string)).toEqual({
      tools: [],
      simpleMode: false,
      debugMode: true,
    });
  });
});

describe('buildCreateAgentPayload', () => {
  it('用例 3 契约:场景模板合并且 prompt 一律空串(红线);toolConfig 带空 tools', () => {
    const form = {
      name: '  新助理  ',
      description: '描述',
      categoryLabel: '客户服务',
      enableSearch: true,
      enableFeedback: true,
      simpleMode: false,
      debugMode: true,
      examples: ['示例A', ''],
    };
    const payload = buildCreateAgentPayload(form, {
      smallTalk: { name: '闲聊问候', description: '寒暄', enable: true, prompt: 'SHOULD_NOT_LEAK' },
      dataInterpreter: { name: '数据解读', enable: undefined, prompt: 'LEAK_TOO' },
    });
    expect(payload.name).toBe('新助理');
    expect(payload.enableFeedback).toBe(1);
    expect(payload.visualConfig?.categoryLabel).toBe('客户服务');
    expect(payload.isOpen).toBe(0);
    expect(payload.examples).toEqual(['示例A']);
    expect(JSON.parse(payload.toolConfig ?? '{}')).toEqual({
      tools: [],
      simpleMode: false,
      debugMode: true,
    });
    // 红线:模板 prompt 不进新建 body
    expect(Object.values(payload.chatAppConfig ?? {}).every((app) => app.prompt === '')).toBe(true);
    expect(JSON.stringify(payload)).not.toContain('SHOULD_NOT_LEAK');
    expect(JSON.stringify(payload)).not.toContain('LEAK_TOO');
  });

  it('p3-3:toolsDraft 提供时已知类型白名单、历史类型原样保留;缺省空 tools', () => {
    const form = { ...emptyBasicFields(), name: '新助理' };
    const payload = buildCreateAgentPayload(form, {}, undefined, [
      { id: 't1', name: ' 问答 ', type: 'DATASET', dataSetIds: [3, 3], exampleQuestions: [' q '] },
      { id: 't2', name: '旧工具', type: 'NL2SQL_RULE', unknown: true, raw: { id: 't2', name: '旧工具', type: 'NL2SQL_RULE', dataSetIds: [11] } },
    ]);
    expect(JSON.parse(payload.toolConfig ?? '{}')).toEqual({
      tools: [
        { id: 't1', name: '问答', type: 'DATASET', dataSetIds: [3], exampleQuestions: ['q'] },
        { id: 't2', name: '旧工具', type: 'NL2SQL_RULE', dataSetIds: [11] },
      ],
      simpleMode: false,
      debugMode: true,
    });
  });
});
