// 主题域目录纯逻辑单测(p4a-1 任务包 §1;p4a-2 追加数据集编辑台段):
// 建树/过滤/白名单恰键/alias 拆拼/数据集筛选/编辑台草稿与保存体防覆盖。
// 红线:fixture 占位串,零真实业务内容(超音数/歌手等不进)。
import { describe, expect, it } from 'vitest';
import {
  aggregateFromRow,
  aliasToText,
  buildDataSetSaveBody,
  buildDomainTree,
  buildMockDescBody,
  collectTermIds,
  configsFromRow,
  configsSignature,
  dataSetStatusKey,
  dataSetWithStatus,
  domainSaveBody,
  editorDiffers,
  editorDraftFromRow,
  emptyEditorDraft,
  filterDataSets,
  filterDomainTree,
  formatUpdatedAt,
  isToggleable,
  lockFromRow,
  parseAliasInput,
  permissionBody,
  permissionDiffers,
  permDraftFromRow,
  termSaveBody,
  toggleField,
  validateDataSetEditorDraft,
  validateDomainDraft,
  validateTermDraft,
} from './domain-logic';
import type { DataSetEditorDraft, DataSetModelConfig } from './domain-logic';
import type { DataSetRow, DomainRow, TermRow } from './api';

const domain = (overrides: Partial<DomainRow>): DomainRow => ({
  id: 1,
  name: '占位域',
  bizName: 'placeholder_domain',
  description: '占位描述',
  parentId: 0,
  isOpen: 0,
  admins: [],
  adminOrgs: [],
  viewers: [],
  viewOrgs: [],
  hasEditPermission: true,
  ...overrides,
});

/** noUncheckedIndexedAccess 下的 fixture 取值(缺位即炸,防静默断言空转)。 */
function must<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('fixture 取值缺位');
  }
  return value;
}

describe('buildDomainTree', () => {
  it('平铺按 parentId 建两级树并按 id 升序', () => {
    const tree = buildDomainTree([
      domain({ id: 3, name: '顶层乙' }),
      domain({ id: 1, name: '顶层甲' }),
      domain({ id: 2, parentId: 1, name: '子域甲' }),
    ]);
    expect(tree.map((node) => node.row.id)).toEqual([1, 3]);
    expect(must(tree[0]).children.map((node) => node.row.id)).toEqual([2]);
    expect(must(tree[1]).children).toEqual([]);
  });

  it('parentId 指向不存在域的孤儿节点按顶层兜底', () => {
    const tree = buildDomainTree([
      domain({ id: 1, name: '顶层甲' }),
      domain({ id: 9, parentId: 404, name: '孤儿域' }),
    ]);
    expect(tree.map((node) => node.row.id)).toEqual([1, 9]);
  });

  it('filterDomainTree 命中后代时保留父域且只留命中的子域', () => {
    const tree = buildDomainTree([
      domain({ id: 1, name: '顶层甲', bizName: 'top_a' }),
      domain({ id: 2, parentId: 1, name: '子域甲' }),
      domain({ id: 3, parentId: 1, name: '子域乙' }),
    ]);
    const hit = filterDomainTree(tree, '子域甲');
    expect(hit).toHaveLength(1);
    expect(must(hit[0]).row.id).toBe(1);
    expect(must(must(hit[0]).children[0]).row.id).toBe(2);
    expect(must(filterDomainTree(tree, 'top_a')[0]).children).toHaveLength(2);
    expect(filterDomainTree(tree, '不存在的关键字')).toEqual([]);
  });
});

describe('domainSaveBody(新建恰四键)', () => {
  it('trim 三键并保 parentId', () => {
    const body = domainSaveBody({ name: ' 甲 ', bizName: ' b ', description: ' 描述 ', parentId: 0 });
    expect(body).toEqual({ name: '甲', bizName: 'b', description: '描述', parentId: 0 });
    expect(Object.keys(body)).toEqual(['name', 'bizName', 'description', 'parentId']);
  });

  it('parentId 空值归一为 0(顶层)', () => {
    const body = domainSaveBody({ name: '甲', bizName: 'a', description: '', parentId: undefined as unknown as number });
    expect(body.parentId).toBe(0);
  });
});

