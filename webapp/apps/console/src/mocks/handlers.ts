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
import {
  DELETE_FAIL_ID as LLM_DELETE_FAIL_ID,
  llmDebugFixture,
  llmFixtures,
  llmParametersFixture,
  llmUsagesFixture,
  TEST_CONN_FAIL_NAME,
} from './llm-fixtures';
import {
  agentFixtures,
  CURRENT_USER_NAME,
  currentUserFixture,
  dataSetTreeFixture,
  memoryRowsFixture,
  modelAppListFixture,
  orgTreeFixture,
  pluginListFixture,
  userListFixture,
  versionDetailFixture,
  versionDiffFixture,
  versionRowsFixture,
} from './agent-fixtures';
import { AGENT_FORBIDDEN_ID } from '../features/agent/constants';
import type { Agent, AgentVersion, ChatMemory } from '../features/agent/api';
import type { ChatModel } from '../features/llm/api';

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

/** 有状态副本:大模型连接(p2-3;同 database rows 模式)。 */
const llmRows = llmFixtures.map((row) => ({ ...row })) as ChatModel[];

/** 大模型连接处理器(p2-3 §4):列表源=GET /json(后端 maskApiKey 后形态)。 */
export const llmHandlers = [
  http.get('/api/chat/model/json', () => HttpResponse.json(envelope(llmRows))),
  http.put('/api/chat/model/json', async ({ request }) => {
    const body = (await request.json()) as { models?: ChatModel[]; deleteIds?: number[] };
    for (const id of body.deleteIds ?? []) {
      const index = llmRows.findIndex((row) => row.id === id);
      if (index >= 0) {
        llmRows.splice(index, 1);
      }
    }
    for (const model of body.models ?? []) {
      const index = llmRows.findIndex((row) => row.id === model.id);
      if (index >= 0) {
        llmRows[index] = { ...llmRows[index], ...model };
      } else {
        const nextId = Math.max(...llmRows.map((row) => row.id ?? 0), 0) + 1;
        llmRows.push({ ...model, id: nextId });
      }
    }
    return HttpResponse.json(envelope(llmRows));
  }),
  http.post('/api/chat/model/testConnection', async ({ request }) => {
    const body = (await request.json()) as { modelName?: string };
    if (body.modelName === TEST_CONN_FAIL_NAME) {
      return HttpResponse.json(envelope(null, 500, '连接失败(fixture 模拟)'));
    }
    return HttpResponse.json(envelope(true));
  }),
  http.post('/api/chat/model/debugConnection', async ({ request }) => {
    const body = (await request.json()) as { prompt?: string };
    return HttpResponse.json(envelope(llmDebugFixture(body.prompt)));
  }),
  http.get('/api/chat/model/getModelParameters', () =>
    HttpResponse.json(envelope(llmParametersFixture)),
  ),
  http.get('/api/chat/model/usages', () => HttpResponse.json(envelope(llmUsagesFixture))),
  http.post('/api/chat/model', async ({ request }) => {
    const body = (await request.json()) as ChatModel;
    const nextId = Math.max(...llmRows.map((row) => row.id ?? 0), 0) + 1;
    llmRows.push({ ...body, id: nextId });
    return HttpResponse.json(envelope({ ...body, id: nextId }));
  }),
  http.put('/api/chat/model', async ({ request }) => {
    const body = (await request.json()) as ChatModel;
    const index = llmRows.findIndex((row) => row.id === body.id);
    if (index >= 0) {
      llmRows[index] = { ...llmRows[index], ...body };
    }
    return HttpResponse.json(envelope(body));
  }),
  http.delete('/api/chat/model/:id', ({ params }) => {
    const id = Number(params.id);
    if (id === LLM_DELETE_FAIL_ID) {
      return HttpResponse.json(envelope(null, 500, '删除失败(fixture 模拟)'));
    }
    const index = llmRows.findIndex((row) => row.id === id);
    if (index >= 0) {
      llmRows.splice(index, 1);
    }
    return HttpResponse.json(envelope(true));
  }),
];

