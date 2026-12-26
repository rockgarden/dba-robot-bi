// 数源连接 fixture(切片 p2-1 §4 / p2-2 §4):脱敏——不含真实 host/用户名;
// 列表 fixture password 置空串;详情 fixture 的 password 为**假密文占位**(非真实密钥产物,
// 仅用于验证「留空保原密码回传」与 DOM 脱敏红线)。MSW(单测)与 Playwright page.route(e2e)共用。
import type {
  DatabaseParameter,
  DatabaseResp,
  SemanticQueryResp,
} from '../features/database/api';

export const databaseFixtures: DatabaseResp[] = [
  {
    id: 1,
    name: 'demo-mysql',
    type: 'mysql',
    createdBy: 'admin',
    description: '演示 MySQL 数据源(fixture 脱敏样例)',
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
    description: '只读连接样例(无编辑权限)',
    updatedAt: '2025-12-20T10:00:00',
    hasEditPermission: false,
    password: '',
  },
];

/** 详情 fixture(GET /{id});密码为假密文占位,红线:不得渲染进 DOM。 */
export const DETAIL_PASSWORD_CIPHERTEXT = 'c2FsdC1jaXBoZXI9';

export function databaseDetailFixture(id: number): DatabaseResp {
  return {
    ...databaseFixtures.find((row) => row.id === id)!,
    host: 'fixture-host',
    port: '3306',
    username: 'fixture-user',
    database: 'demo',
    schema: '',
    url: 'jdbc:mysql://fixture-host:3306/demo',
    description: '演示 MySQL 数据源(fixture 脱敏样例)',
    password: DETAIL_PASSWORD_CIPHERTEXT,
  };
}

/** 动态表单参数 fixture(getDatabaseParameters),2 组类型。 */
export const databaseParametersFixture: Record<string, DatabaseParameter[]> = {
  mysql: [
    { name: 'url', comment: 'JDBC 连接串', placeholder: 'jdbc:mysql://host:3306/db', value: '', dataType: 'string', require: true, candidateValues: [] },
    { name: 'username', comment: '用户名', placeholder: '', value: '', dataType: 'string', require: true, candidateValues: [] },
    { name: 'password', comment: '密码', placeholder: '', value: '', dataType: 'string', require: false, candidateValues: [] },
  ],
  hive: [
    { name: 'url', comment: 'JDBC 连接串', placeholder: 'jdbc:hive2://host:10000/db', value: '', dataType: 'string', require: true, candidateValues: [] },
    { name: 'username', comment: '用户名', placeholder: '', value: '', dataType: 'string', require: true, candidateValues: [] },
  ],
};

/** 连接测试失败约定:连接名为该值时 testConnect 返回 500。 */
export const TEST_CONNECT_FAIL_NAME = 'bad-connection';

/** SQL 执行失败约定:SQL 含 'broken'(不区分大小写)时返回 500。 */
export const SQL_FAIL_MARKER = 'broken';

/** 删除失败的约定 id(fixture 模拟信封 code=500)。 */
export const DELETE_FAIL_ID = 999;

export const sqlResultFixture: SemanticQueryResp = {
  columns: [
    { nameEn: 'id', name: 'ID', type: 'BIGINT' },
    { nameEn: 'name', name: '名称', type: 'VARCHAR' },
  ],
  // 契约生成的行值类型过窄(Record<string, never>),fixture 以 unknown 断言放宽
  resultList: [
    { id: 1, name: 'demo-row-1' },
    { id: 2, name: 'demo-row-2' },
  ] as unknown as SemanticQueryResp['resultList'],
};