describe('validateDomainDraft(name/bizName 双必填)', () => {
  it('缺 name 或 bizName 报对应键', () => {
    expect(validateDomainDraft({ name: '', bizName: 'a' })).toEqual({ name: 'required' });
    expect(validateDomainDraft({ name: '甲', bizName: ' ' })).toEqual({ bizName: 'required' });
    expect(validateDomainDraft({ name: '甲', bizName: 'a' })).toEqual({});
  });
});

describe('permissionBody(恰十键)与 dirty 判定', () => {
  const row = domain({
    id: 7,
    name: '顶层甲',
    bizName: 'top_a',
    description: '描述',
    parentId: 0,
    isOpen: 1,
    admins: ['admin_a'],
    adminOrgs: ['org_a'],
    viewers: ['user_a'],
    viewOrgs: [],
  });

  it('保存体白名单恰十键,数组引用透传草稿', () => {
    const draft = permDraftFromRow(row);
    const body = permissionBody(row, draft);
    expect(Object.keys(body)).toEqual([
      'id', 'name', 'bizName', 'description', 'parentId',
      'isOpen', 'admins', 'adminOrgs', 'viewers', 'viewOrgs',
    ]);
    expect(body).toMatchObject({ id: 7, name: '顶层甲', isOpen: 1, admins: ['admin_a'] });
  });

  it('permDraftFromRow 数组恒新实例,行变动不串引用', () => {
    const a = permDraftFromRow(row);
    const b = permDraftFromRow(row);
    expect(a.admins).not.toBe(b.admins);
    expect(a).toEqual(b);
  });

  it('isOpen 与数组逐键比较,行基线未变则不 dirty', () => {
    const draft = permDraftFromRow(row);
    expect(permissionDiffers(row, draft)).toBe(false);
    expect(permissionDiffers(row, { ...draft, isOpen: 0 })).toBe(true);
    expect(permissionDiffers(row, { ...draft, admins: ['admin_a', 'admin_b'] })).toBe(true);
    expect(permissionDiffers(row, { ...draft, viewers: [] })).toBe(true);
  });

  it('isOpen 非 1 归一为 0(2 等异常值不外传)', () => {
    const draft = permDraftFromRow(domain({ isOpen: 2 as unknown as number }));
    expect(draft.isOpen).toBe(0);
  });
});

describe('termSaveBody(恰五键)与 alias 拆拼', () => {
  it('新建体恰五键,alias 全/半角逗号拆分+去空白+去重+保序', () => {
    const body = termSaveBody(
      { domainId: 3 },
      { name: ' 占位指标 ', aliasText: '别名一, 别名二,别名一, 别名二 ,别名三', description: ' 口径 ' },
    );
    expect(body).toEqual({
      domainId: 3,
      name: '占位指标',
      description: '口径',
      alias: ['别名一', '别名二', '别名三'],
    });
    expect(Object.keys(body)).toEqual(['domainId', 'name', 'description', 'alias']);
  });

  it('编辑体带 id', () => {
    const body = termSaveBody({ id: 5, domainId: 3 }, { name: '甲', aliasText: '', description: '' });
    expect(body.id).toBe(5);
  });

  it('parseAliasInput/aliasToText 往返', () => {
    expect(parseAliasInput('a,b，c')).toEqual(['a', 'b', 'c']);
    expect(aliasToText(['a', 'b'])).toBe('a,b');
    expect(aliasToText(undefined)).toBe('');
  });

  it('validateTermDraft name 必填', () => {
    expect(validateTermDraft({ name: ' ' })).toEqual({ name: 'required' });
    expect(validateTermDraft({ name: '甲' })).toEqual({});
  });

  it('collectTermIds 过滤空 id', () => {
    const rows: TermRow[] = [{ id: 2 }, { name: '无 id 行' }, { id: 5 }];
    expect(collectTermIds(rows)).toEqual([2, 5]);
  });
});

