// 维度编辑台纯逻辑单测(切片 p4b-3;fixture 全占位串零真实业务名)。
import { describe, expect, it } from 'vitest';
import {
  DATE_FORMATTERS,
  DIM_TYPE_OPTIONS,
  PARTITION_TIME_FORMATTERS,
  buildDimensionAliasBody,
  buildDimensionDescBody,
  buildDimensionSaveBody,
  dirtySnapshot,
  draftExt,
  draftFromRow,
  emptyDraft,
  formatUpdatedAt,
  isTimeLikeType,
  normalizeDimensionType,
  validateDimensionDraft,
} from './dimension-logic';
import type { DimensionRow } from './api';

const BASE_ROW: DimensionRow = {
  id: 5,
  name: '占位维度',
  bizName: 'dim_placeholder',
  description: '占位描述',
  sensitiveLevel: 1,
  status: 1,
  alias: '别名一,别名二',
  type: 'time',
  expr: 'field_day',
  modelId: 11,
  ext: { time_format: 'yyyy-MM-dd', manualDescription: true, keep_me: 'keep' },
  dimValueMaps: [{ value: 'v1', bizName: 'v1', alias: ['va'] }],
};

describe('dimension type options', () => {
  it('三选枚举值与 legacy DIM_OPTIONS 对齐', () => {
    expect(DIM_TYPE_OPTIONS.map((item) => item.value)).toEqual([
      'categorical',
      'time',
      'partition_time',
    ]);
  });

  it('normalizeDimensionType:合法值透传,历史 primary_key 回退 categorical', () => {
    expect(normalizeDimensionType('time')).toBe('time');
    expect(normalizeDimensionType('partition_time')).toBe('partition_time');
    expect(normalizeDimensionType('primary_key')).toBe('categorical');
    expect(normalizeDimensionType(undefined)).toBe('categorical');
  });

  it('isTimeLikeType 仅 time/partition_time', () => {
    expect(isTimeLikeType('time')).toBe(true);
    expect(isTimeLikeType('partition_time')).toBe(true);
    expect(isTimeLikeType('categorical')).toBe(false);
  });

  it('时间格式清单 time 8 项/partition_time 6 项(legacy 常量)', () => {
    expect(DATE_FORMATTERS).toHaveLength(8);
    expect(PARTITION_TIME_FORMATTERS).toHaveLength(6);
  });
});

describe('draftFromRow / emptyDraft', () => {
  it('行回填:type normalize+alias 串+ext.time_format 带出', () => {
    const draft = draftFromRow({ ...BASE_ROW, type: 'primary_key' });
    expect(draft).toMatchObject({
      name: '占位维度',
      bizName: 'dim_placeholder',
      aliasText: '别名一,别名二',
      sensitiveLevel: 1,
      // primary_key 是历史值,normalizeDimensionType 回退 categorical(被测语义)
      type: 'categorical',
      timeFormat: 'yyyy-MM-dd',
      description: '占位描述',
      expr: 'field_day',
    });
  });

  it('空草稿默认 categorical+敏感度 0', () => {
    expect(emptyDraft().type).toBe('categorical');
    expect(emptyDraft().sensitiveLevel).toBe(0);
  });
});

describe('validateDimensionDraft', () => {
  it('name 缺失报请输入维度名称', () => {
    const draft = { ...draftFromRow(BASE_ROW), name: '' };
    expect(validateDimensionDraft(draft)).toMatchObject({ field: 'name' });
  });

  it('time 系缺时间格式报请选择时间格式', () => {
    const draft = { ...draftFromRow(BASE_ROW), timeFormat: '' };
    expect(validateDimensionDraft(draft)).toMatchObject({ field: 'timeFormat' });
  });

  it('categorical 不要求时间格式', () => {
    const draft = { ...draftFromRow(BASE_ROW), type: 'categorical' as const, timeFormat: '' };
    expect(validateDimensionDraft(draft)).toBeNull();
  });

  it('description/expr 缺失分别报错', () => {
    expect(validateDimensionDraft({ ...draftFromRow(BASE_ROW), description: '' })).toMatchObject({
      field: 'description',
    });
    expect(validateDimensionDraft({ ...draftFromRow(BASE_ROW), expr: '' })).toMatchObject({
      field: 'expr',
    });
  });
});

