// 指标探索纯函数(切片 p5-1;legacy 真源 MetricTrendSection.tsx 347 行+MetricTrend.tsx 264 行
// +Table.tsx 72 行+TrendFilter.tsx)。查询体逐键等价 legacy service.ts queryStruct;
// 图表序列转换等价 ECharts formatterSeriesData(分组补 0/单序列空缺 null/合计降序截断 rowNumber)。
import type { MetricRow, MetricStructQuery, StructColumn, StructFilter } from './api';

/** 日期字段(period 恒 DAY——签字点 2 裁 WEEK/MONTH,DateFieldMap[DAY])。 */
export const METRIC_DATE_FIELD = 'sys_imp_date';

/** 服务端截断上限(legacy queryStruct limit 2000;§4.1 服务端承载合规)。 */
export const STRUCT_ROW_LIMIT = 2000;

/** 近 N 天日期区间(legacy 初始 periodDate:subtract(N-1)——近 7 天=今天-6 起)。 */
export function buildRecentDateRange(
  days: 7 | 30 | 90,
  now: Date = new Date(),
): { startDate: string; endDate: string } {
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  return {
    startDate: iso(new Date(now.getTime() - (days - 1) * 24 * 3600 * 1000)),
    endDate: iso(now),
  };
}

/** 维度下钻 bizName→id 映射(legacy dimensionList.reduce:dimensionGroup 含 bizName 才取 id)。 */
export function mapDimensionIds(
  dimensionBizNames: string[],
  dimensionList: { id?: number; bizName?: string }[],
): number[] {
  return dimensionList
    .filter((item) => item.bizName != null && dimensionBizNames.includes(item.bizName))
    .map((item) => item.id)
    .filter((id): id is number => typeof id === 'number');
}

/** 探索查询体(legacy queryStruct 全键:dateInfo unit:7 groupByDate text:'null'+orders desc+limit 2000)。 */
export function buildStructQuery(args: {
  metric: Pick<MetricRow, 'id' | 'domainId'>;
  dimensionBizNames: string[];
  dimensionList: { id?: number; bizName?: string }[];
  filters: StructFilter[];
  dateRange: { startDate: string; endDate: string };
  isTransform: boolean;
}): MetricStructQuery {
  const { metric, dimensionBizNames, dimensionList, filters, dateRange, isTransform } = args;
  return {
    domainId: metric.domainId as number,
    metricIds: [metric.id as number],
    dimensionIds: mapDimensionIds(dimensionBizNames, dimensionList),
    filters,
    orders: [{ column: METRIC_DATE_FIELD, direction: 'desc' }],
    params: [],
    dateInfo: {
      dateMode: 'BETWEEN',
      startDate: dateRange.startDate,
      endDate: dateRange.endDate,
      dateList: [],
      unit: 7,
      groupByDate: true,
      period: 'DAY',
      text: 'null',
    },
    limit: STRUCT_ROW_LIMIT,
    nativeQuery: false,
    isTransform,
  };
}

/** 维度筛选值搜索体(legacy TrendFilter loadSiteName:dateInfo 随当前区间,limit 50)。 */
export function buildDimValueQuery(args: {
  dimensionBizName: string;
  value: string;
  modelId: number;
  dateRange: { startDate: string; endDate: string };
}): {
  dimensionBizName: string;
  value: string;
  modelId: number;
  limit: number;
  dateInfo: { dateMode: 'BETWEEN'; startDate: string; endDate: string };
} {
  return {
    dimensionBizName: args.dimensionBizName,
    value: args.value,
    modelId: args.modelId,
    limit: 50,
    dateInfo: {
      dateMode: 'BETWEEN',
      startDate: args.dateRange.startDate,
      endDate: args.dateRange.endDate,
    },
  };
}

/**
 * 日期列解析:showType==='DATE' 优先,退 type==='DATE'(legacy 判定)。
 * 勘误(§10 真机核验):H2 环境列 type='CHARACTER VARYING'、showType='DATE',
 * legacy 只判 type 在真机不命中→图表空;orders 仍发 sys_imp_date(legacy 等价,后端接受)。
 */
export function resolveDateColumn(columns: StructColumn[]): StructColumn | undefined {
  return columns.find((item) => item.showType === 'DATE') ?? columns.find((item) => item.type === 'DATE');
}

/** 结果行按 DATE 列升序(legacy [...resultList].sort localeCompare;无 DATE 列原序)。 */
export function sortRowsByDateColumn(
  rows: Record<string, unknown>[],
  columns: StructColumn[],
): Record<string, unknown>[] {
  const dateField = resolveDateColumn(columns)?.nameEn;
  if (!dateField) {
    return rows;
  }
  return [...rows].sort((a, b) =>
    String(a[dateField] ?? '').localeCompare(String(b[dateField] ?? '')),
  );
}

export type TrendFormat = { isPer: boolean; isPercent: boolean; decimalPlaces: number };

/**
 * 列格式判定(legacy MetricTrendSection:targetConfig=columns.find(nameEn===metricBizName);
 * percent+needMultiply100=false→isPer,=true→isPercent;decimalPlaces 兜 2)。
 */
