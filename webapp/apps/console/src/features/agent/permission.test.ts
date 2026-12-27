// 权限启发式与摘要卡/权限草稿单测(p3-1 用例 8 + p3-3 签字用例 3/16;启发式语义=任务包 §0.b-7,后端 403 兜底)。
import { describe, expect, it } from 'vitest';
import {
  buildPermPayload,
  buildPermSummary,
  canEditAgent,
  isPermDirty,
  toPermDraft,
} from './permission';
import type { Agent } from './api';

const agent: Agent = { id: 1, createdBy: 'alice', admins: ['bob'] };

describe('canEditAgent', () => {
  it('未加载到用户 → 不可编辑(不猜)', () => {
    expect(canEditAgent(agent, null)).toBe(false);
    expect(canEditAgent(agent, {})).toBe(false);
  });

  it('superadmin 恒可编辑', () => {
    expect(canEditAgent(agent, { name: 'nobody', superAdmin: true })).toBe(true);
  });

  it('创建人或 admins 成员可编辑;org 匹配不做(数据不可得,403 兜底)', () => {
    expect(canEditAgent(agent, { name: 'alice' })).toBe(true);
    expect(canEditAgent(agent, { name: 'bob' })).toBe(true);
    expect(canEditAgent(agent, { name: 'carol' })).toBe(false);
    expect(canEditAgent({ ...agent, adminOrgs: ['g1'] }, { name: 'carol' })).toBe(false);
  });
});

describe('buildPermSummary(Ⓚ 摘要卡,p3-3 签字用例 3 后半)', () => {
  it('isOpen=1 → 全员公开;否则指定范围(含 undefined 兜底为范围态)', () => {
    expect(buildPermSummary(1, ['a'], ['v', 'v2'])).toEqual({ open: true, adminsCount: 1, viewersCount: 2 });
    expect(buildPermSummary(0, ['a'], [])).toEqual({ open: false, adminsCount: 1, viewersCount: 0 });
    expect(buildPermSummary(undefined, undefined, undefined)).toEqual({ open: false, adminsCount: 0, viewersCount: 0 });
    expect(buildPermSummary(null, null, null)).toEqual({ open: false, adminsCount: 0, viewersCount: 0 });
  });

  it('isOpen 布尔语义(true=公开)与空数组计数', () => {
    expect(buildPermSummary(true, [], []).open).toBe(true);
    expect(buildPermSummary(false, [], [])).toEqual({ open: false, adminsCount: 0, viewersCount: 0 });
  });
});

describe('权限草稿纯逻辑(p3-3 签字用例 16:保存体恰六键/空数组显式传)', () => {
  const agent = {
    id: 7,
    admins: ['admin'],
    viewers: undefined,
    isOpen: 1,
  } as unknown as Agent;

  it('toPermDraft:缺失数组归一为空数组,isOpen 缺省 0', () => {
    expect(toPermDraft(agent)).toEqual({
      admins: ['admin'],
      adminOrgs: [],
      viewers: [],
      viewOrgs: [],
      isOpen: 1,
    });
    expect(toPermDraft({ id: 1 } as Agent)).toEqual({
      admins: [],
      adminOrgs: [],
      viewers: [],
      viewOrgs: [],
      isOpen: 0,
    });
  });

  it('buildPermPayload:恰 {id,admins,adminOrgs,viewers,viewOrgs,isOpen},空数组显式传', () => {
    const payload = buildPermPayload(7, {
      admins: ['admin'],
      adminOrgs: [],
      viewers: [],
      viewOrgs: ['Sales'],
      isOpen: 1,
    });
    expect(Object.keys(payload).sort()).toEqual([
      'adminOrgs',
      'admins',
      'id',
      'isOpen',
      'viewOrgs',
      'viewers',
    ]);
    expect(payload).toEqual({ id: 7, admins: ['admin'], adminOrgs: [], viewers: [], viewOrgs: ['Sales'], isOpen: 1 });
  });

  it('isPermDirty:数组集合语义(重排不误报);isOpen 数值比较判 dirty', () => {
    const base = { admins: ['a', 'b'], adminOrgs: [], viewers: [], viewOrgs: [], isOpen: 0 };
    expect(isPermDirty(base, { ...base, admins: ['b', 'a'] })).toBe(false);
    expect(isPermDirty(base, { ...base, admins: ['a'] })).toBe(true);
    expect(isPermDirty(base, { ...base, isOpen: 1 })).toBe(true);
    expect(isPermDirty(base, { ...base })).toBe(false);
  });
});
