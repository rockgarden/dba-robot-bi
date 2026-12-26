// MSW 请求处理器（切片 p2-1 §4；vitest 用 msw/node，e2e 用 page.route 复用同一 fixture）。
import { http, HttpResponse } from 'msw';
import { databaseFixtures, DELETE_FAIL_ID } from './database-fixtures';

const envelope = (data: unknown, code = 200, msg = 'success') => ({
  code,
  msg,
  data,
  timestamp: 0,
  traceId: 'mock',
});

/** 可在单测中叠加的默认处理器；失败分支用 DELETE_FAIL_ID 触发。 */
export const databaseHandlers = [
  http.get('/api/semantic/database/getDatabaseList', () =>
    HttpResponse.json(envelope(databaseFixtures)),
  ),
  http.delete('/api/semantic/database/:id', ({ params }) => {
    if (Number(params.id) === DELETE_FAIL_ID) {
      return HttpResponse.json(envelope(null, 500, '删除失败（fixture 模拟）'));
    }
    return HttpResponse.json(envelope(true));
  }),
  // 页面埋点会打遥测端点；单测里吞掉即可（遥测自身逻辑有专门测试）
  http.post('/api/telemetry/events', () => HttpResponse.json(envelope(null))),
];
