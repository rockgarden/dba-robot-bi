// metric-form-logic 纯逻辑单测(切片 p4b-2;红线:fixture 全占位串零真实业务名)。
import { describe, expect, it } from 'vitest';
import type { MetricRow } from './api';
import {
  DEFINE_PARAMS_KEY,
  buildMetricAliasBody,
  buildMetricDescBody,
  buildMetricSaveBody,
  dirtySnapshot,
  draftFromRow,
  emptyDraft,
  formatUpdatedAt,
  splitCsv,
  topdownSort,
  validateMetricDraft,
} from './metric-form-logic';

const BASE_ROW: MetricRow = {
  id: 11,
  modelId: 2,
  domainId: 1,
  name: '占位指标甲',
  bizName: 's2_placeholder_metric_a',
  description: '占位口径',
  sensitiveLevel: 1,
  isTag: 0,
  isPublish: 1,
  status: 1,
  alias: '别名甲,别名乙',
  classifications: ['分类甲'],
  metricDefineType: 'MEASURE',
  metricDefineByMeasureParams: {
    expr: 'measure_a + measure_b',
    measures: [{ bizName: 's2_model_a_measure_a', constraint: 'dim_a = "1"' }],
  },
  dataFormatType: 'decimal',
  dataFormat: { decimalPlaces: 2, needMultiply100: false },
  relateDimension: { drillDownDimensions: [{ dimensionId: 5 }] },
  ext: { manualDescription: '占位锁定口径' },
  updatedAt: '2026-12-27T10:00:00.000+08:00',
};

describe('DEFINE_PARAMS_KEY', () => {
  it('三种定义类型映射 legacy 参数组键', () => {
    expect(DEFINE_PARAMS_KEY.MEASURE).toBe('metricDefineByMeasureParams');
    expect(DEFINE_PARAMS_KEY.METRIC).toBe('metricDefineByMetricParams');
    expect(DEFINE_PARAMS_KEY.FIELD).toBe('metricDefineByFieldParams');
  });
});

describe('splitCsv', () => {
  it('逗号拆分+去空白+去空段', () => {
    expect(splitCsv(' 甲 , 乙,, 丙 ')).toEqual(['甲', '乙', '丙']);
    expect(splitCsv('')).toEqual([]);
    expect(splitCsv('  ')).toEqual([]);
  });
});

describe('draftFromRow', () => {
  it('整行回填:alias 逗号串原样、三类型组独立回填、dataFormat 缺省兜底', () => {
    const draft = draftFromRow(BASE_ROW);
    expect(draft.name).toBe('占位指标甲');
    expect(draft.aliasText).toBe('别名甲,别名乙');
    expect(draft.classificationsText).toBe('分类甲');
    expect(draft.metricDefineType).toBe('MEASURE');
    expect(draft.exprState.MEASURE.expr).toBe('measure_a + measure_b');
    expect(draft.exprState.MEASURE.measures).toHaveLength(1);
    expect(draft.exprState.METRIC.expr).toBe('');
    expect(draft.dataFormatType).toBe('decimal');
    expect(draft.decimalPlaces).toBe(2);
    // 下钻不走 row.relateDimension(legacy queryDrillDownDimension 独立接口回填)
    expect(draft.drillDownDimensions).toEqual([]);
  });

  it('空行回填走默认值(dataFormatType 空串、MEASURE 兜底)', () => {
    const draft = draftFromRow({});
    expect(draft.metricDefineType).toBe('MEASURE');
    expect(draft.dataFormatType).toBe('');
    expect(draft.decimalPlaces).toBe(2);
    expect(draft.needMultiply100).toBe(false);
  });
});

describe('validateMetricDraft', () => {
  it('通过返回 null', () => {
    const draft = { ...emptyDraft(), name: '占位', bizName: 's2_p' };
    draft.exprState.MEASURE = { expr: 'measure_a', measures: [{ bizName: 'measure_a' }] };
    expect(validateMetricDraft(draft)).toBeNull();
  });

  it('name/bizName/expr/清单 四类校验', () => {
    const empty = emptyDraft();
    expect(validateMetricDraft(empty)?.field).toBe('name');
    const noBiz = { ...empty, name: '占位' };
    expect(validateMetricDraft(noBiz)?.field).toBe('bizName');
    const noExpr = { ...noBiz, bizName: 's2_p' };
    expect(validateMetricDraft(noExpr)).toEqual({ field: 'expr', message: '请输入度量表达式' });
    const noItems = { ...noExpr, exprState: { ...noExpr.exprState, MEASURE: { expr: 'measure_a', measures: [] } } };
    const fail = validateMetricDraft(noItems);
    expect(fail?.field).toBe('items');
    expect(fail?.message).toBe('请添加一个度量');
  });
});

