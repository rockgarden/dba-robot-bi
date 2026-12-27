// 数据集编辑台·关联模型描述快照(切片 p4b-3 回填 P4a-2 顺延项;legacy 真源:
// View/components/datasetDescriptionSync.ts 199 行四函数等价移植——快照存
// dataSetDetail.ext.descModelSnapshots,stale 两级检测(快照 diff→时间戳兜底)+
// 保存时保留未确认差异。签字点 6:逐条等价,不改语义不做增强)。
// 红线:本文件零真实业务名,单测全占位串。
import type { ModelLite } from './api';

export const DATASET_DESC_MODEL_SNAPSHOTS_KEY = 'descModelSnapshots';

/** 快照 map(modelId 字符串化 → 描述)。 */
export type ModelDescriptionSnapshotMap = Record<string, string>;

export type StaleModelItem = {
  id: number;
  name: string;
  description: string;
};

export type StaleModelDescriptionResult = {
  isStale: boolean;
  changedModels: StaleModelItem[];
  reason: 'snapshot_diff' | 'timestamp_fallback' | 'none';
};

/** 关联模型配置行(console 侧只需 id/includesAll/dimensions/metrics 四键)。 */
export type DatasetModelConfigLite = {
  id?: number;
  includesAll?: boolean;
  dimensions?: unknown[];
  metrics?: unknown[];
} & Record<string, unknown>;

/** 活动关联模型 ids(includesAll 或 dims/metrics 非空,去重保序)。 */
export const getActiveAssociatedModelIds = (
  configs?: DatasetModelConfigLite[],
): number[] => {
  if (!Array.isArray(configs) || configs.length === 0) {
    return [];
  }
  const seen = new Set<number>();
  const result: number[] = [];
  configs.forEach((cfg) => {
    if (!cfg || cfg.id === undefined || cfg.id === null) {
      return;
    }
    const includesAll = cfg.includesAll === true;
    const hasDims = Array.isArray(cfg.dimensions) && cfg.dimensions.length > 0;
    const hasMetrics = Array.isArray(cfg.metrics) && cfg.metrics.length > 0;
    if ((includesAll || hasDims || hasMetrics) && !seen.has(cfg.id)) {
      seen.add(cfg.id);
      result.push(cfg.id);
    }
  });
  return result;
};

/** 模型描述快照构建(仅活动 ids;description trim)。 */
export const buildModelDescriptionSnapshots = (
  modelIds: number[],
  modelList?: ModelLite[],
): ModelDescriptionSnapshotMap => {
  const snapshots: ModelDescriptionSnapshotMap = {};
  if (!Array.isArray(modelIds) || modelIds.length === 0 || !Array.isArray(modelList)) {
    return snapshots;
  }
  const modelMap = new Map<number, ModelLite>();
  modelList.forEach((m) => {
    if (m && m.id !== undefined && m.id !== null) {
      modelMap.set(m.id, m);
    }
  });
  modelIds.forEach((id) => {
    const model = modelMap.get(id);
    if (model) {
      snapshots[String(id)] = (model.description || '').trim();
    }
  });
  return snapshots;
};

const isPlainSnapshotMap = (val: unknown): val is ModelDescriptionSnapshotMap => {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
};

const parseTimestamp = (value?: string | number): number | null => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (!value || typeof value !== 'string') {
    return null;
  }
  const parsed = Date.parse(value.replace(' ', 'T'));
  return Number.isNaN(parsed) ? null : parsed;
};

