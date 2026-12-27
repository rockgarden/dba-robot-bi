// explore-logic 纯逻辑单测(切片 p5-1;红线:fixture 全占位串零真实业务名)。
import { describe, expect, it } from 'vitest';
import type { StructColumn } from './api';
import {
  buildDetailColumns,
  buildDimValueQuery,
  buildRecentDateRange,
  buildStructQuery,
  buildTrendSeries,
  formatAxisValue,
  formatDecimal,
  formatTrendValue,
  mapDimensionIds,
  resolveColumnFormats,
  sortRowsByDateColumn,
} from './explore-logic';

const DIM_LIST = [
  { id: 5, bizName: 'dim_placeholder_a', name: '占位维度甲' },
  { id: 6, bizName: 'dim_placeholder_b', name: '占位维度乙' },
  { id: 7, bizName: 'dim_placeholder_c', name: '占位维度丙' },
];

describe('buildRecentDateRange', () => {
  it('近 7 天=今天-6 起(legacy subtract(6))', () => {
    const range = buildRecentDateRange(7, new Date('2026-12-27T00:00:00Z'));
    expect(range.startDate).toBe('2026-12-21');
    expect(range.endDate).toBe('2026-12-27');
  });

  it('近 30/90 天头尾差 N-1 天', () => {
    const d30 = buildRecentDateRange(30, new Date('2026-12-27T00:00:00Z'));
    expect(d30.startDate).toBe('2026-11-28');
    const d90 = buildRecentDateRange(90, new Date('2026-12-27T00:00:00Z'));
    expect(d90.startDate).toBe('2026-09-29');
  });
});

describe('mapDimensionIds', () => {
  it('dimensionGroup bizName→id 映射;未选中不进;id 缺失过滤', () => {
    expect(mapDimensionIds(['dim_placeholder_a', 'dim_placeholder_c'], DIM_LIST)).toEqual([5, 7]);
    expect(mapDimensionIds([], DIM_LIST)).toEqual([]);
    expect(mapDimensionIds(['dim_placeholder_b'], [{ id: undefined, bizName: 'dim_placeholder_b' }])).toEqual([]);
  });
});

describe('buildStructQuery', () => {
  it('查询体逐键等价 legacy queryStruct(dateInfo unit:7 groupByDate text:null+orders desc+limit 2000)', () => {
    const body = buildStructQuery({
      metric: { id: 21, domainId: 1 },
      dimensionBizNames: ['dim_placeholder_a'],
      dimensionList: DIM_LIST,
      filters: [{ bizName: 'dim_placeholder_b', value: 'v1', operator: '=' }],
      dateRange: { startDate: '2026-12-21', endDate: '2026-12-27' },
      isTransform: false,
    });
    expect(body.domainId).toBe(1);
    expect(body.metricIds).toEqual([21]);
    expect(body.dimensionIds).toEqual([5]);
    expect(body.filters).toEqual([{ bizName: 'dim_placeholder_b', value: 'v1', operator: '=' }]);
    expect(body.orders).toEqual([{ column: 'sys_imp_date', direction: 'desc' }]);
    expect(body.params).toEqual([]);
    expect(body.dateInfo).toEqual({
      dateMode: 'BETWEEN',
      startDate: '2026-12-21',
      endDate: '2026-12-27',
      dateList: [],
      unit: 7,
      groupByDate: true,
      period: 'DAY',
      text: 'null',
    });
    expect(body.limit).toBe(2000);
    expect(body.nativeQuery).toBe(false);
    expect(body.isTransform).toBe(false);
  });
});

describe('buildDimValueQuery', () => {
  it('值候选体恰五键,dateInfo 随当前区间', () => {
    expect(
      buildDimValueQuery({
        dimensionBizName: 'dim_placeholder_a',
        value: 'v',
        modelId: 11,
        dateRange: { startDate: '2026-12-21', endDate: '2026-12-27' },
      }),
    ).toEqual({
      dimensionBizName: 'dim_placeholder_a',
      value: 'v',
      modelId: 11,
      limit: 50,
      dateInfo: { dateMode: 'BETWEEN', startDate: '2026-12-21', endDate: '2026-12-27' },
    });
  });
});

describe('sortRowsByDateColumn', () => {
  const columns: StructColumn[] = [
    { nameEn: 'sys_imp_date', name: '日期', type: 'DATE' },
    { nameEn: 'm_placeholder', name: '占位指标' },
  ];

  it('按 DATE 列升序;无 DATE 列原序', () => {
    const rows = [
      { sys_imp_date: '2026-12-27', m_placeholder: 3 },
      { sys_imp_date: '2026-12-25', m_placeholder: 1 },
      { sys_imp_date: '2026-12-26', m_placeholder: 2 },
    ];
    expect(sortRowsByDateColumn(rows, columns).map((row) => row.sys_imp_date)).toEqual([
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ]);
    expect(sortRowsByDateColumn(rows, [{ nameEn: 'x' }])).toBe(rows);
  });

  it('日期列解析 showType 优先(H2 勘误),type 值 DATE 兜底(legacy 等价)', () => {
    expect(
      sortRowsByDateColumn(
        [
          { imp_date: '2026-12-26', m: 1 },
          { imp_date: '2026-12-25', m: 2 },
        ],
        [
          { nameEn: 'imp_date', type: 'CHARACTER VARYING', showType: 'DATE' },
          { nameEn: 'm' },
        ],
      ).map((row) => row.imp_date),
    ).toEqual(['2026-12-25', '2026-12-26']);
  });
});