/** 有状态副本:助理(p3-1;同 database/llm rows 模式)。 */
const agentRows = agentFixtures.map((row) => ({ ...row })) as Agent[];

/** 有状态副本:版本(p3-2 §4;create 追加/activate 翻转 status)。 */
const versionRows = versionRowsFixture.map((row) => ({ ...row })) as AgentVersion[];

/** 测试辅助:重置版本副本(有状态副本跨用例残留,p3-1 教训;每变更型用例 beforeEach 调用)。 */
export function resetVersionRows(): void {
  versionRows.length = 0;
  versionRows.push(...(versionRowsFixture.map((row) => ({ ...row })) as AgentVersion[]));
}

/** 测试辅助:重置助理行副本(启停 PUT/删除 DELETE 会改写 agentRows;与 resetVersionRows 同约定)。 */
export function resetAgentRows(): void {
  agentRows.length = 0;
  agentRows.push(...(agentFixtures.map((row) => ({ ...row })) as Agent[]));
}

/** 有状态副本:记忆行(p3-3 §4;update/create/batchDelete 在副本上维护)。 */
const memoryRows = memoryRowsFixture.map((row) => ({ ...row })) as ChatMemory[];

/** 测试辅助:重置记忆副本(p3-3;与 resetVersionRows 同约定)。 */
export function resetMemoryRows(): void {
  memoryRows.length = 0;
  memoryRows.push(...(memoryRowsFixture.map((row) => ({ ...row })) as ChatMemory[]));
}

/** 助理处理器(p3-1 §4 + p3-2 §4):失败档=AGENT_FORBIDDEN_ID 的写路径 403(验兜底真实呈现);
 * 版本五接口同样对该 id 403(requireAdmin 语义,任务包 p3-2 §0.b-9)。 */
