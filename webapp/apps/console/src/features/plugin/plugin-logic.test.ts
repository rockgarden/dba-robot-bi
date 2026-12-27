// 插件纯逻辑单测(p3-4 任务包 §1):保存体白名单恰键是核心断言(签字点 3)。
// 红线:fixture 占位串,零真实 url/业务内容。
import { describe, expect, it } from 'vitest';
import {
  dataSetListLabels,
  emptyDraft,
  parseParseModeConfig,
  parsePluginConfig,
  rowToDraft,
  serializePluginBody,
  serializeParamRow,
  validateDraft,
} from './plugin-logic';
import type { PluginRow } from './api';

const row = (overrides: Partial<PluginRow>): PluginRow => ({
  id: 1,
  name: '占位插件',
  type: 'WEB_SERVICE',
  parseMode: 'FUNCTION_CALL',
  pattern: '占位函数描述',
  dataSetList: [-1],
  config: JSON.stringify({ url: 'https://plugin.example.test/v1', paramOptions: [] }),
  parseModeConfig: JSON.stringify({ name: '占位函数名', description: '占位函数描述', examples: ['占位示例 1'] }),
  updatedBy: '占位人',
  ...overrides,
});

describe('parsePluginConfig', () => {
  it('解析 url/参数行并跳过 FORWARD(高度单取)', () => {
    const parsed = parsePluginConfig(
      JSON.stringify({
        url: 'https://plugin.example.test/v1',
        paramOptions: [
          { paramType: 'CUSTOM', key: '占位参数', value: '占位值' },
          { paramType: 'SEMANTIC', key: '占位维度参数', dataSetId: 2, elementId: '7' },
          { paramType: 'FORWARD', key: 'height', value: 480 },
        ],
      }),
    );
    expect(parsed.url).toBe('https://plugin.example.test/v1');
    expect(parsed.height).toBe('480');
    expect(parsed.params).toHaveLength(2);
    expect(parsed.params[0]).toMatchObject({ paramType: 'CUSTOM', key: '占位参数', value: '占位值' });
    expect(parsed.params[1]).toMatchObject({ paramType: 'SEMANTIC', dataSetId: 2, elementId: '7' });
  });

  it('坏串/空串/缺键容错回空', () => {
    expect(parsePluginConfig('not-json')).toEqual({ url: '', params: [], height: '' });
    expect(parsePluginConfig(undefined)).toEqual({ url: '', params: [], height: '' });
    expect(parsePluginConfig('{"url":12}').url).toBe('');
  });
});

describe('parseParseModeConfig', () => {
  it('恰三键解析;examples 过滤非串与空行', () => {
    const parsed = parseParseModeConfig(
      JSON.stringify({ name: '占位函数名', description: '占位', examples: ['占位示例 1', '', 42, null] }),
    );
    expect(parsed).toEqual({ name: '占位函数名', description: '占位', examples: ['占位示例 1'] });
  });

  it('坏串容错回空', () => {
    expect(parseParseModeConfig('not-json')).toEqual({ name: '', description: '', examples: [] });
  });
});

describe('serializeParamRow', () => {
  it('CUSTOM 恰键;空 value 剥离', () => {
    expect(serializeParamRow({ key: ' 占位参数 ', paramType: 'CUSTOM', value: '', dataSetId: null, elementId: '' }))
      .toEqual({ paramType: 'CUSTOM', key: '占位参数' });
    expect(serializeParamRow({ key: 'p', paramType: 'CUSTOM', value: '占位值', dataSetId: null, elementId: '' }))
      .toEqual({ paramType: 'CUSTOM', key: 'p', value: '占位值' });
  });

  it('SEMANTIC 恰键;缺 dataSetId 丢弃;elementId 空剥离', () => {
    expect(serializeParamRow({ key: 'p', paramType: 'SEMANTIC', value: '', dataSetId: 2, elementId: '7' }))
      .toEqual({ paramType: 'SEMANTIC', key: 'p', dataSetId: 2, elementId: 7 });
    expect(serializeParamRow({ key: 'p', paramType: 'SEMANTIC', value: '', dataSetId: 2, elementId: '' }))
      .toEqual({ paramType: 'SEMANTIC', key: 'p', dataSetId: 2 });
    expect(serializeParamRow({ key: 'p', paramType: 'SEMANTIC', value: '', dataSetId: null, elementId: '' })).toBeNull();
  });

  it('空 key 行丢弃', () => {
    expect(serializeParamRow({ key: '  ', paramType: 'CUSTOM', value: 'v', dataSetId: null, elementId: '' })).toBeNull();
  });
});

