// MSW 请求处理器(切片 p2-1 §4 / p2-2 §4;vitest 用 msw/node,e2e 用 page.route 复用同一 fixture)。
// 列表/详情为有状态副本(P2-1 教训:无状态 handler 下 refetch 会把已删行渲染回来)。
import { http, HttpResponse } from 'msw';
import {
  databaseDetailFixture,
  databaseFixtures,
  databaseParametersFixture,
  DELETE_FAIL_ID,
  sqlResultFixture,
  SQL_FAIL_MARKER,
  TEST_CONNECT_FAIL_NAME,
} from './database-fixtures';

const envelope = (data: unknown, code = 200, msg = 'success') => ({
  code,
  msg,
  data,
  timestamp: 0,
  traceId: 'mock',
});

/** 有状态副本:每次 setupServer 重建,resetHandlers 不清(setupServer 闭包持有)。 */
const rows = databaseFixtures.map((row) => ({ ...row }));

/** 可在单测中叠加的默认处理器;失败分支见各 fixture 约定。 */
export const databaseHandlers = [
  http.get('/api/semantic/database/getDatabaseList', () =>
    HttpResponse.json(envelope(rows)),
  ),
  http.get('/api/semantic/database/:id', ({ params }) => {
    const raw = String(params.id);
    // MSW 按 FIFO 匹配,这里必须排除 getDatabaseParameters 等非数字路径再落入后面的 GET handler
    if (!/^\d+$/.test(raw)) {
      return undefined;
    }
    return HttpResponse.json(envelope(databaseDetailFixture(Number(raw))));
  }),
  http.get('/api/semantic/database/getDatabaseParameters', () =>
    HttpResponse.json(envelope(databaseParametersFixture)),
  ),
  http.post('/api/semantic/database/testConnect', async ({ request }) => {
    const body = (await request.json()) as { name?: string };
    if (body.name === TEST_CONNECT_FAIL_NAME) {
      return HttpResponse.json(envelope(null, 500, '连接失败(fixture 模拟)'));
    }
    return HttpResponse.json(envelope(true));
  }),
  http.post('/api/semantic/database/createOrUpdateDatabase', async ({ request }) => {
    const body = (await request.json()) as { id?: number; name?: string; password?: string };
    if (body.id !== undefined && body.id !== null) {
      const index = rows.findIndex((row) => row.id === body.id);
      if (index >= 0 && body.name) {
        rows[index] = { ...rows[index], name: body.name, password: body.password ?? '' };
      }
      return HttpResponse.json(envelope(body));
    }
    const nextId = Math.max(...rows.map((row) => row.id ?? 0), 0) + 1;
    rows.push({ id: nextId, name: body.name ?? '', type: 'mysql', createdBy: 'admin', updatedAt: '2026-12-27T00:00:00', hasEditPermission: true, password: body.password ?? '' });
    return HttpResponse.json(envelope({ id: nextId, name: body.name ?? '' }));
  }),
  http.post('/api/semantic/database/executeSql', async ({ request }) => {
    const body = (await request.json()) as { sql?: string };
    if (body.sql && body.sql.toLowerCase().includes(SQL_FAIL_MARKER)) {
      return HttpResponse.json(envelope(null, 500, 'SQL 执行失败(fixture 模拟)'));
    }
    return HttpResponse.json(envelope(sqlResultFixture));
  }),
  http.delete('/api/semantic/database/:id', ({ params }) => {
    const id = Number(params.id);
    if (id === DELETE_FAIL_ID) {
      return HttpResponse.json(envelope(null, 500, '删除失败(fixture 模拟)'));
    }
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) {
      rows.splice(index, 1);
    }
    return HttpResponse.json(envelope(true));
  }),
  // 页面埋点会打遥测端点;单测里吞掉即可(遥测自身逻辑有专门测试)
  http.post('/api/telemetry/events', () => HttpResponse.json(envelope(null))),
];
