// 权限启发式单测(切片 p3-1 用例 8;语义=任务包 §0.b-7,后端 403 兜底)。
import { describe, expect, it } from 'vitest';
import { canEditAgent } from './permission';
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