export const agentHandlers = [
  http.get('/api/chat/agent/getAgentList', () => HttpResponse.json(envelope(agentRows))),
  http.get('/api/auth/user/getCurrentUser', () => HttpResponse.json(envelope(currentUserFixture))),
  http.get('/api/chat/model/getModelAppList', () => HttpResponse.json(envelope(modelAppListFixture))),
  http.get('/api/chat/agent/versions', ({ request }) => {
    const agentId = Number(new URL(request.url).searchParams.get('agentId'));
    if (agentId === AGENT_FORBIDDEN_ID) {
      return HttpResponse.json(envelope(null, 403, '无操作权限(fixture 模拟)'));
    }
    return HttpResponse.json(envelope(versionRows.filter((row) => row.agentId === agentId)));
  }),
  http.get('/api/chat/agent/versionDetail', ({ request }) => {
    const params = new URL(request.url).searchParams;
    const key = `${params.get('agentId')}:${params.get('version')}`;
    const detail = versionDetailFixture[key];
    if (!detail) {
      return HttpResponse.json(envelope(null, 404, '版本不存在(fixture 模拟)'));
    }
    return HttpResponse.json(envelope(detail));
  }),
  http.get('/api/chat/agent/versions/diff', ({ request }) => {
    const params = new URL(request.url).searchParams;
    const base = Number(params.get('baseVersion'));
    const target = Number(params.get('targetVersion'));
    if (base === target) {
      return HttpResponse.json(
        envelope({ ...versionDiffFixture, hasChanges: false, chatAppDiffs: {}, promptProfileDiff: undefined }),
      );
    }
    return HttpResponse.json(envelope(versionDiffFixture));
  }),
  http.post('/api/chat/agent/versions', async ({ request }) => {
    const body = (await request.json()) as {
      agentId: number;
      promptProfile?: string;
      toolConfig?: string;
      chatAppConfig?: Record<string, unknown>;
      remark?: string;
      activate?: boolean;
    };
    if (body.agentId === AGENT_FORBIDDEN_ID) {
      return HttpResponse.json(envelope(null, 403, '无操作权限(fixture 模拟)'));
    }
    const nextVersion =
      Math.max(...versionRows.filter((row) => row.agentId === body.agentId).map((row) => row.version ?? 0), 0) + 1;
    if (body.activate) {
      for (const row of versionRows) {
        if (row.agentId === body.agentId && row.status === 'active') {
          row.status = 'snapshot';
        }
      }
    }
    const created: AgentVersion = {
      id: 900 + nextVersion,
      agentId: body.agentId,
      version: nextVersion,
      status: body.activate ? 'active' : 'snapshot',
      remark: body.remark,
      contentHash: `hash-${body.agentId}-v${nextVersion}`,
      createdBy: CURRENT_USER_NAME,
      createdAt: '2026-12-27T12:00:00',
      created: false,
    };
    versionRows.push(created);
    return HttpResponse.json(envelope(created));
  }),
  http.post('/api/chat/agent/versions/activate', ({ request }) => {
    const params = new URL(request.url).searchParams;
    const agentId = Number(params.get('agentId'));
    const version = Number(params.get('version'));
    if (agentId === AGENT_FORBIDDEN_ID) {
      return HttpResponse.json(envelope(null, 403, '无操作权限(fixture 模拟)'));
    }
    const target = versionRows.find((row) => row.agentId === agentId && row.version === version);
    if (!target) {
      return HttpResponse.json(envelope(null, 404, '版本不存在(fixture 模拟)'));
    }
    for (const row of versionRows) {
      if (row.agentId === agentId) {
        row.status = row.version === version ? 'active' : row.status === 'active' ? 'snapshot' : row.status;
      }
    }
    return HttpResponse.json(envelope(target));
  }),
  http.post('/api/chat/agent', async ({ request }) => {
    const body = (await request.json()) as Agent;
    const nextId = Math.max(...agentRows.map((row) => row.id ?? 0), 0) + 1;
    agentRows.push({
      ...body,
      id: nextId,
      status: 1,
      configVersion: 1,
      memoryCount: 0,
      createdBy: CURRENT_USER_NAME,
    });
    return HttpResponse.json(
      envelope({ ...body, id: nextId, status: 1, configVersion: 1, memoryCount: 0 }),
    );
  }),
  http.post('/api/chat/agent/updateNonVersionedFields', async ({ request }) => {
    const body = (await request.json()) as Partial<Agent>;
    if (body.id === AGENT_FORBIDDEN_ID) {
      return HttpResponse.json(envelope(null, 403, '无操作权限(fixture 模拟)'));
    }
    const index = agentRows.findIndex((row) => row.id === body.id);
    if (index >= 0) {
      const current = agentRows[index]!;
      const visualConfig = body.visualConfig
        ? {
            ...current.visualConfig,
            ...Object.fromEntries(
              Object.entries(body.visualConfig).filter(([, value]) => value !== null && value !== undefined),
            ),
            // VA-F28:分类标签空字符串表示显式清空；null/缺失表示不修改。
            ...(body.visualConfig.categoryLabel === ''
              ? { categoryLabel: undefined }
              : body.visualConfig.categoryLabel !== undefined &&
                  body.visualConfig.categoryLabel !== null
                ? { categoryLabel: body.visualConfig.categoryLabel.trim() }
                : {}),
          }
        : current.visualConfig;
      agentRows[index] = {
        ...current,
        ...Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null && value !== undefined)),
        visualConfig,
        // memoryCount 为后端只读派生字段，写入时忽略。
        memoryCount: current.memoryCount,
      };
    }
    return HttpResponse.json(envelope(true));
  }),
  http.delete('/api/chat/agent/:id', ({ params }) => {
    const id = Number(params.id);
    if (id === AGENT_FORBIDDEN_ID) {
      return HttpResponse.json(envelope(null, 403, '无操作权限(fixture 模拟)'));
    }
    const index = agentRows.findIndex((row) => row.id === id);
    if (index >= 0) {
      agentRows.splice(index, 1);
    }
    return HttpResponse.json(envelope(true));
  }),
  // ---- p3-3:工具三数据源 + 记忆四接口 + 权限两选择器(任务包 §2;记忆接口无 agent 级
  // 鉴权=后端现状,handler 如实不拦截) ----
  http.get('/api/chat/agent/getToolTypes', () =>
    HttpResponse.json(envelope({ DATASET: 'Text2SQL数据集', PLUGIN: '第三方插件' })),
  ),
  http.get('/api/chat/conf/getDomainDataSetTree', () => HttpResponse.json(envelope(dataSetTreeFixture))),
  http.post('/api/chat/plugin/query', () => HttpResponse.json(envelope(pluginListFixture))),
  http.post('/api/chat/memory/pageMemories', async ({ request }) => {
    const body = (await request.json()) as {
      current?: number;
      pageSize?: number;
      chatMemoryFilter?: {
        agentId?: number;
        question?: string;
        status?: string;
        llmReviewRet?: string;
        humanReviewRet?: string;
      };
    };
    const filter = body.chatMemoryFilter ?? {};
    const matched = memoryRows
      .filter((row) => (filter.agentId === undefined ? true : row.agentId === filter.agentId))
      .filter((row) => (filter.question ? (row.question ?? '').includes(filter.question) : true))
      .filter((row) => (filter.status ? row.status === filter.status : true))
      .filter((row) => (filter.llmReviewRet ? row.llmReviewRet === filter.llmReviewRet : true))
      .filter((row) => (filter.humanReviewRet ? row.humanReviewRet === filter.humanReviewRet : true))
      .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
    const current = body.current ?? 1;
    const pageSize = Math.min(body.pageSize ?? 10, 100);
    const start = (current - 1) * pageSize;
    return HttpResponse.json(
      envelope({
        list: matched.slice(start, start + pageSize),
        total: matched.length,
        pageNum: current,
        pageSize,
      }),
    );
  }),
  http.post('/api/chat/memory/updateMemory', async ({ request }) => {
    const body = (await request.json()) as Partial<ChatMemory>;
    if (!body.id) {
      return HttpResponse.json(envelope(null, 500, '缺少 id(fixture 模拟)'));
    }
    const index = memoryRows.findIndex((row) => row.id === body.id);
    if (index < 0) {
      return HttpResponse.json(envelope(null, 404, '记忆不存在(fixture 模拟)'));
    }
    // 部分更新语义:null/undefined 字段不动(契约 ChatMemoryUpdateReq,任务包 §0.b-4)
    memoryRows[index] = { ...memoryRows[index]!, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null && v !== undefined)) };
    return HttpResponse.json(envelope(memoryRows[index]));
  }),
  http.post('/api/chat/memory/batchDelete', async ({ request }) => {
    const body = (await request.json()) as { ids?: number[] };
    for (const id of body.ids ?? []) {
      const index = memoryRows.findIndex((row) => row.id === id);
      if (index >= 0) {
        memoryRows.splice(index, 1);
      }
    }
    return HttpResponse.json(envelope(true));
  }),
  http.post('/api/chat/memory/createMemory', async ({ request }) => {
    const body = (await request.json()) as {
      agentId: number;
      question: string;
      dbSchema: string;
      s2sql: string;
      status: string;
    };
    const nextId = Math.max(...memoryRows.map((row) => row.id ?? 0), 0) + 1;
    const created: ChatMemory = {
      ...body,
      id: nextId,
      // 后端硬置 humanReviewRet=POSITIVE(契约 ChatMemoryCreateReq,任务包 §0.b-4)
      humanReviewRet: 'POSITIVE',
      createdBy: CURRENT_USER_NAME,
      updatedBy: CURRENT_USER_NAME,
      createdAt: '2026-12-27T12:00:00',
      updatedAt: '2026-12-27T12:00:00',
    };
    memoryRows.push(created);
    return HttpResponse.json(envelope(created));
  }),
  http.get('/api/auth/user/getUserList', () => HttpResponse.json(envelope(userListFixture))),
  http.get('/api/auth/user/getOrganizationTree', () => HttpResponse.json(envelope(orgTreeFixture))),
  http.post('/api/telemetry/events', () => HttpResponse.json(envelope(null))),
];
