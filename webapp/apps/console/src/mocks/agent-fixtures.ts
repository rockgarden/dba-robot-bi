// 助理域 fixture(切片 p3-1 §4;vitest msw/node 与 e2e page.route 共用)。
// 红线:本域无密钥字段;场景模板 prompt 一律空串(P3-1 不采集 prompt 内容)。
// 权限覆盖(任务包 §4):id 1=admins 含当前用户、id 2=当前用户是创建人(status 0 覆盖启用向切换)、
// id 3=当前用户无权(操作列禁用启发式)、id 4=启发式通过但后端 403(AGENT_FORBIDDEN_ID,验兜底真实呈现)。
import { AGENT_FORBIDDEN_ID } from '../features/agent/constants';
import type { Agent, ModelAppConfig, User } from '../features/agent/api';

/** fixture 侧「当前登录用户」;getCurrentUser 与 agents 的 admins/createdBy 都围绕它设计。 */
export const CURRENT_USER_NAME = 'jack';

export const currentUserFixture: User = {
  id: 3,
  name: CURRENT_USER_NAME,
  displayName: 'Jack',
  isAdmin: 1,
  superAdmin: false,
};

export const modelAppListFixture: Record<string, ModelAppConfig> = {
  smallTalk: { name: '闲聊问候', description: '通用问候与寒暄', enable: true, prompt: '' },
  dataInterpreter: { name: '数据解读', description: '数据结果解读', enable: true, prompt: '' },
};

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
  },
];