export function resolveColumnFormats(
  columns: StructColumn[],
  metricBizName: string,
): TrendFormat {
  const target = columns.find((item) => item.nameEn === metricBizName);
  const percent = target?.dataFormatType === 'percent';
  return {
    isPer: percent && target?.dataFormat?.needMultiply100 === false,
    isPercent: percent && target?.dataFormat?.needMultiply100 === true,
    decimalPlaces: target?.dataFormat?.decimalPlaces || 2,
  };
}

/** toFixed+去尾零(isNaN 原样返回;legacy formatByDecimalPlaces 等价)。 */
export function formatDecimal(value: number, decimalPlaces: number): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  let str = value.toFixed(decimalPlaces);
  if (!/^-?[0-9.]+$/g.test(str)) {
    return '0';
  }
  while (str.includes('.') && (str.endsWith('.') || str.endsWith('0'))) {
    str = str.slice(0, -1);
  }
  return str;
}

/** 值渲染(isPer→x.xx%;isPercent→×100 加 %;else 原值——tooltip/明细共用)。 */
export function formatTrendValue(
  value: number | null,
  format: TrendFormat,
): string {
  if (value == null || !Number.isFinite(value)) {
    return '-';
  }
  if (format.isPer) {
    return `${formatDecimal(value, format.decimalPlaces)}%`;
  }
  if (format.isPercent) {
    return `${formatDecimal(value * 100, format.decimalPlaces)}%`;
  }
  return formatDecimal(value, format.decimalPlaces);
}

/** 轴标签紧凑值(legacy getFormattedValueData 万/亿单位等价:≥1e8 亿/≥1e4 万,余原值)。 */
export function formatAxisValue(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 100000000) {
    return `${formatDecimal(value / 100000000, 2)}亿`;
  }
  if (abs >= 10000) {
    return `${formatDecimal(value / 10000, 2)}万`;
  }
  return formatDecimal(value, 2);
}

export type TrendSeries = { name: string; values: (number | null)[] };

/**
 * 图表序列(legacy MetricTrend formatterSeriesData):
 * 分组模式——按 groupField 分组,每序列按日期对齐,缺行补 0,合计降序取前 rowNumber;
 * 单序列模式——指标列值,空缺 null(legacy 跳 falsy 会错位,此处按日期对齐,勘误 §10)。
 */
export function buildTrendSeries(args: {
  rows: Record<string, unknown>[];
  metricColumn: string;
  metricName: string;
  dateField?: string;
  groupField?: string;
  rowNumber?: number;
}): { dates: string[]; series: TrendSeries[] } {
  const { rows, metricColumn, metricName, dateField = METRIC_DATE_FIELD, groupField, rowNumber } = args;
  const dates = [...new Set(rows.map((row) => String(row[dateField] ?? '')))].sort((a, b) =>
    a.localeCompare(b),
  );
  if (dates.length === 0) {
    return { dates: [], series: [] };
  }
  const toNumber = (raw: unknown): number | null => {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  };
  if (groupField) {
    const groups = new Map<string, Map<string, number | null>>();
    for (const row of rows) {
      const key = String(row[groupField] ?? '-');
      if (!groups.has(key)) {
        groups.set(key, new Map());
      }
      groups.get(key)?.set(String(row[dateField] ?? ''), toNumber(row[metricColumn]));
    }
    const series = [...groups.entries()].map(([name, byDate]) => ({
      name,
      values: dates.map((date) => byDate.get(date) ?? 0),
    }));
    const ranked = series
      .map((item) => ({
        ...item,
        sum: item.values.reduce((acc, val) => acc + (val ?? 0), 0),
      }))
      .sort((a, b) => b.sum - a.sum)
      .map(({ name, values }) => ({ name, values }));
    return { dates, series: rowNumber ? ranked.slice(0, rowNumber) : ranked };
  }
  const byDate = new Map(rows.map((row) => [String(row[dateField] ?? ''), toNumber(row[metricColumn])]));
  return { dates, series: [{ name: metricName, values: dates.map((date) => byDate.get(date) ?? null) }] };
}

/** 明细列视图模型(legacy Table.tsx:DATE 列题「日期」固定首列;指标列题=name;余按 name)。 */
export function buildDetailColumns(
  columns: StructColumn[],
  dateField: string,
  metricColumn: string,
): { key: string; title: string; isDate: boolean }[] {
  return columns.map((item) => {
    const nameEn = item.nameEn ?? '';
    if (nameEn === dateField) {
      return { key: nameEn, title: '日期', isDate: true };
    }
    if (nameEn === metricColumn) {
      return { key: nameEn, title: item.name ?? nameEn, isDate: false };
    }
    return { key: nameEn, title: item.name ?? nameEn, isDate: false };
  });
}

/** 单元格文本渲染(数值列走 formatTrendValue 由页面判格式;通用列 String 化)。 */
export function renderCellText(raw: unknown): string {
  if (raw == null) {
    return '-';
  }
  return String(raw);
}