describe('数据集筛选与状态', () => {
  const rows: DataSetRow[] = [
    { id: 1, name: '数据集甲', bizName: 'ds_a', alias: '别名甲', description: '', status: 1 },
    { id: 2, name: '数据集乙', bizName: 'ds_b', alias: '', description: '口径乙', status: 2 },
    { id: 3, name: '数据集丙', bizName: 'ds_c', alias: '', description: '', status: 3 },
  ];

  it('filterDataSets keyword 命中 name/bizName/alias/description', () => {
    expect(filterDataSets(rows, 'ds_b', '').map((row) => row.id)).toEqual([2]);
    expect(filterDataSets(rows, '别名甲', '').map((row) => row.id)).toEqual([1]);
    expect(filterDataSets(rows, '口径乙', '').map((row) => row.id)).toEqual([2]);
    expect(filterDataSets(rows, '', '').map((row) => row.id)).toEqual([1, 2, 3]);
  });

  it('filterDataSets status 过滤可叠加', () => {
    expect(filterDataSets(rows, '', '1').map((row) => row.id)).toEqual([1]);
    expect(filterDataSets(rows, '乙', '2').map((row) => row.id)).toEqual([2]);
  });

  it('dataSetWithStatus 整对象翻转 status', () => {
    expect(dataSetWithStatus(must(rows[0]), 2)).toEqual({ ...must(rows[0]), status: 2 });
  });

  it('isToggleable 仅 1|2 可切(DELETED=3 终态)', () => {
    expect(isToggleable(must(rows[0]))).toBe(true);
    expect(isToggleable(must(rows[1]))).toBe(true);
    expect(isToggleable(must(rows[2]))).toBe(false);
  });

  it('dataSetStatusKey 映射 online/offline/未知空串', () => {
    expect(dataSetStatusKey(1)).toBe('online');
    expect(dataSetStatusKey(2)).toBe('offline');
    expect(dataSetStatusKey(3)).toBe('');
    expect(dataSetStatusKey(undefined)).toBe('');
  });
});

describe('formatUpdatedAt', () => {
  it('空值与非法值返回 -', () => {
    expect(formatUpdatedAt(undefined)).toBe('-');
    expect(formatUpdatedAt(null)).toBe('-');
    expect(formatUpdatedAt('')).toBe('-');
    expect(formatUpdatedAt('not-a-date')).toBe('-');
  });

  it('ISO 串按本地 YYYY-MM-DD HH:mm 输出', () => {
    const date = new Date(2026, 11, 27, 9, 5);
    expect(formatUpdatedAt(date.toISOString())).toBe('2026-12-27 09:05');
  });
});

// ---- 数据集编辑台纯逻辑(P4a-2)----

/** unknown 对象兜底(测试侧断言辅助,与 domain-logic asRecord 同语义)。 */
const rec = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** 编辑台 GET 行基线 fixture:detail limit 6666 与 aggregate 四键并存,防覆盖断言的对照基线。 */
const dsRow = (overrides: Partial<DataSetRow> = {}): DataSetRow => ({
  id: 31,
  domainId: 1,
  name: '占位数据集',
  bizName: 'placeholder_dataset',
  alias: 'alias_a',
  description: '占位数据集描述',
  status: 1,
  sensitiveLevel: 2,
  admins: ['占位人甲'],
  createdBy: '占位人甲',
  dataSetDetail: {
    dataSetModelConfigs: [{ id: 11, includesAll: false, metrics: [201], dimensions: [101] }],
    ext: { descModelSnapshots: { '11': '占位快照' } },
  },
  queryConfig: {
    detailTypeDefaultConfig: { timeDefaultConfig: { timeMode: 'LAST', unit: 1, period: 'DAY' }, limit: 6666 },
    aggregateTypeDefaultConfig: { timeDefaultConfig: { timeMode: 'RECENT', unit: 7, period: 'DAY' }, limit: 2000 },
  },
  ...overrides,
});