describe('serializePluginBody(签字点 3 白名单)', () => {
  it('恰八键;FORWARD height 恒追加;parseModeConfig 恰三键无 parameters;空行过滤', () => {
    const draft = {
      ...emptyDraft(),
      id: 5,
      name: ' 占位插件 ',
      type: 'WEB_SERVICE',
      parseMode: 'FUNCTION_CALL',
      pattern: '占位函数描述',
      functionName: ' 占位函数名 ',
      examples: [' 占位示例 1 ', '   '],
      dataSetList: [1, -1],
      url: ' https://plugin.example.test/v1 ',
      params: [
        { key: '占位参数', paramType: 'CUSTOM' as const, value: '占位值', dataSetId: null, elementId: '' },
        { key: '  ', paramType: 'CUSTOM' as const, value: '被过滤', dataSetId: null, elementId: '' },
      ],
      height: '480',
    };
    const body = serializePluginBody(draft);
    expect(Object.keys(body).sort()).toEqual(
      ['config', 'dataSetList', 'id', 'name', 'parseMode', 'parseModeConfig', 'pattern', 'type'].sort(),
    );
    expect(body.id).toBe(5);
    expect(body.name).toBe('占位插件');
    const config = JSON.parse(body.config);
    expect(Object.keys(config).sort()).toEqual(['paramOptions', 'url'].sort());
    expect(config.url).toBe('https://plugin.example.test/v1');
    // 空行被过滤 + FORWARD height 追加
    expect(config.paramOptions).toEqual([
      { paramType: 'CUSTOM', key: '占位参数', value: '占位值' },
      { paramType: 'FORWARD', key: 'height', value: 480 },
    ]);
    const parseModeConfig = JSON.parse(body.parseModeConfig);
    expect(Object.keys(parseModeConfig).sort()).toEqual(['description', 'examples', 'name'].sort());
    expect(parseModeConfig).toEqual({
      name: '占位函数名',
      description: '占位函数描述',
      examples: ['占位示例 1'],
    });
    // 不写 parameters 死数据(后端 PluginParseConfig 无此字段)
    expect('parameters' in parseModeConfig).toBe(false);
  });

  it('新建体无 id;高度为空时 FORWARD 行不带 value', () => {
    const body = serializePluginBody({ ...emptyDraft(), name: '占位', url: 'https://plugin.example.test/x' });
    expect('id' in body).toBe(false);
    const config = JSON.parse(body.config);
    expect(config.paramOptions).toEqual([{ paramType: 'FORWARD', key: 'height' }]);
  });
});

describe('rowToDraft / emptyDraft / validate', () => {
  it('行回填:config 与 parseModeConfig 解析;pattern 以顶层为准', () => {
    const draft = rowToDraft(
      row({
        config: JSON.stringify({
          url: 'https://plugin.example.test/v1',
          paramOptions: [{ paramType: 'FORWARD', key: 'height', value: 300 }],
        }),
        parseModeConfig: JSON.stringify({
          name: '占位函数名',
          description: '旧描述(应被顶层覆盖)',
          examples: ['占位示例 1'],
        }),
      }),
    );
    expect(draft).toMatchObject({
      id: 1,
      name: '占位插件',
      pattern: '占位函数描述',
      functionName: '占位函数名',
      examples: ['占位示例 1'],
      url: 'https://plugin.example.test/v1',
      height: '300',
      params: [],
    });
  });

  it('必填校验:名称与 url', () => {
    expect(validateDraft({ ...emptyDraft() })).toEqual({ name: 'required', url: 'required' });
    expect(validateDraft({ ...emptyDraft(), name: '占位', url: 'https://x.example.test' })).toEqual({});
  });
});

describe('dataSetListLabels', () => {
  it('-1 映射默认文案;未知 id #id 透出', () => {
    const names = new Map([
      [1, '数据集一'],
      [2, '数据集二'],
    ]);
    expect(dataSetListLabels([-1, 1, 99], names, '默认')).toEqual(['默认', '数据集一', '#99']);
  });
});
