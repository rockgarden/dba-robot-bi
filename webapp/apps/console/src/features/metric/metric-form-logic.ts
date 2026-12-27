// 指标编辑台纯逻辑(切片 p4b-2;legacy 真源:Metric/components/MetricInfoCreateForm.tsx
// handleSave/saveMetric/initData/generatorMetricDescription + components/Metric{Measures,Metric,Field}FormTable)。
// 红线:本文件零真实业务名,单测全占位串。
import type {
  DrillDownDimensionItem,
  FieldDefineParams,
  FieldDefineParamsItem,
  MeasureDefineParams,
  MeasureItem,
  MetricDefineParams,
  MetricDefineParamsItem,
  MetricDefineType,
  MetricRow,
} from './api';

/** 三种定义类型 → 保存体参数组键(legacy queryParamsTypeParamsKey)。 */
export const DEFINE_PARAMS_KEY: Record<MetricDefineType, string> = {
  MEASURE: 'metricDefineByMeasureParams',
  METRIC: 'metricDefineByMetricParams',
  FIELD: 'metricDefineByFieldParams',
};

export const DEFINE_TYPES: MetricDefineType[] = ['MEASURE', 'METRIC', 'FIELD'];

/** 敏感度枚举值(legacy constant.ts SENSITIVE_LEVEL;label 走 i18n metric.sensitive.*)。 */
export const SENSITIVE_LEVELS = [0, 1, 2] as const;

/** dataFormatType 三选(legacy ''/decimal/percent;'' 表示不设格式,保存时删 dataFormat 键)。 */
export type DataFormatTypeChoice = '' | 'decimal' | 'percent';

/** 三类型表达式草稿各持一份(legacy exprTypeParamsState 切页签不丢)。 */
export type MetricExprState = {
  MEASURE: { expr: string; measures: MeasureItem[] };
  METRIC: { expr: string; metrics: MetricDefineParamsItem[] };
  FIELD: { expr: string; fields: FieldDefineParamsItem[] };
};

/** 编辑台草稿(平面对象;dirtySnapshot 直接 JSON.stringify)。
 * isPublish 不进草稿:legacy 创建表单无此控件,编辑态由保存体基线 spread 带出。 */
export type MetricDraft = {
  name: string;
  bizName: string;
  description: string;
  sensitiveLevel: number;
  aliasText: string;
  classificationsText: string;
  metricDefineType: MetricDefineType;
  exprState: MetricExprState;
  dataFormatType: DataFormatTypeChoice;
  decimalPlaces: number;
  needMultiply100: boolean;
  drillDownDimensions: DrillDownDimensionItem[];
};

/** dataFormat 默认值(legacy initData:decimalPlaces 2 / needMultiply100 false)。 */
export function defaultDataFormat(): { decimalPlaces: number; needMultiply100: boolean } {
  return { decimalPlaces: 2, needMultiply100: false };
}

/** 空草稿(新建态)。 */
export function emptyDraft(): MetricDraft {
  return {
    name: '',
    bizName: '',
    description: '',
    sensitiveLevel: 0,
    aliasText: '',
    classificationsText: '',
    metricDefineType: 'MEASURE',
    exprState: {
      MEASURE: { expr: '', measures: [] },
      METRIC: { expr: '', metrics: [] },
      FIELD: { expr: '', fields: [] },
    },
    dataFormatType: '',
    decimalPlaces: 2,
    needMultiply100: false,
    drillDownDimensions: [],
  };
}