describe('编辑台行→草稿', () => {
  it('editorDraftFromRow 读行值:admins 过滤非串,configs 归一恰四键', () => {
    const draft = editorDraftFromRow(dsRow());
    expect(draft.name).toBe('占位数据集');
    expect(draft.admins).toEqual(['占位人甲']);
    expect(draft.aggregate).toEqual({ timeMode: 'RECENT', unit: 7, period: 'DAY', limit: 2000 });
    expect(draft.lock).toBe(false);
    expect(draft.configs).toEqual([{ id: 11, includesAll: false, metrics: [201], dimensions: [101] }]);
  });

  it('aggregateFromRow/lockFromRow 缺省回后端默认 RECENT/7/DAY/2000,锁定读 ext.manualDescription', () => {
    const sparse = dsRow({ dataSetDetail: { dataSetModelConfigs: [], ext: { manualDescription: true } }, queryConfig: {} });
    expect(aggregateFromRow(sparse)).toEqual({ timeMode: 'RECENT', unit: 7, period: 'DAY', limit: 2000 });
    expect(lockFromRow(sparse)).toBe(true);
    expect(lockFromRow(dsRow())).toBe(false);
  });

  it('configsFromRow 剔除无 id 项并过滤非数字字段', () => {
    const dirty = dsRow({
      dataSetDetail: {
        dataSetModelConfigs: [
          { id: 11, metrics: [201, 'x'], dimensions: ['y'], includesAll: 'no' },
          { metrics: [1] },
        ],
        ext: {},
      },
    });
    expect(configsFromRow(dirty)).toEqual([{ id: 11, includesAll: false, metrics: [201], dimensions: [] }]);
  });

  it('emptyEditorDraft 给后端默认查询设置且 configs 为空', () => {
    expect(emptyEditorDraft()).toEqual({
      name: '',
      bizName: '',
      description: '',
      admins: [],
      aggregate: { timeMode: 'RECENT', unit: 7, period: 'DAY', limit: 2000 },
      lock: false,
      configs: [],
    });
  });
});

describe('validateDataSetEditorDraft', () => {
  it('name/bizName 双必填', () => {
    expect(validateDataSetEditorDraft({ name: '', bizName: ' ' })).toEqual({ name: 'required', bizName: 'required' });
    expect(validateDataSetEditorDraft({ name: '名', bizName: 'biz' })).toEqual({});
  });
});

describe('buildDataSetSaveBody', () => {
  it('行基线 spread 防覆盖:alias/sensitiveLevel/ext/detail limit 原样,lock 写 manualDescription', () => {
    const base = dsRow();
    const draft: DataSetEditorDraft = { ...editorDraftFromRow(base), name: ' 新名称 ', admins: ['占位人乙'], lock: true };
    const body = buildDataSetSaveBody(base, draft);
    expect(body.alias).toBe('alias_a');
    expect(body.sensitiveLevel).toBe(2);
    expect(body.name).toBe('新名称');
    expect(body.admins).toEqual(['占位人乙']);
    const detail = rec(body.dataSetDetail);
    const ext = rec(detail.ext);
    expect(Object.keys(ext).sort()).toEqual(['descModelSnapshots', 'manualDescription']);
    expect(ext.descModelSnapshots).toEqual({ '11': '占位快照' });
    expect(ext.manualDescription).toBe(true);
    expect(detail.dataSetModelConfigs).toEqual([{ id: 11, includesAll: false, metrics: [201], dimensions: [101] }]);
    const queryConfig = rec(body.queryConfig);
    expect(rec(rec(queryConfig.detailTypeDefaultConfig)).limit).toBe(6666);
  });

  it('查询设置四键写入 aggregateTypeDefaultConfig,detailTypeDefaultConfig 不受影响', () => {
    const base = dsRow();
    const draft: DataSetEditorDraft = {
      ...editorDraftFromRow(base),
      aggregate: { timeMode: 'CURRENT', unit: 1, period: 'MONTH', limit: 500 },
    };
    const body = buildDataSetSaveBody(base, draft);
    const queryConfig = rec(body.queryConfig);
    const agg = rec(queryConfig.aggregateTypeDefaultConfig);
    expect(agg.limit).toBe(500);
    expect(rec(agg.timeDefaultConfig)).toEqual({ timeMode: 'CURRENT', unit: 1, period: 'MONTH' });
    expect(rec(queryConfig.detailTypeDefaultConfig)).toEqual({
      timeDefaultConfig: { timeMode: 'LAST', unit: 1, period: 'DAY' },
      limit: 6666,
    });
  });
});

