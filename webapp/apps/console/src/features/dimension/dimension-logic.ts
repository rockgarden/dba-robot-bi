// 维度编辑台纯逻辑(切片 p4b-3;legacy 真源:components/DimensionInfoForm.tsx handleSubmit/
// saveDimension/setFormVal/generatorDimension{Alias,Description}+Datasource/constants.ts
// DIM_OPTIONS/normalizeDimensionType/DATE_FORMATTER/PARTITION_TIME_FORMATTER)。
// 红线:本文件零真实业务名,单测全占位串。
import type { DimensionRow } from './api';

/** 维度类型三选(legacy DIM_OPTIONS;categorical=枚举/time=普通时间/partition_time=数据时间)。 */
export const DIM_TYPE_OPTIONS = [
  { value: 'categorical', label: 'dimension.type.categorical' },
  { value: 'time', label: 'dimension.type.time' },
  { value: 'partition_time', label: 'dimension.type.partition_time' },
] as const;

export type DimensionTypeChoice = (typeof DIM_TYPE_OPTIONS)[number]['value'];

/** 时间类维度(time/partition_time)需 ext.time_format 必填(legacy 条件渲染 FormItem)。 */
export function isTimeLikeType(type: string): boolean {
  return type === 'time' || type === 'partition_time';
}

/** 历史数据 primary_key/foreign_key 等语义类型统一回退 categorical(legacy normalizeDimensionType)。 */
export function normalizeDimensionType(type?: string): DimensionTypeChoice {
  return DIM_TYPE_OPTIONS.some((item) => item.value === type)
    ? (type as DimensionTypeChoice)
    : 'categorical';
}

/** 时间格式清单(legacy DATE_FORMATTER 8 项;time=普通时间)。 */
export const DATE_FORMATTERS = [
  'yyyy-MM-dd',
  'yyyy-MM-dd HH:mm:ss',
  'yyyy-MM-dd HH:mm',
  'yyyy-MM-dd HH',
  'yyyyMMdd',
  'yyyy-MM',
  'yyyyMM',
  'yyyy',
] as const;

/** 分区时间格式清单(legacy PARTITION_TIME_FORMATTER 6 项;partition_time=数据时间)。 */
export const PARTITION_TIME_FORMATTERS = [
  'yyyy-MM-dd',
  'yyyy-MM-dd HH',
  'yyyyMMdd',
  'yyyy-MM',
  'yyyyMM',
  'yyyy',
] as const;

export const SENSITIVE_LEVELS = [0, 1, 2] as const;

/** 编辑台草稿(纯 edit 模式——创建入口=无,无 'new' 分支;bizName 编辑态禁改仅展示)。 */
export type DimensionDraft = {
  name: string;
  bizName: string;
  aliasText: string;
  sensitiveLevel: number;
  type: DimensionTypeChoice;
  timeFormat: string;
  description: string;
  expr: string;
};

export function emptyDraft(): DimensionDraft {
  return {
    name: '',
    bizName: '',
    aliasText: '',
    sensitiveLevel: 0,
    type: 'categorical',
    timeFormat: '',
    description: '',
    expr: '',
  };
}

/** 详情行 → 草稿(legacy setFormVal:type normalize+alias 逗号串;time_format 从 ext 带出)。 */
export function draftFromRow(row: DimensionRow): DimensionDraft {
  return {
    name: row.name || '',
    bizName: row.bizName || '',
    aliasText: row.alias || '',
    sensitiveLevel: row.sensitiveLevel ?? 0,
    type: normalizeDimensionType(row.type),
    timeFormat: typeof row.ext?.time_format === 'string' ? row.ext.time_format : '',
    description: row.description || '',
    expr: row.expr || '',
  };
}

/** 草稿 ext(legacy Form fieldsValue.ext preserve 语义:仅 time 系覆写 time_format,否则基线原样)。 */
export function draftExt(
  draft: DimensionDraft,
  baseRow: DimensionRow | null,
): Record<string, unknown> {
  const baseExt = (baseRow?.ext as Record<string, unknown> | undefined) || {};
  if (isTimeLikeType(draft.type) && draft.timeFormat) {
    return { ...baseExt, time_format: draft.timeFormat };
  }
  return baseExt;
}

