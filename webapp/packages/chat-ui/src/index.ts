// chat-ui 导出面（签字点 2D：按两消费方裁剪——console 三路由 + P6-4 Copilot 浮窗）。
export { Chat, type ChatHandle, type ChatProps } from './chat';
export { MsgWebPage } from './components/msg-web-page';
export { setToken, getToken } from './http/token';
export { MessageTypeEnum, BizStatusEnum } from './constants';
export type {
  AgentType,
  ConversationDetailType,
  MessageItem,
  MsgDataType,
  PluginResonseType,
  SendMsgParamsType,
} from './types';
