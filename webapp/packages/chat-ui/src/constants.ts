// chat-ui 常量：自 chat-sdk Chat/constants.ts + common/constants.ts 按需平移。
// 死端点常量（HOLDER_TAG 等）不迁（签字点 5）。
import { BizStatusEnum, MessageTypeEnum, ParseStateEnum } from './types';

export { BizStatusEnum, MessageTypeEnum, ParseStateEnum };

export const SEMANTIC_TYPE_MAP = {
  MODEL: '数据模型',
  DIMENSION: '维度',
  METRIC: '指标',
  VALUE: '维度值',
  TERM: '术语',
} as const;

export const DEFAULT_CONVERSATION_NAME = '新问答对话';

export const PLACE_HOLDER = '请输入您的问题，或输入“/”切换助理';

export const SIMPLE_PLACE_HOLDER = '请输入您的问题';

export const AGENT_LIST_MSG_TYPE = MessageTypeEnum.AGENT_LIST;

// chat-sdk common/constants.ts 同源文案
export const PARSE_ERROR_TIP = '问题解析失败，请更换问法或稍后再试';
export const SEARCH_EXCEPTION_TIP = '查询失败，请稍后重试';
export const NO_SUPPORT_CHART_TYPE = '该图表类型暂不支持，请在右侧「设置」切换图表';

// 伪流式轮询（ChatItem 同源）：500ms 一次，最多 120 次（60s）
export const SUMMARY_POLL_INTERVAL_MS = 500;
export const SUMMARY_POLL_MAX_ATTEMPTS = 120;

// 历史消息分页：Chat.updateHistoryMsg 每页 3 条（legacy 同源，翻页靠滚动触发）
export const HISTORY_PAGE_SIZE = 3;

// 会话列表截断：Conversation.updateData slice(0, 200)
export const CONVERSATION_LIST_LIMIT = 200;

// 输入联想防抖（ChatFooter debounce 200ms）
export const SEARCH_DEBOUNCE_MS = 200;

// 助理栏头像色板（AGENT_ICONS iconfont 不可移植，改用色块+首字；色值取 token 索引）
export const AGENT_AVATAR_HUES = [212, 174, 26, 156, 6, 262, 190, 96, 336, 42, 232];

// ---- P6-2 渲染器 ----

// 消息内容形态（legacy MsgContentTypeEnum 同名同值）
export enum MsgContentTypeEnum {
  TEXT = 'TEXT',
  METRIC_CARD = 'METRIC_CARD',
  TABLE = 'TABLE',
  METRIC_TREND = 'METRIC_TREND',
  METRIC_BAR = 'METRIC_BAR',
  METRIC_PIE = 'METRIC_PIE',
  MARKDOWN = 'MARKDOWN',
}

// 日期聚合切换项（legacy DATE_TYPES：period → 选项组）
export const DATE_TYPES: Record<string, Array<{ label: string; value: number }>> = {
  DAY: [
    { label: '日', value: 1 },
    { label: '周', value: 2 },
    { label: '月', value: 3 },
    { label: '年', value: 4 },
  ],
  WEEK: [
    { label: '周', value: 2 },
    { label: '月', value: 3 },
    { label: '年', value: 4 },
  ],
  MONTH: [
    { label: '月', value: 3 },
    { label: '年', value: 4 },
  ],
};

// 图表色板（ts 常量，stylelint 禁 hex 只约束 css 文件）
export const CHART_COLOR_SCALE = ['#446dff', '#2ec5c5', '#f7b500', '#ff7d4d', '#b37feb', '#5ad8a6'];
