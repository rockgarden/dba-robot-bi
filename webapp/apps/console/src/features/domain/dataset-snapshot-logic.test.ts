// 数据集关联模型描述快照单测(切片 p4b-3;legacy datasetDescriptionSync 等价移植,
// fixture 全占位串零真实业务名)。
import { describe, expect, it } from 'vitest';
import {
  buildModelDescriptionSnapshots,
  detectStaleModelDescriptions,
  getActiveAssociatedModelIds,
  resolveSnapshotsForSave,
} from './dataset-snapshot-logic';
import type { ModelLite } from './api';

const MODELS: ModelLite[] = [
  { id: 1, name: '占位模型一', description: '描述一 ' },
  { id: 2, name: '占位模型二', description: '描述二' },
  { id: 3, name: '占位模型三', description: '' },
];

const CONFIGS = [
  { id: 1, includesAll: true },
  { id: 2, dimensions: [10], metrics: [20] },
  { id: 3, dimensions: [], metrics: [] },
];

describe('getActiveAssociatedModelIds', () => {
  it('includesAll 或 dims/metrics 非空才算活动,空配置跳过,去重保序', () => {
    expect(getActiveAssociatedModelIds(CONFIGS)).toEqual([1, 2]);
    expect(getActiveAssociatedModelIds([])).toEqual([]);
    expect(getActiveAssociatedModelIds(undefined)).toEqual([]);
  });
});

describe('buildModelDescriptionSnapshots', () => {
  it('仅活动 ids 且 description trim', () => {
    expect(buildModelDescriptionSnapshots([1, 2], MODELS)).toEqual({
      '1': '描述一',
      '2': '描述二',
    });
  });

  it('空 ids/空清单返回空 map', () => {
    expect(buildModelDescriptionSnapshots([], MODELS)).toEqual({});
  });
});

describe('detectStaleModelDescriptions', () => {
  it('快照与最新描述一致:非 stale', () => {
    const result = detectStaleModelDescriptions({
      datasetUpdatedAt: '2026-12-27 10:00:00',
      activeModelConfigs: CONFIGS,
      modelList: MODELS,
      currentSnapshots: { '1': '描述一', '2': '描述二' },
    });
    expect(result).toMatchObject({ isStale: false, reason: 'none' });
  });

  it('快照 diff:模型描述更新→stale+changedModels', () => {
    const result = detectStaleModelDescriptions({
      datasetUpdatedAt: '2026-12-27 10:00:00',
      activeModelConfigs: CONFIGS,
      modelList: MODELS.map((m) => (m.id === 1 ? { ...m, description: '新描述' } : m)),
      currentSnapshots: { '1': '描述一', '2': '描述二' },
    });
    expect(result.isStale).toBe(true);
    expect(result.reason).toBe('snapshot_diff');
    expect(result.changedModels).toEqual([
      { id: 1, name: '占位模型一', description: '新描述' },
    ]);
  });

  it('新关联模型无快照但有描述:视为 stale', () => {
    const result = detectStaleModelDescriptions({
      datasetUpdatedAt: '2026-12-27 10:00:00',
      activeModelConfigs: CONFIGS,
      modelList: MODELS,
      currentSnapshots: { '2': '描述二' },
    });
    expect(result.isStale).toBe(true);
    expect(result.changedModels.map((item) => item.id)).toEqual([1]);
  });

  it('timestamp_fallback:无快照+模型更新晚于数据集+描述非空', () => {
    const result = detectStaleModelDescriptions({
      datasetUpdatedAt: '2026-12-26 10:00:00',
      activeModelConfigs: CONFIGS,
      modelList: MODELS.map((m) =>
        m.id === 1 ? { ...m, updatedAt: '2026-12-27 09:00:00' } : m,
      ),
      currentSnapshots: undefined,
    });
    expect(result).toMatchObject({ isStale: true, reason: 'timestamp_fallback' });
  });

  it('无 datasetUpdatedAt 且无快照:不判 stale', () => {
    const result = detectStaleModelDescriptions({
      activeModelConfigs: CONFIGS,
      modelList: MODELS,
      currentSnapshots: undefined,
    });
    expect(result).toMatchObject({ isStale: false, reason: 'none' });
  });
});

describe('resolveSnapshotsForSave', () => {
  const stale = detectStaleModelDescriptions({
    datasetUpdatedAt: '2026-12-26 10:00:00',
    activeModelConfigs: CONFIGS,
    modelList: MODELS.map((m) => (m.id === 1 ? { ...m, description: '新描述' } : m)),
    currentSnapshots: { '1': '描述一', '2': '描述二' },
  });

  it('新建/描述变更/非 stale:写最新快照', () => {
    expect(
      resolveSnapshotsForSave({
        isCreate: true,
        descriptionChanged: false,
        staleResult: stale,
        existingSnapshots: { '1': '描述一' },
        activeModelIds: [1, 2],
        modelList: MODELS,
      }),
    ).toEqual({ '1': '描述一', '2': '描述二' });
    expect(
      resolveSnapshotsForSave({
        isCreate: false,
        descriptionChanged: true,
        staleResult: stale,
        existingSnapshots: { '1': '描述一' },
        activeModelIds: [1, 2],
        modelList: MODELS,
      }),
    ).toEqual({ '1': '描述一', '2': '描述二' });
  });

  it('stale 且用户未碰描述:保留未确认差异(不静默吞提醒)', () => {
    expect(
      resolveSnapshotsForSave({
        isCreate: false,
        descriptionChanged: false,
        staleResult: stale,
        existingSnapshots: { '1': '描述一', '2': '描述二' },
        activeModelIds: [1, 2],
        modelList: MODELS,
      }),
    ).toEqual({ '1': '描述一', '2': '描述二' });
  });

  it('stale 且无 existing 快照:仅未变更 ids 写最新', () => {
    expect(
      resolveSnapshotsForSave({
        isCreate: false,
        descriptionChanged: false,
        staleResult: stale,
        existingSnapshots: undefined,
        activeModelIds: [1, 2],
        modelList: MODELS,
      }),
    ).toEqual({ '2': '描述二' });
  });
});