describe('draftExt', () => {
  it('time 系覆写 time_format,基线其他 ext 键保留', () => {
    const draft = { ...draftFromRow(BASE_ROW), timeFormat: 'yyyyMMdd' };
    expect(draftExt(draft, BASE_ROW)).toEqual({
      time_format: 'yyyyMMdd',
      manualDescription: true,
      keep_me: 'keep',
    });
  });

  it('非 time 系保留基线 ext 原样(legacy preserve 语义)', () => {
    const draft = { ...draftFromRow(BASE_ROW), type: 'categorical' as const };
    expect(draftExt(draft, BASE_ROW)).toEqual(BASE_ROW.ext);
  });
});

describe('buildDimensionSaveBody', () => {
  it('基线 spread 保留未编辑键+alias 串+type normalize+modelId 用基线值', () => {
    const draft = { ...draftFromRow(BASE_ROW), name: '占位维度二' };
    const body = buildDimensionSaveBody({ draft, baseRow: BASE_ROW });
    expect(body.id).toBe(5);
    expect(body.modelId).toBe(11);
    expect(body.name).toBe('占位维度二');
    expect(body.bizName).toBe('dim_placeholder');
    expect(body.alias).toBe('别名一,别名二');
    expect(body.type).toBe('time');
    expect(body.expr).toBe('field_day');
    expect((body.ext as Record<string, unknown>).keep_me).toBe('keep');
    expect((body.ext as Record<string, unknown>).manualDescription).toBe(true);
    expect(body.dimValueMaps).toEqual([{ value: 'v1', bizName: 'v1', alias: ['va'] }]);
  });

  it('历史 primary_key 保存体收敛 categorical', () => {
    const row = { ...BASE_ROW, type: 'primary_key' };
    const body = buildDimensionSaveBody({ draft: draftFromRow(row), baseRow: row });
    expect(body.type).toBe('categorical');
  });

  it('切换到 categorical 时 ext.time_format 保留基线原值不删', () => {
    const draft = { ...draftFromRow(BASE_ROW), type: 'categorical' as const };
    const body = buildDimensionSaveBody({ draft, baseRow: BASE_ROW });
    expect((body.ext as Record<string, unknown>).time_format).toBe('yyyy-MM-dd');
  });
});

describe('AI bodies', () => {
  it('alias body:基线 spread+草稿字段+alias 串,type 透传草稿值不 normalize', () => {
    const draft = { ...draftFromRow(BASE_ROW), aliasText: '新别名' };
    const body = buildDimensionAliasBody({ draft, baseRow: BASE_ROW });
    expect(body.alias).toBe('新别名');
    expect(body.type).toBe('time');
    expect(body.name).toBe('占位维度');
    expect((body.ext as Record<string, unknown>).manualDescription).toBe(true);
  });

  it('desc body:type normalize+modelId 显式基线+dimValueMaps 基线', () => {
    const draft = draftFromRow(BASE_ROW);
    const body = buildDimensionDescBody({ draft, baseRow: BASE_ROW });
    expect(body.type).toBe('time');
    expect(body.modelId).toBe(11);
    expect(body.dimValueMaps).toEqual(BASE_ROW.dimValueMaps);
    expect(body.description).toBe('占位描述');
  });
});

describe('dirtySnapshot / formatUpdatedAt', () => {
  it('快照为整草稿 JSON 串,字段变化即不同', () => {
    const draft = draftFromRow(BASE_ROW);
    const snap = dirtySnapshot(draft);
    expect(dirtySnapshot({ ...draft, name: '变化' })).not.toBe(snap);
    expect(dirtySnapshot(draft)).toBe(snap);
  });

  it('formatUpdatedAt 优先 updatedAt,T 分隔改空格', () => {
    expect(formatUpdatedAt({ updatedAt: '2026-12-27T10:00:00' })).toBe('2026-12-27 10:00:00');
    expect(formatUpdatedAt({ createdAt: '2026-12-27 09:00:00' })).toBe('2026-12-27 09:00:00');
    expect(formatUpdatedAt({})).toBe('');
  });
});
