// 助理域 fixture(p3-1 §4 + p3-2 §4;vitest msw/node 与 e2e page.route 共用)。
// 红线:本域无密钥字段;场景模板 prompt 一律空串,自定义 prompt 一律占位短句(不采真实内容)。
// 权限覆盖:id 1=admins 含当前用户、id 2=当前用户是创建人(status 0)、id 3=无权(禁用启发式)、
// id 4=启发式通过但后端 403(AGENT_FORBIDDEN_ID)。p3-2:场景键换真实 UPPER_CASE
// (ChatAppManager 一致,任务包 p3-2 §0.b-1);P3-1 的小写键 fixture 随新建流程废弃,不保留。
import { AGENT_FORBIDDEN_ID } from '../features/agent/constants';
import type {
  Agent,
  AgentVersion,
  AgentVersionDiff,
  AgentVersionDetail,
  ChatMemory,
  DataSetTreeNode,
  ModelAppConfig,
  Organization,
  PluginOption,
  User,
  UserItem,
} from '../features/agent/api';

/** fixture 侧「当前登录用户」;getCurrentUser 与 agents 的 admins/createdBy 都围绕它设计。 */
export const CURRENT_USER_NAME = 'jack';

export const currentUserFixture: User = {
  id: 3,
  name: CURRENT_USER_NAME,
  displayName: 'Jack',
  isAdmin: 1,
  superAdmin: false,
};

/** 非 admin 用户 fixture(p3-2 签字点 3:qa 只读降级用例);e2e route 覆盖 getCurrentUser。 */
export const nonAdminUserFixture: User = {
  id: 9,
  name: 'guest',
  displayName: 'Guest',
  isAdmin: 0,
  superAdmin: false,
};

/** 场景模板(UPPER_CASE 键=ChatAppManager;覆盖主流水线四阶段+分支+旁路;prompt 全空串)。 */
export const modelAppListFixture: Record<string, ModelAppConfig> = {
  REWRITE_MULTI_TURN: { name: '多轮对话改写', description: '按需补全多轮对话上下文', enable: true, prompt: '' },
  QUERY_PLANNER: { name: '意图与问题规划', description: '识别查询意图、消歧追问并按需拆解', enable: true, prompt: '' },
  INTENT_ANALYSIS: { name: '意图与需求分析', description: '旧意图识别场景', enable: false, prompt: '' },
  QUERY_DECOMPOSE: { name: '多数据集问题拆解', description: '多数据集问题按需拆解', enable: false, prompt: '' },
  S2SQL_PARSER: { name: '语义SQL解析', description: '通过大模型做语义解析生成 S2SQL', enable: true, prompt: '' },
  S2SQL_CORRECTOR: { name: '语义SQL修正', description: '审查并修正语义 SQL', enable: false, prompt: '' },
  DATA_INTERPRETER: { name: '结果数据解读', description: '整理查询结果并生成回答', enable: true, prompt: '' },
  SMALL_TALK: { name: '闲聊与能力引导', description: '非数据查询与能力咨询分支', enable: true, prompt: '' },
  REWRITE_ERROR_MESSAGE: { name: '异常提示改写', description: '解析异常时的提示改写', enable: false, prompt: '' },
  MEMORY_REVIEW: { name: '记忆启用评估', description: '评估记忆内容是否启用', enable: false, prompt: '' },
};

/** 助理 1 的整包配置(p3-2:UPPER_CASE 键 + 一个占位自定义 prompt 供 dirty/diff 断言;
 * null=继承语义,与 openapi ChatApp 可选字段不重合,经 unknown 断言)。 */
const agent1ChatAppConfig = {
  S2SQL_PARSER: { name: '语义SQL解析', description: '通过大模型做语义解析生成 S2SQL', prompt: '测试占位提示词', enable: true, chatModelId: null, intercept: null, resultCorrectionEnabled: null, temperature: null, selfConsistencyNumber: null },
  DATA_INTERPRETER: { name: '结果数据解读', description: '整理查询结果并生成回答', prompt: '', enable: true, chatModelId: 1, intercept: null, resultCorrectionEnabled: null, temperature: null, selfConsistencyNumber: null },
  SMALL_TALK: { name: '闲聊与能力引导', description: '非数据查询与能力咨询分支', prompt: '', enable: true, chatModelId: 1, intercept: true, resultCorrectionEnabled: null, temperature: null, selfConsistencyNumber: null },
} as unknown as Agent['chatAppConfig'];

