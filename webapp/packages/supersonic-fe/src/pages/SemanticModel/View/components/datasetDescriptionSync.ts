import { ISemantic } from '../../data';

export const DATASET_DESC_MODEL_SNAPSHOTS_KEY = 'descModelSnapshots';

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

export const getActiveAssociatedModelIds = (
  configs?: ISemantic.IDatasetModelConfigItem[],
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

export const buildModelDescriptionSnapshots = (
  modelIds: number[],
  modelList?: ISemantic.IModelItem[],
): ModelDescriptionSnapshotMap => {
  const snapshots: ModelDescriptionSnapshotMap = {};
  if (!Array.isArray(modelIds) || modelIds.length === 0 || !Array.isArray(modelList)) {
    return snapshots;
  }
  const modelMap = new Map<number, ISemantic.IModelItem>();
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

export const detectStaleModelDescriptions = ({
  datasetItem,
  activeModelConfigs,
  modelList,
  currentSnapshots,
}: {
  datasetItem?: any;
  activeModelConfigs?: ISemantic.IDatasetModelConfigItem[];
  modelList?: ISemantic.IModelItem[];
  currentSnapshots?: unknown;
}): StaleModelDescriptionResult => {
  if (!datasetItem?.id || !Array.isArray(modelList) || modelList.length === 0) {
    return { isStale: false, changedModels: [], reason: 'none' };
  }

  const effectiveConfigs = Array.isArray(activeModelConfigs)
    ? activeModelConfigs
    : datasetItem?.dataSetDetail?.dataSetModelConfigs;
  const activeModelIds = getActiveAssociatedModelIds(effectiveConfigs);
  if (activeModelIds.length === 0) {
    return { isStale: false, changedModels: [], reason: 'none' };
  }

  const modelMap = new Map<number, ISemantic.IModelItem>();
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
          id: model.id,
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

  // 历史数据集尚无 descModelSnapshots 基线：回退比较模型更新时间是否晚于数据集更新时间且模型有非空描述
  const datasetUpdatedAt = parseTimestamp(datasetItem?.updatedAt);
  if (datasetUpdatedAt === null) {
    return { isStale: false, changedModels: [], reason: 'none' };
  }
  const changedModels: StaleModelItem[] = [];
  activeModelIds.forEach((id) => {
    const model = modelMap.get(id);
    if (!model) {
      return;
    }
    const latestDesc = (model.description || '').trim();
    const modelUpdatedAt = parseTimestamp(model.updatedAt);
    if (latestDesc && modelUpdatedAt !== null && modelUpdatedAt > datasetUpdatedAt) {
      changedModels.push({
        id: model.id,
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
 * 决定保存数据集时应持久化的 descModelSnapshots：
 * - 新建、修改了描述、已重新生成/主动确认忽略、或当前本就未过期：写入最新快照；
 * - 已有数据集处于过期状态且用户仅保存其他字段（未触碰描述也未忽略提醒）：保留未确认的过期差异，避免静默吞掉提醒。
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
  modelList?: ISemantic.IModelItem[];
}): ModelDescriptionSnapshotMap => {
  if (isCreate || descriptionChanged || !staleResult.isStale) {
    return buildModelDescriptionSnapshots(activeModelIds, modelList);
  }
  if (isPlainSnapshotMap(existingSnapshots)) {
    const preserved: ModelDescriptionSnapshotMap = {};
    activeModelIds.forEach((id) => {
      const key = String(id);
      if (Object.prototype.hasOwnProperty.call(existingSnapshots, key)) {
        preserved[key] = existingSnapshots[key];
      }
    });
    return preserved;
  }
  const changedIds = new Set(staleResult.changedModels.map((m) => m.id));
  const unchangedIds = activeModelIds.filter((id) => !changedIds.has(id));
  return buildModelDescriptionSnapshots(unchangedIds, modelList);
};
