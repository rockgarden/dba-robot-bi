// 系统设置纯逻辑用例(切片 p5-3;依赖引擎/保存体/字段渲染语义,legacy System/index.tsx 对齐)。
import { describe, expect, it } from 'vitest';
import type { ConfigParameter, SystemConfig } from './api';
import {
  buildSaveBody,
  cascadedDefaults,
  countDirtyByModule,
  groupByModule,
  initFormState,
  isLegacyNotRecommended,
  isVisible,
  listOptions,
  matchesParameterFilter,
  showSelfConsistencyTip,
  sliderBounds,
  validateRequired,
} from './system-logic';

function param(overrides: Partial<ConfigParameter>): ConfigParameter {
  return {
    dataType: 'string',
    name: '占位参数',
    comment: '占位说明',
    value: '1',
    module: '占位模块',
    ...overrides,
  };
}

describe('groupByModule', () => {
  it('按 module 保序分组,首现顺序即组顺序', () => {
    const groups = groupByModule([
      param({ name: 'a', module: '模块乙' }),
      param({ name: 'b', module: '模块甲' }),
      param({ name: 'c', module: '模块乙' }),
    ]);
    expect(groups.map((group) => group.module)).toEqual(['模块乙', '模块甲']);
    const [groupYi, groupJia] = groups;
    expect(groupYi?.items.map((item) => item.name)).toEqual(['a', 'c']);
    expect(groupJia?.items.map((item) => item.name)).toEqual(['b']);
  });

  it('缺 module 的参数归空串组', () => {
    const groups = groupByModule([param({ name: 'a', module: undefined })]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.module).toBe('');
  });
});

describe('initFormState', () => {
  it('values 覆盖全部参数名,admins 取配置行', () => {
    const config: SystemConfig = {
      admins: ['占位管理员'],
      parameters: [param({ name: 'a', value: 'x' }), param({ name: 'b', value: '' })],
    };
    const state = initFormState(config);
    expect(state.values).toEqual({ a: 'x', b: '' });
    expect(state.admins).toEqual(['占位管理员']);
  });

  it('缺 admins 归空数组', () => {
    expect(initFormState({ parameters: [] }).admins).toEqual([]);
  });
});

describe('isVisible', () => {
  it('无依赖默认可见;visible=false 直接隐藏', () => {
    const values = { mode: 'x' };
    expect(isVisible(param({}), values)).toBe(true);
    expect(isVisible(param({ visible: false }), values)).toBe(false);
  });

  it('show.includesValue 命中显示,不命中隐藏;多条依赖全过才显示', () => {
    const values = { mode: 'x', kind: 'y' };
    expect(
      isVisible(param({ dependencies: [{ name: 'mode', show: { includesValue: ['x', 'z'] } }] }), values),
    ).toBe(true);
    expect(
      isVisible(param({ dependencies: [{ name: 'mode', show: { includesValue: ['z'] } }] }), values),
    ).toBe(false);
    expect(
      isVisible(
        param({
          dependencies: [
            { name: 'mode', show: { includesValue: ['x'] } },
            { name: 'kind', show: { includesValue: ['q'] } },
          ],
        }),
        values,
      ),
    ).toBe(false);
  });

  it('无 show 声明的依赖不影响显隐', () => {
    expect(isVisible(param({ dependencies: [{ name: 'mode' }] }), {})).toBe(true);
  });
});

describe('cascadedDefaults', () => {
  const parameters = [
    param({
      name: '受影响参数',
      dependencies: [
        { name: 'mode', show: { includesValue: ['x'] } },
        { name: 'mode', setDefaultValue: { x: '默认甲', y: '默认乙' } },
      ],
    }),
    param({ name: '无关参数', dependencies: [{ name: 'other', setDefaultValue: { q: 'z' } }] }),
  ];

  it('依赖了变更字段的参数取映射值,无关参数不写', () => {
    expect(cascadedDefaults('mode', parameters, { mode: 'x' })).toEqual({ 受影响参数: '默认甲' });
  });

  it('取最后一个带 setDefaultValue 的依赖声明', () => {
    const multi = [
      param({
        name: 'p',
        dependencies: [
          { name: 'mode', setDefaultValue: { x: '前者' } },
          { name: 'mode', setDefaultValue: { x: '后者' } },
        ],
      }),
    ];
    expect(cascadedDefaults('mode', multi, { mode: 'x' })).toEqual({ p: '后者' });
  });

  it('依赖字段当前值为空或映射无命中时不写', () => {
    expect(cascadedDefaults('mode', parameters, {})).toEqual({});
    expect(cascadedDefaults('mode', parameters, { mode: '未知值' })).toEqual({});
  });
});