export const agentFixtures: Agent[] = [
  {
    id: 1,
    name: '数据分析师',
    description: '面向业务用户的数据问答与分析',
    status: 1,
    createdBy: 'admin',
    updatedBy: 'admin',
    admins: ['admin', CURRENT_USER_NAME],
    viewers: [],
    isOpen: 1,
    configVersion: 3,
    enableSearch: 1,
    enableFeedback: 0,
    examples: ['上月销售额是多少'],
    updatedAt: '2026-12-27T10:00:00',
    promptProfile: '',
    debugEnabled: false,
    chatAppConfig: agent1ChatAppConfig,
    visualConfig: { enableSimpleMode: false, showDebugInfo: true, promptProfile: '', categoryLabel: '经营分析' },
    memoryCount: 12,
    // p3-3:工具卡列表/未知类型只读透传(死类型 NL2SQL_RULE 历史脏数据,序列化剥离)与
    // 数据集/插件绑定全占位(红线:零真实 SQL/业务值)。
    toolConfig: JSON.stringify({
      tools: [
        { id: 'tool-ds-1', name: '销售数据问答', type: 'DATASET', dataSetIds: [11, 12], exampleQuestions: ['占位示例一', '占位示例二'] },
        { id: 'tool-pl-1', name: '占位插件A', type: 'PLUGIN', plugins: [7] },
        { id: 'tool-legacy-1', name: '旧版死类型工具', type: 'NL2SQL_RULE' },
      ],
    }),
  },
  {
    id: 2,
    name: '客服助手',
    description: '智能客服问答',
    status: 0,
    createdBy: CURRENT_USER_NAME,
    updatedBy: CURRENT_USER_NAME,
    admins: [CURRENT_USER_NAME],
    isOpen: 0,
    configVersion: 1,
    enableSearch: 0,
    enableFeedback: 0,
    examples: [],
    updatedAt: '2026-12-26T10:00:00',
    visualConfig: { categoryLabel: '客户服务' },
    memoryCount: 8,
  },
  {
    id: 3,
    name: '运维巡检助理',
    description: '定时巡检与告警解读',
    status: 1,
    createdBy: 'alice',
    updatedBy: 'alice',
    admins: ['alice'],
    isOpen: 1,
    configVersion: 2,
    enableSearch: 1,
    updatedAt: '2026-12-25T10:00:00',
    visualConfig: { categoryLabel: '运维数据' },
    memoryCount: 4,
  },
  {
    id: AGENT_FORBIDDEN_ID,
    name: '指标解读助手',
    description: '指标口径解读(403 注入桩)',
    status: 1,
    createdBy: 'admin',
    updatedBy: 'admin',
    admins: ['admin', CURRENT_USER_NAME],
    isOpen: 1,
    configVersion: 1,
    enableSearch: 1,
    updatedAt: '2026-12-24T10:00:00',
    visualConfig: { categoryLabel: '指标分析' },
    memoryCount: 5,
  },
];

const agent1Versions: AgentVersion[] = [
  { id: 101, agentId: 1, version: 1, status: 'active', remark: '初始版本', contentHash: 'hash-v1', createdBy: 'admin', createdAt: '2026-12-26T09:00:00', created: false },
  { id: 102, agentId: 1, version: 2, status: 'snapshot', remark: '模型B+SC3', contentHash: 'hash-v2', createdBy: 'admin', createdAt: '2026-12-27T09:30:00', created: false },
  { id: 103, agentId: 1, version: 3, status: 'snapshot', remark: '拆解实验', contentHash: 'hash-v3', createdBy: 'admin', createdAt: '2026-12-27T11:00:00', created: false },
];

const agent2Versions: AgentVersion[] = [
  { id: 201, agentId: 2, version: 1, status: 'active', remark: '初始版本', contentHash: 'hash-2v1', createdBy: CURRENT_USER_NAME, createdAt: '2026-12-26T10:00:00', created: false },
];

/** 版本列表有状态副本基准(handler 拷贝后维护)。 */
export const versionRowsFixture: AgentVersion[] = [...agent1Versions, ...agent2Versions];

