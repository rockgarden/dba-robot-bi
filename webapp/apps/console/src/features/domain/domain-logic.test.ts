// 主题域目录纯逻辑单测(p4a-1 任务包 §1):建树/过滤/白名单恰键/alias 拆拼/数据集筛选。
// 红线:fixture 占位串,零真实业务内容(超音数/歌手等不进)。
import { describe, expect, it } from 'vitest';
import {
  aliasToText,
  buildDomainTree,
  collectTermIds,
  dataSetStatusKey,
  dataSetWithStatus,
  domainSaveBody,
  filterDataSets,
  filterDomainTree,
  formatUpdatedAt,
  isToggleable,
  parseAliasInput,
  permissionBody,
  permissionDiffers,
  permDraftFromRow,
  termSaveBody,
  validateDomainDraft,
  validateTermDraft,
} from './domain-logic';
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