/** 逗号分隔串 → 字符串数组(去空白、去空段;alias/classifications 手输共用)。 */
export function splitCsv(text: string): string[] {
  if (!text || !text.trim()) {
    return [];
  }
  return text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** 详情行 + 下钻清单 → 草稿(legacy initData;alias 逗号串拆手输框)。 */
export function draftFromRow(
  row: MetricRow,
  drillDownDimensions: DrillDownDimensionItem[] = [],
): MetricDraft {
  const measureParams = (row.metricDefineByMeasureParams as MeasureDefineParams | undefined) || {};
  const metricParams = (row.metricDefineByMetricParams as MetricDefineParams | undefined) || {};
  const fieldParams = (row.metricDefineByFieldParams as FieldDefineParams | undefined) || {};
  const dataFormat = row.dataFormat || defaultDataFormat();
  const type = (row.metricDefineType as MetricDefineType | undefined) || 'MEASURE';
  return {
    name: row.name || '',
    bizName: row.bizName || '',
    description: row.description || '',
    sensitiveLevel: row.sensitiveLevel ?? 0,
    aliasText: row.alias || '',
    classificationsText: Array.isArray(row.classifications)
      ? row.classifications.join(',')
      : '',
    metricDefineType: type,
    exprState: {
      MEASURE: {
        expr: measureParams.expr || '',
        measures: Array.isArray(measureParams.measures) ? measureParams.measures : [],
      },
      METRIC: {
        expr: metricParams.expr || '',
        metrics: Array.isArray(metricParams.metrics) ? metricParams.metrics : [],
      },
      FIELD: {
        expr: fieldParams.expr || '',
        fields: Array.isArray(fieldParams.fields) ? fieldParams.fields : [],
      },
    },
    dataFormatType: (row.dataFormatType as DataFormatTypeChoice | undefined) || '',
    decimalPlaces: dataFormat.decimalPlaces ?? 2,
    needMultiply100: dataFormat.needMultiply100 ?? false,
    drillDownDimensions,
  };
}

/** 校验失败:返回定位键+文案;通过返回 null(文案=legacy message.error 原话)。 */
export function validateMetricDraft(
  draft: MetricDraft,
): { field: 'name' | 'bizName' | 'expr' | 'items'; message: string } | null {
  if (!draft.name || !draft.name.trim()) {
    return { field: 'name', message: '请输入指标名称' };
  }
  if (!draft.bizName || !draft.bizName.trim()) {
    return { field: 'bizName', message: '请输入英文名称' };
  }
  const group = draft.exprState[draft.metricDefineType];
  if (!group.expr || !group.expr.trim()) {
    return { field: 'expr', message: '请输入度量表达式' };
  }
  const count =
    draft.metricDefineType === 'MEASURE'
      ? draft.exprState.MEASURE.measures.length
      : draft.metricDefineType === 'METRIC'
        ? draft.exprState.METRIC.metrics.length
        : draft.exprState.FIELD.fields.length;
  if (count === 0) {
    return {
      field: 'items',
      message:
        draft.metricDefineType === 'MEASURE'
          ? '请添加一个度量'
          : draft.metricDefineType === 'METRIC'
            ? '请添加一个指标'
            : '请添加一个字段',
    };
  }
  return null;
}

/** 保存体构建(legacy saveMetric 恰键:{modelId, relateDimension spread, 基线 spread,
 * 草稿字段, metricDefineType, 仅当前类型参数组, alias 逗号串, dataFormatType 空→删 dataFormat})。 */
export function buildMetricSaveBody(args: {
  draft: MetricDraft;
  baseRow?: MetricRow | null;
  modelId: number;
  metricId?: number;
}): Record<string, unknown> {
  const { draft, baseRow, modelId, metricId } = args;
  const group = draft.exprState[draft.metricDefineType];
  const body: Record<string, unknown> = {
    ...(baseRow || {}),
    id: metricId ?? baseRow?.id,
    modelId,
    name: draft.name.trim(),
    bizName: draft.bizName.trim(),
    description: draft.description,
    sensitiveLevel: draft.sensitiveLevel,
    alias: draft.aliasText.trim(),
    classifications: splitCsv(draft.classificationsText),
    metricDefineType: draft.metricDefineType,
    [DEFINE_PARAMS_KEY[draft.metricDefineType]]: { ...group },
    relateDimension: {
      ...(baseRow?.relateDimension || {}),
      drillDownDimensions: draft.drillDownDimensions,
    },
    dataFormatType: draft.dataFormatType,
    dataFormat: {
      decimalPlaces: draft.decimalPlaces,
      needMultiply100: draft.needMultiply100,
    },
  };
  if (!draft.dataFormatType) {
    delete body.dataFormat;
  }
  return body;
}

/** AI 别名生成调用体(legacy generatorMetricAlias:mockMetricAlias({...metricItem}) 纯基线整行)。 */
export function buildMetricAliasBody(baseRow: MetricRow): Record<string, unknown> {
  return { ...baseRow };
}

/** AI 业务口径调用体(legacy generatorMetricDescription:基线+表单+ext 合并+alias join+
 * dataFormat 裁剪+当前类型参数组叠加基线组)。 */
export function buildMetricDescBody(args: {
  draft: MetricDraft;
  baseRow: MetricRow;
  modelId: number;
}): Record<string, unknown> {
  const { draft, baseRow, modelId } = args;
  const paramsKey = DEFINE_PARAMS_KEY[draft.metricDefineType];
  const group = draft.exprState[draft.metricDefineType];
  return {
    ...baseRow,
    name: draft.name,
    bizName: draft.bizName,
    description: draft.description,
    sensitiveLevel: draft.sensitiveLevel,
    modelId,
    ext: {
      ...((baseRow.ext as Record<string, unknown> | undefined) || {}),
    },
    alias: draft.aliasText.trim(),
    dataFormat: draft.dataFormatType
      ? { decimalPlaces: draft.decimalPlaces, needMultiply100: draft.needMultiply100 }
      : undefined,
    metricDefineType: draft.metricDefineType,
    [paramsKey]: {
      ...((baseRow[paramsKey] as Record<string, unknown> | undefined) || {}),
      ...group,
    },
  };
}

/** 清单展示排序:已选置顶、组内 orderNumber 升序(9999 兜底,legacy getModelDetail 惯例)、
 * 同序按 bizName/fieldName/name 稳定。 */
export function topdownSort<T extends Record<string, unknown>>(
  list: T[],
  selectedKeys: string[],
  keyOf: (item: T) => string,
): T[] {
  const selectedSet = new Set(selectedKeys);
  const orderOf = (item: T): number => {
    const order = item.orderNumber;
    return typeof order === 'number' ? order : 9999;
  };
  return [...list].sort((a, b) => {
    const aSel = selectedSet.has(keyOf(a)) ? 0 : 1;
    const bSel = selectedSet.has(keyOf(b)) ? 0 : 1;
    if (aSel !== bSel) {
      return aSel - bSel;
    }
    if (orderOf(a) !== orderOf(b)) {
      return orderOf(a) - orderOf(b);
    }
    return keyOf(a).localeCompare(keyOf(b));
  });
}

/** dirty 快照(dataset-editor 先例:整草稿 JSON 串对比)。 */
export function dirtySnapshot(draft: MetricDraft): string {
  return JSON.stringify(draft);
}

/** 行更新时间展示(纯展示,无 dayjs 依赖)。 */
export function formatUpdatedAt(row: MetricRow): string {
  const raw = row.updatedAt || row.createdAt || '';
  return typeof raw === 'string' ? raw.replace('T', ' ').slice(0, 19) : '';
}