/** versionDetail 快照(整包;prompt 全占位/空串,红线)。 */
const agent1SnapshotV1 = {
  promptProfile: '',
  toolConfig: '{"tools":[],"simpleMode":false,"debugMode":true}',
  chatAppConfig: {
    S2SQL_PARSER: { name: '语义SQL解析', prompt: '', enable: true },
    DATA_INTERPRETER: { name: '结果数据解读', prompt: '', enable: true },
  },
};

export const versionDetailFixture: Record<string, AgentVersionDetail> = {
  '1:1': {
    version: agent1Versions[0]!,
    snapshot: agent1SnapshotV1,
    diff: {},
  },
  '1:2': {
    version: agent1Versions[1]!,
    snapshot: {
      promptProfile: 'zh-cn',
      toolConfig: '{"tools":[],"simpleMode":false,"debugMode":true}',
      chatAppConfig: {
        S2SQL_PARSER: { name: '语义SQL解析', prompt: '测试占位提示词', enable: true },
        DATA_INTERPRETER: { name: '结果数据解读', prompt: '', enable: true, chatModelId: 1 },
      },
    },
    diff: {},
  },
  '1:3': {
    version: agent1Versions[2]!,
    snapshot: {
      promptProfile: '',
      toolConfig: '{"tools":[],"simpleMode":false,"debugMode":true}',
      chatAppConfig: {
        S2SQL_PARSER: { name: '语义SQL解析', prompt: '', enable: true },
        SMALL_TALK: { name: '闲聊与能力引导', prompt: '', enable: true },
      },
    },
    diff: {},
  },
  '2:1': {
    version: agent2Versions[0]!,
    snapshot: { promptProfile: '', toolConfig: '{"tools":[]}', chatAppConfig: {} },
    diff: {},
  },
};

/** 版本 diff 样例(v1→v2:S2SQL_PARSER prompt 空→占位 + promptProfile 跟随→zh-cn)。 */
export const versionDiffFixture: AgentVersionDiff = {
  agentId: 1,
  baseVersion: 1,
  targetVersion: 2,
  baseRemark: '初始版本',
  targetRemark: '模型B+SC3',
  hasChanges: true,
  promptProfileDiff: { before: '', after: 'zh-cn' },
  chatAppDiffs: {
    S2SQL_PARSER: {
      prompt: { before: '', after: '测试占位提示词' },
    },
  },
};

// ---------------------------------------------------------------------------
// p3-3 fixture:记忆/工具数据源/权限选择器(任务包 §4;内容字段全占位串,
// 红线:零真实 SQL/零业务数据值/零 prompt)。
// ---------------------------------------------------------------------------