describe('buildMockDescBody', () => {
  it('恰四键,dataSetDetail 只带 dataSetModelConfigs', () => {
    const body = buildMockDescBody({
      name: ' 名 ',
      bizName: 'biz',
      description: ' 描述 ',
      configs: [{ id: 11, includesAll: false, metrics: [201], dimensions: [101] }],
    });
    expect(Object.keys(body).sort()).toEqual(['bizName', 'dataSetDetail', 'description', 'name']);
    expect(body.name).toBe('名');
    expect(body.description).toBe('描述');
    expect(rec(body.dataSetDetail)).toEqual({
      dataSetModelConfigs: [{ id: 11, includesAll: false, metrics: [201], dimensions: [101] }],
    });
  });
});

describe('configsSignature 与 editorDiffers', () => {
  it('configsSignature 内容等价同串,顺序敏感', () => {
    const a: DataSetModelConfig[] = [{ id: 11, includesAll: false, metrics: [201], dimensions: [101] }];
    expect(configsSignature(a)).toBe(configsSignature(a.map((config) => ({ ...config }))));
    expect(configsSignature(a)).not.toBe(configsSignature([{ ...must(a[0]), metrics: [202] }]));
    expect(configsSignature([{ ...must(a[0]), metrics: [201, 202] }])).not.toBe(
      configsSignature([{ ...must(a[0]), metrics: [202, 201] }]),
    );
  });

  it('editorDiffers 基线 false,逐键敏感,configs 比较与引用无关', () => {
    const base = dsRow();
    const draft = editorDraftFromRow(base);
    expect(editorDiffers(base, draft)).toBe(false);
    expect(editorDiffers(base, { ...draft, name: '改名' })).toBe(true);
    expect(editorDiffers(base, { ...draft, lock: true })).toBe(true);
    expect(editorDiffers(base, { ...draft, admins: ['占位人乙'] })).toBe(true);
    expect(editorDiffers(base, { ...draft, aggregate: { ...draft.aggregate, limit: 999 } })).toBe(true);
    expect(
      editorDiffers(base, { ...draft, configs: draft.configs.map((config) => ({ ...config, metrics: [...config.metrics] })) }),
    ).toBe(false);
    expect(editorDiffers(base, { ...draft, configs: [{ id: 12, includesAll: false, metrics: [], dimensions: [102] }] })).toBe(true);
  });
});

describe('toggleField', () => {
  it('勾选建组、取消清组剔除,includesAll 组保留,不改入参', () => {
    const start: DataSetModelConfig[] = [];
    expect(toggleField(start, 11, 101, 'dimensions', false)).toEqual([]);
    const added = toggleField(start, 11, 101, 'dimensions', true);
    expect(added).toEqual([{ id: 11, includesAll: false, metrics: [], dimensions: [101] }]);
    const both = toggleField(added, 11, 201, 'metrics', true);
    expect(both).toEqual([{ id: 11, includesAll: false, metrics: [201], dimensions: [101] }]);
    expect(toggleField(both, 11, 201, 'metrics', false)).toEqual([
      { id: 11, includesAll: false, metrics: [], dimensions: [101] },
    ]);
    expect(toggleField(added, 11, 101, 'dimensions', false)).toEqual([]);
    const keepAll: DataSetModelConfig[] = [{ id: 12, includesAll: true, metrics: [], dimensions: [] }];
    expect(toggleField(keepAll, 12, 999, 'metrics', false)).toEqual([{ id: 12, includesAll: true, metrics: [], dimensions: [] }]);
    expect(start).toEqual([]);
  });
});
