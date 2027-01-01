// 工具配置纯逻辑单测(切片 p3-3,任务包签字用例 1/2)。
import { describe, expect, it } from 'vitest';
import {
  buildToolsDirty,
  newToolId,
  parseTools,
  serializeTools,
  type ToolDraft,
} from './tools-logic';

const datasetTool: ToolDraft = {
  id: 't1',
  name: '销售数据问答',
  type: 'DATASET',
  dataSetIds: [3, 1],
  exampleQuestions: ['占位问题一', '占位问题二'],
};
const pluginTool: ToolDraft = { id: 't2', name: '第三方插件', type: 'PLUGIN', plugins: [7] };

describe('parseTools(签字用例 1 前半:容错与归一)', () => {
  it('toolConfig 空/非法 JSON/非对象/tools 非数组 → 空数组(不抛)', () => {
    expect(parseTools(undefined)).toEqual([]);
    expect(parseTools(null)).toEqual([]);
    expect(parseTools('')).toEqual([]);
    expect(parseTools('not json{')).toEqual([]);
    expect(parseTools('["tools"]')).toEqual([]);
    expect(parseTools('{"tools":"x"}')).toEqual([]);
    expect(parseTools('{"tools":[null,42,"s"]}')).toEqual([]);
  });

  it('DATASET/PLUGIN 逐字段归一:字符串数字 id 收敛 number、去重;非字符串示例问题过滤', () => {
    const tools = parseTools(
      JSON.stringify({
        tools: [
          { id: 't1', name: '销售', type: 'DATASET', dataSetIds: ['3', 3, 1, 'x'], exampleQuestions: ['a', 5, 'b'] },
          { id: 't2', name: '插件', type: 'PLUGIN', plugins: ['7'] },
        ],
      }),
    );
    expect(tools).toEqual([
      { id: 't1', name: '销售', type: 'DATASET', dataSetIds: [3, 1], exampleQuestions: ['a', 'b'] },
      { id: 't2', name: '插件', type: 'PLUGIN', plugins: [7] },
    ]);
  });

  it('未知类型只读透传 id/name/type(不猜测不丢名)', () => {
    const tools = parseTools('{"tools":[{"id":"t9","name":"旧工具","type":"NL2SQL_RULE"}]}');
    expect(tools).toEqual([{ id: 't9', name: '旧工具', type: 'NL2SQL_RULE', unknown: true, raw: { id: 't9', name: '旧工具', type: 'NL2SQL_RULE' } }]);
  });

  it('缺 id 的已知类型补新 id(不中断)', () => {
    const tools = parseTools('{"tools":[{"name":"无名","type":"PLUGIN"}]}');
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({ name: '无名', type: 'PLUGIN' });
    expect((tools[0] as { id: string }).id).not.toBe('');
  });
});

describe('serializeTools(签字用例 1 后半:键集白名单防历史脏数据泄入)', () => {
  it('DATASET 恰 {id,name,type,dataSetIds,exampleQuestions};名称去空白、空问题剔除、id 去重', () => {
    const body = JSON.parse(
      serializeTools([
        { ...datasetTool, name: '  销售数据问答  ', dataSetIds: [3, 3, 1], exampleQuestions: [' a ', '', 'b'] },
      ]),
    );
    expect(body).toEqual({ tools: [{ id: 't1', name: '销售数据问答', type: 'DATASET', dataSetIds: [3, 1], exampleQuestions: ['a', 'b'] }] });
    expect(Object.keys(body.tools[0]).sort()).toEqual(['dataSetIds', 'exampleQuestions', 'id', 'name', 'type']);
  });

  it('PLUGIN 恰 {id,name,type,plugins};未知类型原样保留', () => {
    const body = JSON.parse(
      serializeTools([
        pluginTool,
        { id: 't9', name: '旧工具', type: 'NL2SQL_RULE', unknown: true, raw: { id: 't9', name: '旧工具', type: 'NL2SQL_RULE', dataSetIds: [11] } },
      ]),
    );
    expect(body).toEqual({ tools: [{ id: 't2', name: '第三方插件', type: 'PLUGIN', plugins: [7] }, { id: 't9', name: '旧工具', type: 'NL2SQL_RULE', dataSetIds: [11] }] });
    expect(Object.keys(body.tools[0]).sort()).toEqual(['id', 'name', 'plugins', 'type']);
  });

  it('多余键剥离:历史数据 queryTypes/modelIds 不泄入保存体', () => {
    const dirty = '{"tools":[{"id":"t1","name":"x","type":"DATASET","dataSetIds":[3],"exampleQuestions":["q"],"queryTypes":["NL2SQL_RULE"],"modelIds":[1]}]}';
    const body = JSON.parse(serializeTools(parseTools(dirty)));
    expect(body.tools[0]).toEqual({ id: 't1', name: 'x', type: 'DATASET', dataSetIds: [3], exampleQuestions: ['q'] });
    expect('queryTypes' in body.tools[0]).toBe(false);
    expect('modelIds' in body.tools[0]).toBe(false);
  });

  it('serialize(parse(cfg)) 往返一致(净配置)', () => {
    const cfg = serializeTools([datasetTool, pluginTool]);
    expect(serializeTools(parseTools(cfg))).toBe(cfg);
  });
});

