// 网页插件嵌入（legacy WebPage 平移）：webPage.url + valueParams 拼 query，iframe 高度随 postMessage 上报。
import { useEffect, useMemo, useState } from 'react';
import type { PluginResonseType } from '../types';

export function MsgWebPage({ response }: { response: PluginResonseType | string }) {
  const [height, setHeight] = useState(400);
  const webPage = typeof response === 'object' && response ? response.webPage : undefined;
  const src = useMemo(() => {
    if (!webPage?.url) {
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
      if (event.data?.type === 'iframeHeight' && typeof event.data.height === 'number') {
        setHeight(event.data.height);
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
      className="cu-web-page"
      data-testid="chat-web-page"
      src={src}
      title={typeof response === 'object' ? response.name : 'webPage'}
      style={{ height }}
    />
  );
}
