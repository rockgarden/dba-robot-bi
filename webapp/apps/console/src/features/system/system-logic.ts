// 系统设置纯逻辑(切片 p5-3;legacy 真源 System/index.tsx 依赖引擎 + SemanticModel/utils.tsx
// genneratorFormItemList 字段语义)。所有 wire 值保持字符串(含 bool 'true'/'false')。
import type { ConfigParameter, SystemConfig } from './api';

/** 参数按 module 分组,保持首现顺序(legacy lodash groupBy 插入序)。 */
export function groupByModule(
  parameters: ConfigParameter[],
): Array<{ module: string; items: ConfigParameter[] }> {
  const groups: Array<{ module: string; items: ConfigParameter[] }> = [];
  const index = new Map<string, { module: string; items: ConfigParameter[] }>();
  for (const item of parameters) {
    const key = item.module ?? '';
    let group = index.get(key);
    if (!group) {
      group = { module: key, items: [] };
      index.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

/** 表单初值(legacy setInitData):全部参数 name→value + admins。 */
export function initFormState(config: SystemConfig): {
  values: Record<string, string>;
  admins: string[];
} {
  const values: Record<string, string> = {};
  for (const item of config.parameters ?? []) {
    values[item.name] = item.value ?? '';
  }
  return { values, admins: config.admins ?? [] };
}

/**
 * 依赖显隐(legacy excuteDepConfig show 段):visible!==false 基础上,
 * 每条带 show.includesValue 的依赖其当前值须在集合内(全过才显示);
 * 无 show 声明的依赖不影响显隐。
 */
export function isVisible(item: ConfigParameter, values: Record<string, string>): boolean {
  if (item.visible === false) {
    return false;
  }
  const deps = Array.isArray(item.dependencies) ? item.dependencies : [];
  for (const dep of deps) {
    const includes = dep.show?.includesValue;
    if (Array.isArray(includes) && !includes.includes(values[dep.name] ?? '')) {
      return false;
    }
  }
  return true;
}

/**
 * 级联默认值(legacy excuteDepConfig setDefaultValue 段):仅评估依赖了变更字段的参数
 * (configIocDepMap 桶语义);取最后一个「setDefaultValue 且依赖字段当前值非空」的依赖,
 * 映射值真值才写入。仅用户变更时调用(legacy isInit 不写)。
 */
export function cascadedDefaults(
  changedName: string,
  parameters: ConfigParameter[],
  values: Record<string, string>,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const item of parameters) {
    const deps = Array.isArray(item.dependencies) ? item.dependencies : [];
    if (!deps.some((dep) => dep.name === changedName)) {
      continue;
    }
    let picked: { depName: string; map: Record<string, string> } | null = null;
    for (const dep of deps) {
      if (dep.setDefaultValue && (values[dep.name] ?? '') !== '') {
        picked = { depName: dep.name, map: dep.setDefaultValue };
      }
    }
    if (picked) {
      const target = picked.map[values[picked.depName] ?? ''];
      if (target !== undefined && target !== '') {
        next[item.name] = target;
      }
    }
  }
  return next;
}

/**
 * 保存体(legacy querySaveSystemConfig):整包 spread 防覆盖 + admins 替换 +
 * parameters 逐项覆盖 value(表单值表含该 name 即覆盖——legacy setFieldsValue 全量注册,
 * 未动项写回原值等价原样)。
 */
export function buildSaveBody(
  config: SystemConfig,
  values: Record<string, string>,
  admins: string[],
): SystemConfig {
  return {
    ...config,
    admins,
    parameters: (config.parameters ?? []).map((item) => {
      if (!Object.prototype.hasOwnProperty.call(values, item.name)) {
        return item;
      }
      return { ...item, value: values[item.name] ?? '' };
    }),
  };
}

/** 保存前校验(legacy Form rules required 红字拦截):可见且 require 的参数须非空。 */
export function validateRequired(
  parameters: ConfigParameter[],
  values: Record<string, string>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const item of parameters) {
    if (item.require && isVisible(item, values) && !(values[item.name] ?? '').trim()) {
      errors[item.name] = item.comment;
    }
  }
  return errors;
}

/** self-consistency 提示条开关(legacy number 特例:该 name 且数值>1)。 */
export function showSelfConsistencyTip(item: ConfigParameter, value: string): boolean {
  if (item.dataType !== 'number' || item.name !== 's2.parser.self-consistency.number') {
    return false;
  }
  const count = Number(value);
  return Number.isFinite(count) && count > 1;
}

const LEGACY_NOT_RECOMMENDED = [
  's2.mapper.agent.top1-fallback.enable',
  's2.parser.rule.corrector.enable',
];

/** 历史兼容不推荐参数(legacy bool label 特例两个名字)。 */
export function isLegacyNotRecommended(name: string): boolean {
  return LEGACY_NOT_RECOMMENDED.includes(name);
}

/** slider 边界(legacy genneratorFormItemList slider 段:缺省 0..1 step 0.1)。 */
export function sliderBounds(item: ConfigParameter): { min: number; max: number; step: number } {
  const sc = item.sliderConfig;
  return {
    min: sc?.start?.value != null && sc.start.value !== '' ? Number(sc.start.value) : 0,
    max: sc?.end?.value != null && sc.end.value !== '' ? Number(sc.end.value) : 1,
    step: sc?.unit ? Number(sc.unit) : 0.1,
  };
}

/** list 选项(legacy candidateValues:字符串或 {label,value} 对象)。 */
export function listOptions(item: ConfigParameter): Array<{ label: string; value: string }> {
  const candidates = Array.isArray(item.candidateValues) ? item.candidateValues : [];
  return candidates.map((candidate) => {
    if (typeof candidate === 'string') {
      return { label: candidate, value: candidate };
    }
    const value = candidate?.value != null ? String(candidate.value) : '';
    const label = candidate?.label != null ? String(candidate.label) : value;
    return { label, value };
  });
}

/** 参数列表筛选（仅作用于 UI 渲染层；依赖显隐与保存体仍基于全量参数与全量 values）。 */
export function matchesParameterFilter(
  param: ConfigParameter,
  opts: {
    keyword: string;
    onlyDirty: boolean;
    currentValue: string | undefined;
    baselineValue: string | undefined;
  },
): boolean {
  if (opts.onlyDirty && String(opts.currentValue ?? '') === String(opts.baselineValue ?? '')) {
    return false;
  }
  const kw = opts.keyword.trim().toLowerCase();
  if (!kw) {
    return true;
  }
  return (
    (param.comment ?? '').toLowerCase().includes(kw) ||
    (param.name ?? '').toLowerCase().includes(kw) ||
    (param.description ?? '').toLowerCase().includes(kw)
  );
}

/** 统计每个模块下可见且值相对基线发生变更的参数个数。 */
export function countDirtyByModule(
  groups: Array<{ module: string; items: ConfigParameter[] }>,
  values: Record<string, string>,
  baselineValues: Record<string, string>,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const group of groups) {
    let dirtyCount = 0;
    for (const item of group.items) {
      if (!isVisible(item, values)) {
        continue;
      }
      if (String(values[item.name] ?? '') !== String(baselineValues[item.name] ?? '')) {
        dirtyCount += 1;
      }
    }
    counts.set(group.module, dirtyCount);
  }
  return counts;
}