describe('normalizeToolsForCompare/buildToolsDirty(签字用例 2:顺序无关与 dirty 判定)', () => {
  it('工具数组重排不误报;dataSetIds/plugins 集合语义(顺序无关)', () => {
    expect(buildToolsDirty(serializeTools([datasetTool, pluginTool]), [pluginTool, datasetTool])).toBe(false);
    expect(
      buildToolsDirty(serializeTools([{ ...datasetTool, dataSetIds: [3, 1] }]), [
        { ...datasetTool, dataSetIds: [1, 3] },
      ]),
    ).toBe(false);
  });

  it('示例问题保序(展示顺序有意义):增删或重排均判 dirty', () => {
    const base = serializeTools([{ ...datasetTool, exampleQuestions: ['占位问题一', '占位问题二'] }]);
    expect(buildToolsDirty(base, [{ ...datasetTool, exampleQuestions: ['占位问题一', '占位问题三'] }])).toBe(true);
    expect(buildToolsDirty(base, [{ ...datasetTool, exampleQuestions: ['占位问题二', '占位问题一'] }])).toBe(true);
  });

  it('数据集增删、名称变更判 dirty;名称空白差异不算 dirty', () => {
    const base = serializeTools([datasetTool]);
    expect(buildToolsDirty(base, [{ ...datasetTool, dataSetIds: [3, 1, 9] }])).toBe(true);
    expect(buildToolsDirty(base, [{ ...datasetTool, dataSetIds: [3] }])).toBe(true);
    expect(buildToolsDirty(base, [{ ...datasetTool, name: ' 销售数据问答 ' }])).toBe(false);
    expect(buildToolsDirty(base, [{ ...datasetTool, name: '改名' }])).toBe(true);
  });

  it('基线空/坏 JSON vs 空草稿 → 不 dirty;基线 vs 有工具 → dirty', () => {
    expect(buildToolsDirty(undefined, [])).toBe(false);
    expect(buildToolsDirty('', [])).toBe(false);
    expect(buildToolsDirty('not json{', [])).toBe(false);
    expect(buildToolsDirty(undefined, [pluginTool])).toBe(true);
  });

  it('类型切换中间态缺专属字段不抛(PLUGIN 无 plugins / DATASET 无 dataSetIds)', () => {
    const pluginMissing = { id: 't9', name: '新工具', type: 'PLUGIN' } as unknown as ToolDraft;
    const datasetMissing = { id: 't9', name: '新工具', type: 'DATASET' } as unknown as ToolDraft;
    expect(buildToolsDirty(undefined, [pluginMissing])).toBe(true);
    expect(buildToolsDirty(undefined, [datasetMissing])).toBe(true);
    expect(serializeTools([pluginMissing])).toContain('"plugins":[]');
  });

  it('newToolId 两次调用不重复', () => {
    expect(newToolId()).not.toBe(newToolId());
  });
});