/** 校验失败:返回定位键+文案;通过返回 null(文案=legacy rules message 原话)。 */
export function validateDimensionDraft(
  draft: DimensionDraft,
): { field: 'name' | 'type' | 'timeFormat' | 'description' | 'expr'; message: string } | null {
  if (!draft.name || !draft.name.trim()) {
    return { field: 'name', message: '请输入维度名称' };
  }
  if (!draft.type) {
    return { field: 'type', message: '请选择维度类型' };
  }
  if (isTimeLikeType(draft.type) && !draft.timeFormat) {
    return { field: 'timeFormat', message: '请选择时间格式' };
  }
  if (!draft.description || !draft.description.trim()) {
    return { field: 'description', message: '请输入维度描述' };
  }
  if (!draft.expr || !draft.expr.trim()) {
    return { field: 'expr', message: '请输入表达式' };
  }
  return null;
}

/**
 * 保存体构建(legacy saveDimension:整 form fieldsValue spread——回填即基线整行展开,
 * 故=基线 spread+草稿字段+alias 逗号串+type normalize+modelId 用基线值(isEdit 取
 * dimensionItem.modelId)+dimValueMaps 基线原值(编辑台 dimValueMaps 不在表单 UI)。
 * bizName 编辑态 disabled,基线原值透传。
 */
export function buildDimensionSaveBody(args: {
  draft: DimensionDraft;
  baseRow: DimensionRow;
}): Record<string, unknown> {
  const { draft, baseRow } = args;
  return {
    ...baseRow,
    id: baseRow.id,
    modelId: baseRow.modelId,
    name: draft.name.trim(),
    bizName: draft.bizName,
    description: draft.description,
    sensitiveLevel: draft.sensitiveLevel,
    alias: draft.aliasText.trim(),
    type: normalizeDimensionType(draft.type),
    expr: draft.expr,
    ext: draftExt(draft, baseRow),
    dimValueMaps: Array.isArray(baseRow.dimValueMaps) ? baseRow.dimValueMaps : [],
  };
}

/** AI 别名调用体(legacy generatorDimensionAlias:{...dimensionItem,...fieldsValue,alias join}——
 * 基线 spread+草稿字段,type 透传草稿值不 normalize)。 */
export function buildDimensionAliasBody(args: {
  draft: DimensionDraft;
  baseRow: DimensionRow | null;
}): Record<string, unknown> {
  const { draft, baseRow } = args;
  return {
    ...(baseRow || {}),
    name: draft.name,
    bizName: draft.bizName,
    description: draft.description,
    sensitiveLevel: draft.sensitiveLevel,
    expr: draft.expr,
    type: draft.type,
    alias: draft.aliasText.trim(),
    ext: draftExt(draft, baseRow),
  };
}

/** AI 描述调用体(legacy generatorDimensionDescription:同上+modelId 显式基线值+
 * type normalize+ext 基线/草稿合并+dimValueMaps 基线)。 */
export function buildDimensionDescBody(args: {
  draft: DimensionDraft;
  baseRow: DimensionRow | null;
}): Record<string, unknown> {
  const { draft, baseRow } = args;
  return {
    ...(baseRow || {}),
    name: draft.name,
    bizName: draft.bizName,
    description: draft.description,
    sensitiveLevel: draft.sensitiveLevel,
    expr: draft.expr,
    modelId: baseRow?.modelId,
    ext: draftExt(draft, baseRow),
    type: normalizeDimensionType(draft.type),
    dimValueMaps: Array.isArray(baseRow?.dimValueMaps) ? baseRow.dimValueMaps : [],
    alias: draft.aliasText.trim(),
  };
}

/** dirty 快照(dataset-editor/metric-editor 先例:整草稿 JSON 串对比)。 */
export function dirtySnapshot(draft: DimensionDraft): string {
  return JSON.stringify(draft);
}

/** 行更新时间展示(纯展示,无 dayjs 依赖)。 */
export function formatUpdatedAt(row: DimensionRow): string {
  const raw = row.updatedAt || row.createdAt || '';
  return typeof raw === 'string' ? raw.replace('T', ' ').slice(0, 19) : '';
}