describe('resolveColumnFormats', () => {
  it('percent+needMultiply100=false→isPer;true→isPercent;decimalPlaces 兜 2', () => {
    const per = resolveColumnFormats(
      [{ nameEn: 'm_placeholder', dataFormatType: 'percent', dataFormat: { needMultiply100: false, decimalPlaces: 1 } }],
      'm_placeholder',
    );
    expect(per).toEqual({ isPer: true, isPercent: false, decimalPlaces: 1 });
    const percent = resolveColumnFormats(
      [{ nameEn: 'm_placeholder', dataFormatType: 'percent', dataFormat: { needMultiply100: true } }],
      'm_placeholder',
    );
    expect(percent).toEqual({ isPer: false, isPercent: true, decimalPlaces: 2 });
    const plain = resolveColumnFormats(
      [{ nameEn: 'm_placeholder', dataFormatType: 'decimal' }],
      'm_placeholder',
    );
    expect(plain).toEqual({ isPer: false, isPercent: false, decimalPlaces: 2 });
  });
});

describe('formatDecimal/formatTrendValue/formatAxisValue', () => {
  it('toFixed 去尾零;NaN 原样', () => {
    expect(formatDecimal(1.5, 2)).toBe('1.5');
    expect(formatDecimal(2, 2)).toBe('2');
    expect(formatDecimal(1.234, 2)).toBe('1.23');
  });

  it('isPer 加 %;isPercent ×100 加 %;null/非数渲染 -', () => {
    const per = { isPer: true, isPercent: false, decimalPlaces: 2 };
    const pc = { isPer: false, isPercent: true, decimalPlaces: 2 };
    const plain = { isPer: false, isPercent: false, decimalPlaces: 2 };
    expect(formatTrendValue(12.3, per)).toBe('12.3%');
    expect(formatTrendValue(0.1234, pc)).toBe('12.34%');
    expect(formatTrendValue(3.5, plain)).toBe('3.5');
    expect(formatTrendValue(null, plain)).toBe('-');
  });

  it('轴标签 ≥1e4 万/≥1e8 亿(legacy getFormattedValueData 单位等价)', () => {
    expect(formatAxisValue(15000)).toBe('1.5万');
    expect(formatAxisValue(250000000)).toBe('2.5亿');
    expect(formatAxisValue(123)).toBe('123');
  });
});

describe('buildTrendSeries', () => {
  const rows = [
    { sys_imp_date: '2026-12-25', dim_placeholder_a: '甲', m_placeholder: 1 },
    { sys_imp_date: '2026-12-26', dim_placeholder_a: '甲', m_placeholder: 2 },
    { sys_imp_date: '2026-12-25', dim_placeholder_a: '乙', m_placeholder: 3 },
    { sys_imp_date: '2026-12-26', dim_placeholder_a: '乙', m_placeholder: 6 },
  ];

  it('单序列:日期升序去重,按日期对齐,空缺 null', () => {
    const result = buildTrendSeries({
      rows: [
        { sys_imp_date: '2026-12-25', dim_placeholder_a: '甲', m_placeholder: 1 },
        { sys_imp_date: '2026-12-26', dim_placeholder_a: '甲', m_placeholder: 2 },
      ],
      metricColumn: 'm_placeholder',
      metricName: '占位指标甲',
    });
    expect(result.dates).toEqual(['2026-12-25', '2026-12-26']);
    expect(result.series).toEqual([
      { name: '占位指标甲', values: [1, 2] },
    ]);
  });

  it('分组序列:按维度分组,缺行补 0,合计降序,rowNumber 截断(legacy formatterSeriesData)', () => {
    const extra = { sys_imp_date: '2026-12-25', dim_placeholder_a: '丙', m_placeholder: 100 };
    const result = buildTrendSeries({
      rows: [...rows, extra],
      metricColumn: 'm_placeholder',
      metricName: '占位指标甲',
      groupField: 'dim_placeholder_a',
      rowNumber: 2,
    });
    expect(result.dates).toEqual(['2026-12-25', '2026-12-26']);
    expect(result.series.map((item) => item.name)).toEqual(['丙', '乙']);
    expect(result.series[0]?.values).toEqual([100, 0]);
    expect(result.series[1]?.values).toEqual([3, 6]);
  });

  it('空行返回空序列', () => {
    expect(buildTrendSeries({ rows: [], metricColumn: 'm', metricName: 'x' }).series).toEqual([]);
  });
});

describe('buildDetailColumns', () => {
  it('DATE 列题「日期」,指标列题=name,余按 name', () => {
    const columns: StructColumn[] = [
      { nameEn: 'sys_imp_date', name: 'sys_imp_date', type: 'DATE' },
      { nameEn: 'm_placeholder', name: '占位指标甲' },
      { nameEn: 'dim_placeholder_a', name: '占位维度甲' },
    ];
    expect(buildDetailColumns(columns, 'sys_imp_date', 'm_placeholder')).toEqual([
      { key: 'sys_imp_date', title: '日期', isDate: true },
      { key: 'm_placeholder', title: '占位指标甲', isDate: false },
      { key: 'dim_placeholder_a', title: '占位维度甲', isDate: false },
    ]);
  });
});