describe('buildMetricSaveBody', () => {
  it('MEASURE 新建:恰键保存体+清单整行含 constraint+dataFormat 进体', () => {
    const draft = draftFromRow({});
    draft.name = ' 占位指标乙 ';
    draft.bizName = 's2_placeholder_metric_b';
    draft.aliasText = '别名丙, 别名丁';
    draft.classificationsText = '分类乙, 分类丙';
    draft.dataFormatType = 'percent';
    draft.decimalPlaces = 1;
    draft.needMultiply100 = true;
    draft.exprState.MEASURE = {
      expr: 'measure_a',
      measures: [{ bizName: 's2_model_a_measure_a', constraint: 'dim_b = "2"' }],
    };
    const body = buildMetricSaveBody({ draft, modelId: 2 });
    expect(body.modelId).toBe(2);
    expect(body.name).toBe('占位指标乙');
    expect(body.alias).toBe('别名丙, 别名丁');
    expect(body.classifications).toEqual(['分类乙', '分类丙']);
    expect(body.metricDefineType).toBe('MEASURE');
    expect(body.metricDefineByMeasureParams).toEqual({
      expr: 'measure_a',
      measures: [{ bizName: 's2_model_a_measure_a', constraint: 'dim_b = "2"' }],
    });
    expect(body.metricDefineByMetricParams).toBeUndefined();
    expect(body.metricDefineByFieldParams).toBeUndefined();
    expect(body.dataFormatType).toBe('percent');
    expect(body.dataFormat).toEqual({ decimalPlaces: 1, needMultiply100: true });
    expect(body.relateDimension).toEqual({ drillDownDimensions: [] });
  });

  it('dataFormatType 空串删除 dataFormat 键(legacy delete queryParams.dataFormat)', () => {
    const draft = draftFromRow({});
    draft.exprState.MEASURE = { expr: 'measure_a', measures: [{ bizName: 'measure_a' }] };
    const body = buildMetricSaveBody({ draft, modelId: 2 });
    expect(body.dataFormatType).toBe('');
    expect('dataFormat' in body).toBe(false);
  });

  it('编辑态:基线 spread 防覆盖 ext/isTag/status,带 id,relateDimension 合并基线下钻', () => {
    const draft = draftFromRow(BASE_ROW, [{ dimensionId: 5 }, { dimensionId: 7 }]);
    const body = buildMetricSaveBody({ draft, baseRow: BASE_ROW, modelId: 2, metricId: 11 });
    expect(body.id).toBe(11);
    expect(body.ext).toEqual({ manualDescription: '占位锁定口径' });
    expect(body.isTag).toBe(0);
    expect(body.status).toBe(1);
    expect(body.relateDimension).toEqual({
      drillDownDimensions: [{ dimensionId: 5 }, { dimensionId: 7 }],
    });
  });

  it('切换类型后仅当前类型参数组进体(METRIC 恰 {bizName,id} 形态由勾选层保证)', () => {
    const draft = draftFromRow(BASE_ROW);
    draft.metricDefineType = 'METRIC';
    draft.exprState.METRIC = {
      expr: 'metric_a + metric_b',
      metrics: [{ bizName: 's2_placeholder_metric_a', id: 11 }],
    };
    const body = buildMetricSaveBody({ draft, baseRow: BASE_ROW, modelId: 2, metricId: 11 });
    expect(body.metricDefineType).toBe('METRIC');
    expect(body.metricDefineByMetricParams).toEqual({
      expr: 'metric_a + metric_b',
      metrics: [{ bizName: 's2_placeholder_metric_a', id: 11 }],
    });
    // 基线旧组随 formValRef spread 保留、当前组覆盖同键(legacy 真实提交形态,后端按类型取组)
    expect(body.metricDefineByMeasureParams).toEqual(BASE_ROW.metricDefineByMeasureParams);
  });
});

describe('AI 调用体', () => {
  it('alias 体=纯基线整行(不掺草稿)', () => {
    const body = buildMetricAliasBody(BASE_ROW);
    expect(body).toEqual({ ...BASE_ROW });
  });

  it('desc 体:基线+草稿字段+ext 合并+alias 串+dataFormat 裁剪+当前组叠基线组', () => {
    const draft = draftFromRow(BASE_ROW);
    draft.metricDefineType = 'MEASURE';
    draft.exprState.MEASURE = {
      expr: 'measure_a + measure_b + measure_c',
      measures: [{ bizName: 'measure_a', constraint: '' }],
    };
    draft.dataFormatType = '';
    const body = buildMetricDescBody({ draft, baseRow: BASE_ROW, modelId: 2 });
    expect(body.modelId).toBe(2);
    expect(body.ext).toEqual({ manualDescription: '占位锁定口径' });
    expect(body.alias).toBe('别名甲,别名乙');
    expect(body.dataFormat).toBeUndefined();
    expect(body.metricDefineType).toBe('MEASURE');
    expect(body.metricDefineByMeasureParams).toEqual({
      expr: 'measure_a + measure_b + measure_c',
      measures: [{ bizName: 'measure_a', constraint: '' }],
    });
  });
});

describe('topdownSort', () => {
  const LIST = [
    { bizName: 'measure_c', orderNumber: 1 },
    { bizName: 'measure_a', orderNumber: 9999 },
    { bizName: 'measure_b' },
    { bizName: 'measure_d', orderNumber: 2 },
  ];

  it('已选置顶+orderNumber 升序 9999 兜底+同序按键稳定', () => {
    const sorted = topdownSort(LIST, ['measure_b'], (item) => item.bizName);
    expect(sorted.map((item) => item.bizName)).toEqual([
      'measure_b',
      'measure_c',
      'measure_d',
      'measure_a',
    ]);
  });

  it('未选全表按 orderNumber 排', () => {
    const sorted = topdownSort(LIST, [], (item) => item.bizName);
    expect(sorted.map((item) => item.bizName)).toEqual([
      'measure_c',
      'measure_d',
      'measure_a',
      'measure_b',
    ]);
  });
});

describe('dirtySnapshot / formatUpdatedAt', () => {
  it('快照=整草稿 JSON 串;改任意字段串变化', () => {
    const draft = draftFromRow(BASE_ROW);
    const snap = dirtySnapshot(draft);
    expect(snap).toBe(JSON.stringify(draft));
    draft.name = '改动';
    expect(dirtySnapshot(draft)).not.toBe(snap);
  });

  it('时间展示:T 转空格截秒', () => {
    expect(formatUpdatedAt(BASE_ROW)).toBe('2026-12-27 10:00:00');
  });
});
