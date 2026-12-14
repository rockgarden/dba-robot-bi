import {
  buildModelDescriptionSnapshots,
  detectStaleModelDescriptions,
  getActiveAssociatedModelIds,
  resolveSnapshotsForSave,
} from './datasetDescriptionSync';

describe('datasetDescriptionSync', () => {
  const modelList: any[] = [
    {
      id: 1,
      name: '歌手模型',
      description: '新版歌手基础与活跃模型',
      updatedAt: '2026-12-14 22:00:00',
    },
    {
      id: 2,
      name: '专辑模型',
      description: '专辑发行数据模型',
      updatedAt: '2026-12-10 10:00:00',
    },
    {
      id: 3,
      name: '未选中模型',
      description: '其他无关模型描述',
      updatedAt: '2026-12-14 22:30:00',
    },
  ];

  it('extracts only active associated model ids', () => {
    const ids = getActiveAssociatedModelIds([
      { id: 1, includesAll: true, dimensions: [], metrics: [] } as any,
      { id: 2, includesAll: false, dimensions: [11], metrics: [] } as any,
      { id: 3, includesAll: false, dimensions: [], metrics: [] } as any,
    ]);
    expect(ids).toEqual([1, 2]);
  });

  it('builds trimmed model description snapshots', () => {
    const snapshots = buildModelDescriptionSnapshots([1, 2], [
      { id: 1, description: '  歌手描述  ' } as any,
      { id: 2, description: '' } as any,
    ]);
    expect(snapshots).toEqual({ '1': '歌手描述', '2': '' });
  });

  it('detects stale description by snapshot diff without false positives on unchanged models', () => {
    const datasetItem = {
      id: 10,
      updatedAt: '2026-12-12 12:00:00',
      dataSetDetail: {
        dataSetModelConfigs: [
          { id: 1, includesAll: true },
          { id: 2, includesAll: false, dimensions: [11] },
          { id: 3, includesAll: false, dimensions: [], metrics: [] },
        ],
      },
    };

    const upToDate = detectStaleModelDescriptions({
      datasetItem,
      modelList,
      currentSnapshots: {
        '1': '新版歌手基础与活跃模型',
        '2': '专辑发行数据模型',
      },
    });
    expect(upToDate.isStale).toBe(false);
    expect(upToDate.changedModels).toEqual([]);

    const stale = detectStaleModelDescriptions({
      datasetItem,
      modelList,
      currentSnapshots: {
        '1': '旧版歌手描述',
        '2': '专辑发行数据模型',
      },
    });
    expect(stale.isStale).toBe(true);
    expect(stale.reason).toBe('snapshot_diff');
    expect(stale.changedModels.map((m) => m.name)).toEqual(['歌手模型']);
  });

  it('detects newly associated model with non-empty description as stale', () => {
    const datasetItem = {
      id: 10,
      updatedAt: '2026-12-12 12:00:00',
      dataSetDetail: {
        dataSetModelConfigs: [
          { id: 1, includesAll: true },
          { id: 2, includesAll: false, metrics: [21] },
        ],
      },
    };

    const res = detectStaleModelDescriptions({
      datasetItem,
      modelList,
      currentSnapshots: {
        '1': '新版歌手基础与活跃模型',
      },
    });
    expect(res.isStale).toBe(true);
    expect(res.changedModels.map((m) => m.name)).toEqual(['专辑模型']);
  });

  it('falls back to updatedAt comparison for legacy datasets without snapshots', () => {
    const datasetItem = {
      id: 10,
      updatedAt: '2026-12-12 12:00:00',
      dataSetDetail: {
        dataSetModelConfigs: [
          { id: 1, includesAll: true },
          { id: 2, includesAll: false, dimensions: [11] },
          { id: 3, includesAll: false, dimensions: [], metrics: [] },
        ],
      },
    };

    const res = detectStaleModelDescriptions({
      datasetItem,
      modelList,
      currentSnapshots: undefined,
    });
    expect(res.isStale).toBe(true);
    expect(res.reason).toBe('timestamp_fallback');
    // 仅模型 1 既被关联又晚于 dataset updatedAt；模型 2 早于 dataset；模型 3 未勾选字段
    expect(res.changedModels.map((m) => m.name)).toEqual(['歌手模型']);
  });

  it('does not alert for unsaved new datasets', () => {
    const res = detectStaleModelDescriptions({
      datasetItem: { name: '新建数据集' },
      modelList,
      currentSnapshots: undefined,
    });
    expect(res.isStale).toBe(false);
  });

  it('preserves stale warning when saving unrelated fields without touching description or acknowledging', () => {
    const datasetItem = {
      id: 10,
      updatedAt: '2026-12-12 12:00:00',
      dataSetDetail: {
        dataSetModelConfigs: [
          { id: 1, includesAll: true },
          { id: 2, includesAll: false, dimensions: [11] },
        ],
      },
    };
    const oldSnapshots = {
      '1': '旧版歌手描述',
      '2': '专辑发行数据模型',
    };
    const stale = detectStaleModelDescriptions({
      datasetItem,
      modelList,
      currentSnapshots: oldSnapshots,
    });

    // 未改描述、未点忽略提醒 -> 保留旧快照
    const kept = resolveSnapshotsForSave({
      isCreate: false,
      descriptionChanged: false,
      staleResult: stale,
      existingSnapshots: oldSnapshots,
      activeModelIds: [1, 2],
      modelList,
    });
    expect(kept).toEqual(oldSnapshots);

    // 历史无快照的过期数据集：仅保存其他字段时，为未变动模型写基线、保留过期模型缺省，防止保存后 updatedAt 刷新吞掉提醒
    const legacyStale = detectStaleModelDescriptions({
      datasetItem,
      modelList,
      currentSnapshots: undefined,
    });
    const legacyKept = resolveSnapshotsForSave({
      isCreate: false,
      descriptionChanged: false,
      staleResult: legacyStale,
      existingSnapshots: undefined,
      activeModelIds: [1, 2],
      modelList,
    });
    expect(legacyKept).toEqual({ '2': '专辑发行数据模型' });
    const afterSaveCheck = detectStaleModelDescriptions({
      datasetItem: { ...datasetItem, updatedAt: '2026-12-14 23:00:00' },
      modelList,
      currentSnapshots: legacyKept,
    });
    expect(afterSaveCheck.isStale).toBe(true);
    expect(afterSaveCheck.changedModels.map((m) => m.name)).toEqual(['歌手模型']);

    // 修改了描述 -> 更新为最新快照
    const updated = resolveSnapshotsForSave({
      isCreate: false,
      descriptionChanged: true,
      staleResult: stale,
      existingSnapshots: oldSnapshots,
      activeModelIds: [1, 2],
      modelList,
    });
    expect(updated).toEqual({
      '1': '新版歌手基础与活跃模型',
      '2': '专辑发行数据模型',
    });

    // 先忽略了模型 1，后又新增关联模型 2 且未忽略直接保存 -> 保留模型 1 已确认基线、不吞掉模型 2 提醒，并清理已移除模型键
    const acknowledgedModel1 = { '1': '新版歌手基础与活跃模型', '99': '已移除模型旧描述' };
    const staleForNewModel2 = detectStaleModelDescriptions({
      datasetItem,
      modelList,
      currentSnapshots: acknowledgedModel1,
    });
    expect(staleForNewModel2.isStale).toBe(true);
    expect(staleForNewModel2.changedModels.map((m) => m.name)).toEqual(['专辑模型']);
    const partialKept = resolveSnapshotsForSave({
      isCreate: false,
      descriptionChanged: false,
      staleResult: staleForNewModel2,
      existingSnapshots: acknowledgedModel1,
      activeModelIds: [1, 2],
      modelList,
    });
    expect(partialKept).toEqual({ '1': '新版歌手基础与活跃模型' });
  });

  it('clears stale alert when user deselects all models (empty activeModelConfigs)', () => {
    const datasetItem = {
      id: 10,
      updatedAt: '2026-12-12 12:00:00',
      dataSetDetail: {
        dataSetModelConfigs: [{ id: 1, includesAll: true }],
      },
    };
    const res = detectStaleModelDescriptions({
      datasetItem,
      activeModelConfigs: [],
      modelList,
      currentSnapshots: { '1': '旧版歌手描述' },
    });
    expect(res.isStale).toBe(false);
  });
});
