// 数源连接 fixture（切片 p2-1 §4）：脱敏——不含真实 host/用户名，password 置空串。
// MSW（单测）与 Playwright page.route（e2e）共用同一份。
import type { DatabaseResp } from '../features/database/api';

export const databaseFixtures: DatabaseResp[] = [
  {
    id: 1,
    name: 'demo-mysql',
    type: 'mysql',
    createdBy: 'admin',
    description: '演示 MySQL 数据源（fixture 脱敏样例）',
    updatedAt: '2026-01-01T10:00:00',
    hasEditPermission: true,
    password: '',
  },
  {
    id: 2,
    name: 'demo-clickhouse',
    type: 'clickhouse',
    createdBy: 'alice',
    description: '演示 ClickHouse 数据源',
    updatedAt: '2026-01-14T10:00:00',
    hasEditPermission: true,
    password: '',
  },
  {
    id: 3,
    name: 'readonly-hive',
    type: 'hive',
    createdBy: 'bob',
    description: '只读连接样例（无编辑权限）',
    updatedAt: '2025-12-20T10:00:00',
    hasEditPermission: false,
    password: '',
  },
];

/** 删除失败的约定 id（fixture 模拟信封 code=500）。 */
export const DELETE_FAIL_ID = 999;
