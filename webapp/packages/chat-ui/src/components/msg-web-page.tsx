// 网页插件嵌入（legacy WebPage 平移）：仅允许 http/https/相对路径，iframe 采用不透明源沙箱隔离
//（禁止 allow-same-origin，杜绝同源子帧读取宿主 localStorage 或摘除自身 sandbox 属性），
// 且 postMessage 仅接受来自本 iframe 的高度消息并做边界钳制。
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PluginResonseType } from '../types';

const MIN_IFRAME_HEIGHT = 100;
const MAX_IFRAME_HEIGHT = 4000;

function isSafeWebPageUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//')) {
    return false;
  }
  try {
    const parsed = new URL(trimmed, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function MsgWebPage({ response }: { response: PluginResonseType | string }) {
  const [height, setHeight] = useState(400);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const webPage = typeof response === 'object' && response ? response.webPage : undefined;
  const src = useMemo(() => {
    if (!webPage?.url || !isSafeWebPageUrl(webPage.url)) {
      return '';
    }
    const params = new URLSearchParams();
    Object.entries(webPage.valueParams || {}).forEach(([key, value]) => {
      params.append(key, String(value));
    });
    const query = params.toString();
    return query ? `${webPage.url}${webPage.url.includes('?') ? '&' : '?'}${query}` : webPage.url;
  }, [webPage]);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) {
        return;
      }
      if (
        event.data &&
        typeof event.data === 'object' &&
        event.data.type === 'iframeHeight' &&
        typeof event.data.height === 'number' &&
        Number.isFinite(event.data.height)
      ) {
        const clamped = Math.min(
          MAX_IFRAME_HEIGHT,
          Math.max(MIN_IFRAME_HEIGHT, Math.round(event.data.height)),
        );
        setHeight(clamped);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  if (!src) {
    return null;
  }
  return (
    <iframe
      ref={iframeRef}
      className="cu-web-page"
      data-testid="chat-web-page"
      src={src}
      sandbox="allow-scripts allow-forms allow-popups"
      title={typeof response === 'object' ? response.name : 'webPage'}
      style={{ height }}
    />
  );
}
