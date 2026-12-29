// /chat 三入口共用页（P6-1，功能对照表 #1；签字点 4：同组件零路由级分支）——
// 壳内 /chat（legacy Umi 布局内）、/chat/mobile 与 /chat/external（legacy layout:false 全屏独立页）。
// 外链形态经 auth.absorbTokenFromUrl 回收 URL token（SUPERSONIC_TOKEN 查询参数）。
// agentId 深链：Chat 内部负责 localStorage AGENT_ID 与 history.replaceState（chat-sdk 同款）。
import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Chat } from '@supersonic/chat-ui';
import { absorbTokenFromUrl, getToken } from '../app/auth';
import { getCurrentUser } from '../shared/api/auth-api';

export default function ChatPage({ standalone = false }: { standalone?: boolean }) {
  const location = useLocation();
  const [params] = useSearchParams();
  const agentId = params.get('agentId');

  useEffect(() => {
    if (standalone) {
      absorbTokenFromUrl();
    }
  }, [standalone]);

  const userQuery = useQuery({
    queryKey: ['agent', 'currentUser'],
    queryFn: getCurrentUser,
  });
  const isDeveloper = Boolean(userQuery.data?.superAdmin || userQuery.data?.isAdmin === 1);
  const forceMobile = location.pathname.endsWith('/chat/mobile');

  return (
    <div className={standalone ? 's2-chat-page s2-chat-page-standalone' : 's2-chat-page'}>
      <Chat
        token={getToken() ?? ''}
        initialAgentId={agentId ? +agentId : undefined}
        isDeveloper={isDeveloper}
        forceMobile={forceMobile}
      />
    </div>
  );
}