describe('buildSaveBody', () => {
  it('整包 spread + admins 替换 + 表单值表覆盖对应参数 value', () => {
    const config: SystemConfig = {
      id: 7,
      admin: '占位管理员',
      admins: ['旧管理员'],
      parameters: [param({ name: 'a', value: '旧值' }), param({ name: 'b', value: '保持' })],
    };
    const body = buildSaveBody(config, { a: '新值' }, ['新管理员']);
    expect(body.id).toBe(7);
    expect(body.admin).toBe('占位管理员');
    expect(body.admins).toEqual(['新管理员']);
    expect(body.parameters[0]).toMatchObject({ name: 'a', value: '新值' });
    expect(body.parameters[1]).toMatchObject({ name: 'b', value: '保持' });
  });
});

describe('validateRequired', () => {
  it('可见且 require 的空值报错,隐藏的 require 不报', () => {
    const parameters = [
      param({ name: '必填项', comment: '必填说明', require: true }),
      param({ name: '隐藏必填', require: true, visible: false }),
    ];
    const errors = validateRequired(parameters, { 必填项: '', 隐藏必填: '' });
    expect(Object.keys(errors)).toEqual(['必填项']);
    expect(errors['必填项']).toBe('必填说明');
  });

  it('非空通过', () => {
    expect(validateRequired([param({ name: 'a', require: true })], { a: '有值' })).toEqual({});
  });
});

describe('字段渲染特例', () => {
  it('self-consistency 提示条:该名+number+值>1 才显示', () => {
    const item = param({ dataType: 'number', name: 's2.parser.self-consistency.number' });
    expect(showSelfConsistencyTip(item, '3')).toBe(true);
    expect(showSelfConsistencyTip(item, '1')).toBe(false);
    expect(showSelfConsistencyTip(param({ dataType: 'number', name: 'other' }), '3')).toBe(false);
    expect(showSelfConsistencyTip(param({ dataType: 'string', name: 's2.parser.self-consistency.number' }), '3')).toBe(false);
  });

  it('历史兼容不推荐名单两个名字', () => {
    expect(isLegacyNotRecommended('s2.mapper.agent.top1-fallback.enable')).toBe(true);
    expect(isLegacyNotRecommended('s2.parser.rule.corrector.enable')).toBe(true);
    expect(isLegacyNotRecommended('other')).toBe(false);
  });

  it('slider 边界缺省 0..1 step 0.1,声明值生效', () => {
    expect(sliderBounds(param({}))).toEqual({ min: 0, max: 1, step: 0.1 });
    expect(
      sliderBounds(
        param({
          sliderConfig: {
            start: { text: '精确', value: 0 },
            end: { text: '随机', value: 1 },
            unit: 0.05,
          },
        }),
      ),
    ).toEqual({ min: 0, max: 1, step: 0.05 });
  });

  it('list 选项:字符串与 {label,value} 对象两形态', () => {
    expect(listOptions(param({ candidateValues: ['甲', { label: '乙标签', value: '乙值' }] }))).toEqual([
      { label: '甲', value: '甲' },
      { label: '乙标签', value: '乙值' },
    ]);
    expect(listOptions(param({ candidateValues: undefined }))).toEqual([]);
  });
});

describe('matchesParameterFilter 与 countDirtyByModule', () => {
  it('keyword 大小写不敏感匹配 comment/name/description', () => {
    const p = param({ name: 's2.demo.Temp', comment: '采样温度', description: '控制 LLM 随机度' });
    expect(matchesParameterFilter(p, { keyword: 'temp', onlyDirty: false, currentValue: '0.5', baselineValue: '0.5' })).toBe(true);
    expect(matchesParameterFilter(p, { keyword: '温度', onlyDirty: false, currentValue: '0.5', baselineValue: '0.5' })).toBe(true);
    expect(matchesParameterFilter(p, { keyword: 'llm', onlyDirty: false, currentValue: '0.5', baselineValue: '0.5' })).toBe(true);
    expect(matchesParameterFilter(p, { keyword: '不匹配', onlyDirty: false, currentValue: '0.5', baselineValue: '0.5' })).toBe(false);
  });

  it('onlyDirty 仅保留相对基线有变更的参数', () => {
    const p = param({ name: 'a' });
    expect(matchesParameterFilter(p, { keyword: '', onlyDirty: true, currentValue: '1', baselineValue: '1' })).toBe(false);
    expect(matchesParameterFilter(p, { keyword: '', onlyDirty: true, currentValue: '2', baselineValue: '1' })).toBe(true);
  });

  it('countDirtyByModule 按模块统计脏修改数量', () => {
    const groups = groupByModule([
      param({ name: 'a', module: '甲' }),
      param({ name: 'b', module: '甲' }),
      param({ name: 'c', module: '乙' }),
    ]);
    const counts = countDirtyByModule(
      groups,
      { a: '2', b: '1', c: '9' },
      { a: '1', b: '1', c: '9' },
    );
    expect(counts.get('甲')).toBe(1);
    expect(counts.get('乙')).toBe(0);
  });
});