/** 记忆行基准(agentId=1 七行覆盖三状态×两评估组合+分页余量;agentId=2 一行验隔离)。 */
export const memoryRowsFixture: ChatMemory[] = [
  { id: 501, agentId: 1, question: '占位问题一', dbSchema: '占位 schema(含字段: 占位字段A、占位字段B)', s2sql: 'SELECT 占位字段A FROM 占位表', llmReviewRet: 'POSITIVE', humanReviewRet: 'POSITIVE', status: 'ENABLED', createdBy: 'admin', updatedBy: 'admin', createdAt: '2026-12-20T09:00:00', updatedAt: '2026-12-21T09:00:00' },
  { id: 502, agentId: 1, question: '占位问题二', dbSchema: '占位 schema(含字段: 占位字段C)', s2sql: 'SELECT 占位字段C FROM 占位表', llmReviewRet: 'POSITIVE', humanReviewRet: 'NEGATIVE', humanReviewCmt: '占位不通过意见', status: 'PENDING', createdBy: 'admin', updatedBy: 'admin', createdAt: '2026-12-20T09:10:00', updatedAt: '2026-12-21T09:10:00' },
  { id: 503, agentId: 1, question: '占位问题三', dbSchema: '占位 schema(含字段: 占位字段D)', s2sql: 'SELECT 占位字段D FROM 占位表', llmReviewRet: 'NEGATIVE', llmReviewCmt: '占位评估意见', status: 'PENDING', createdBy: 'jack', updatedBy: 'jack', createdAt: '2026-12-20T09:20:00', updatedAt: '2026-12-21T09:20:00' },
  { id: 504, agentId: 1, question: '占位问题四', dbSchema: '占位 schema(含字段: 占位字段E)', s2sql: 'SELECT 占位字段E FROM 占位表', llmReviewRet: 'POSITIVE', humanReviewRet: 'POSITIVE', status: 'DISABLED', createdBy: 'admin', updatedBy: 'admin', createdAt: '2026-12-20T09:30:00', updatedAt: '2026-12-21T09:30:00' },
  { id: 505, agentId: 1, question: '占位问题五', dbSchema: '占位 schema(含字段: 占位字段F)', s2sql: 'SELECT 占位字段F FROM 占位表', llmReviewRet: 'NEGATIVE', llmReviewCmt: '占位评估意见', humanReviewRet: 'POSITIVE', status: 'ENABLED', createdBy: 'jack', updatedBy: 'jack', createdAt: '2026-12-20T09:40:00', updatedAt: '2026-12-21T09:40:00' },
  { id: 506, agentId: 1, question: '占位问题六', dbSchema: '占位 schema(含字段: 占位字段G)', s2sql: 'SELECT 占位字段G FROM 占位表', llmReviewRet: 'POSITIVE', humanReviewRet: 'POSITIVE', status: 'PENDING', createdBy: 'admin', updatedBy: 'admin', createdAt: '2026-12-20T09:50:00', updatedAt: '2026-12-21T09:50:00' },
  { id: 507, agentId: 1, question: '占位问题七', dbSchema: '占位 schema(含字段: 占位字段H)', s2sql: 'SELECT 占位字段H FROM 占位表', llmReviewRet: 'POSITIVE', humanReviewRet: 'POSITIVE', status: 'ENABLED', createdBy: 'admin', updatedBy: 'admin', createdAt: '2026-12-20T10:00:00', updatedAt: '2026-12-21T10:00:00' },
  { id: 508, agentId: 2, question: '占位问题他助理', dbSchema: '占位 schema(含字段: 占位字段I)', s2sql: 'SELECT 占位字段I FROM 占位表', llmReviewRet: 'POSITIVE', humanReviewRet: 'POSITIVE', status: 'PENDING', createdBy: 'admin', updatedBy: 'admin', createdAt: '2026-12-20T10:10:00', updatedAt: '2026-12-21T10:10:00' },
];

/** 数据集树(1 DOMAIN 2 DATASET + 第二主题域;「默认 -1」伪节点由 UI 置顶补齐)。 */
export const dataSetTreeFixture: DataSetTreeNode[] = [
  {
    id: 1,
    parentId: null,
    name: '主题域一',
    type: 'DOMAIN',
    children: [
      { id: 11, parentId: 1, name: '销售数据集', type: 'DATASET' },
      { id: 12, parentId: 1, name: '客服数据集', type: 'DATASET' },
    ],
  },
  {
    id: 2,
    parentId: null,
    name: '主题域二',
    type: 'DOMAIN',
    children: [{ id: 21, parentId: 2, name: '运营数据集', type: 'DATASET' }],
  },
];

/** 插件列表(工具编辑台 PLUGIN 单选;名称与 agent1.toolConfig 的 tool-pl-1 对齐)。 */
export const pluginListFixture: PluginOption[] = [
  { id: 7, name: '占位插件A' },
  { id: 8, name: '占位插件B' },
];

/** 人员列表(权限页签多选;displayName 与 CURRENT_USER_NAME=jack 对齐)。 */
export const userListFixture: UserItem[] = [
  { id: 1, name: 'admin', displayName: '管理员' },
  { id: 3, name: 'jack', displayName: 'Jack' },
  { id: 5, name: 'tom', displayName: 'Tom' },
];

/** 组织树(与 DefaultUserAdaptor 静态四节点同构:SuperSonic/Hr/Sales/Marketing)。 */
export const orgTreeFixture: Organization[] = [
  {
    id: 1,
    name: 'SuperSonic',
    fullName: 'SuperSonic',
    subOrganizations: [
      { id: 11, name: 'Hr', fullName: 'SuperSonic/Hr', subOrganizations: [] },
      { id: 12, name: 'Sales', fullName: 'SuperSonic/Sales', subOrganizations: [] },
      { id: 13, name: 'Marketing', fullName: 'SuperSonic/Marketing', subOrganizations: [] },
    ],
  },
];
