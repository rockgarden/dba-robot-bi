// /chat 三入口共用页（P6-1，功能对照表 #1；签字点 4：同组件零路由级分支）——
// 壳内 /chat（legacy Umi 布局内）、/chat/mobile 与 /chat/external（legacy layout:false 全屏独立页）。
// 外链形态经 auth.absorbTokenFromUrl 回收 URL token（SUPERSONIC_TOKEN 查询参数）。
// agentId 深链：Chat 内部负责 localStorage AGENT_ID 与 history.replaceState（chat-sdk 同款）。
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { Chat } from '@supersonic/chat-ui';
import { absorbTokenFromUrl, getToken } from '../app/auth';

export default function ChatPage({ standalone = false }: { standalone?: boolean }) {
  const [params] = useSearchParams();
  const agentId = params.get('agentId');

  useEffect(() => {
    if (standalone) {
      absorbTokenFromUrl();
    }
  }, [standalone]);

  return (
    <div className={standalone ? 's2-chat-page s2-chat-page-standalone' : 's2-chat-page'}>
      <Chat token={getToken() ?? ''} initialAgentId={agentId ? +agentId : undefined} isDeveloper />
    </div>
  );
}