/** stale 检测(两级:有快照走 diff;历史数据集无快照→模型 updatedAt>数据集 updatedAt 且描述非空)。 */
export const detectStaleModelDescriptions = ({
  datasetUpdatedAt,
  activeModelConfigs,
  modelList,
  currentSnapshots,
}: {
  datasetUpdatedAt?: string | number;
  activeModelConfigs?: DatasetModelConfigLite[];
  modelList?: ModelLite[];
  currentSnapshots?: unknown;
}): StaleModelDescriptionResult => {
  if (!Array.isArray(modelList) || modelList.length === 0) {
    return { isStale: false, changedModels: [], reason: 'none' };
  }

  const activeModelIds = getActiveAssociatedModelIds(activeModelConfigs);
  if (activeModelIds.length === 0) {
    return { isStale: false, changedModels: [], reason: 'none' };
  }

  const modelMap = new Map<number, ModelLite>();
  modelList.forEach((m) => {
    if (m && m.id !== undefined && m.id !== null) {
      modelMap.set(m.id, m);
    }
  });

  if (isPlainSnapshotMap(currentSnapshots)) {
    const changedModels: StaleModelItem[] = [];
    activeModelIds.forEach((id) => {
      const model = modelMap.get(id);
      if (!model) {
        return;
      }
      const latestDesc = (model.description || '').trim();
      const hasSaved = Object.prototype.hasOwnProperty.call(currentSnapshots, String(id));
      const savedDesc = hasSaved ? (currentSnapshots[String(id)] || '').trim() : undefined;
      if ((hasSaved && savedDesc !== latestDesc) || (!hasSaved && latestDesc !== '')) {
        changedModels.push({
          id: model.id as number,
          name: model.name || String(model.id),
          description: latestDesc,
        });
      }
    });
    return {
      isStale: changedModels.length > 0,
      changedModels,
      reason: changedModels.length > 0 ? 'snapshot_diff' : 'none',
    };
  }

  // 历史数据集尚无 descModelSnapshots 基线:回退比较模型更新时间是否晚于数据集更新时间且模型有非空描述
  const datasetTs = parseTimestamp(datasetUpdatedAt);
  if (datasetTs === null) {
    return { isStale: false, changedModels: [], reason: 'none' };
  }
  const changedModels: StaleModelItem[] = [];
  activeModelIds.forEach((id) => {
    const model = modelMap.get(id);
    if (!model) {
      return;
    }
    const latestDesc = (model.description || '').trim();
    const modelUpdatedAt = parseTimestamp(model.updatedAt as string | number | undefined);
    if (latestDesc && modelUpdatedAt !== null && modelUpdatedAt > datasetTs) {
      changedModels.push({
        id: model.id as number,
        name: model.name || String(model.id),
        description: latestDesc,
      });
    }
  });
  return {
    isStale: changedModels.length > 0,
    changedModels,
    reason: changedModels.length > 0 ? 'timestamp_fallback' : 'none',
  };
};

/**
 * 保存时应持久化的快照(legacy resolveSnapshotsForSave 等价):
 * - 新建、修改了描述、或当前本就未过期:写入最新快照;
 * - 已过期且用户仅保存其他字段(未触碰描述也未忽略提醒):保留未确认差异,避免静默吞掉提醒。
 */
export const resolveSnapshotsForSave = ({
  isCreate,
  descriptionChanged,
  staleResult,
  existingSnapshots,
  activeModelIds,
  modelList,
}: {
  isCreate: boolean;
  descriptionChanged: boolean;
  staleResult: StaleModelDescriptionResult;
  existingSnapshots?: unknown;
  activeModelIds: number[];
  modelList?: ModelLite[];
}): ModelDescriptionSnapshotMap => {
  if (isCreate || descriptionChanged || !staleResult.isStale) {
    return buildModelDescriptionSnapshots(activeModelIds, modelList);
  }
  if (isPlainSnapshotMap(existingSnapshots)) {
    const preserved: ModelDescriptionSnapshotMap = {};
    activeModelIds.forEach((id) => {
      const key = String(id);
      if (Object.prototype.hasOwnProperty.call(existingSnapshots, key)) {
        preserved[key] = existingSnapshots[key] ?? '';
      }
    });
    return preserved;
  }
  const changedIds = new Set(staleResult.changedModels.map((m) => m.id));
  const unchangedIds = activeModelIds.filter((id) => !changedIds.has(id));
  return buildModelDescriptionSnapshots(unchangedIds, modelList);
};
