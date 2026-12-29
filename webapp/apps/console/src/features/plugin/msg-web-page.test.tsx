import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MsgWebPage, type PluginResonseType } from '@supersonic/chat-ui';

afterEach(cleanup);

function makeResponse(
  url: string,
  valueParams: Record<string, string> = {},
): PluginResonseType {
  return {
    name: 'report',
    description: '',
    pluginId: 1,
    pluginType: 'WEB_PAGE',
    webPage: {
      url,
      paramOptions: [],
      params: [],
      valueParams,
    },
  };
}

describe('MsgWebPage 安全沙箱与高度消息校验', () => {
  it('拦截 javascript:/data:/协议相对 URL', () => {
    const { rerender } = render(<MsgWebPage response={makeResponse('javascript:alert(1)')} />);
    expect(screen.queryByTestId('chat-web-page')).not.toBeInTheDocument();

    rerender(<MsgWebPage response={makeResponse('data:text/html,<script>1</script>')} />);
    expect(screen.queryByTestId('chat-web-page')).not.toBeInTheDocument();

    rerender(<MsgWebPage response={makeResponse('//evil.example.test/x')} />);
    expect(screen.queryByTestId('chat-web-page')).not.toBeInTheDocument();
  });

  it('使用不含 allow-same-origin 的不透明源沙箱，且仅接受同源 contentWindow 的钳制高度', () => {
    render(
      <MsgWebPage
        response={makeResponse('https://report.example.test/embed', { dept: 'sales' })}
      />,
    );

    const iframe = screen.getByTestId('chat-web-page') as HTMLIFrameElement;
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-popups');
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe.getAttribute('src')).toBe('https://report.example.test/embed?dept=sales');

    // 伪造来源(source !== iframe.contentWindow)的消息被忽略
    fireEvent(
      window,
      new MessageEvent('message', {
        data: { type: 'iframeHeight', height: 900 },
        source: window,
      }),
    );
    expect(iframe.style.height).toBe('400px');

    // 来自本 iframe contentWindow 的超界高度被钳制到 [100, 4000]
    fireEvent(
      window,
      new MessageEvent('message', {
        data: { type: 'iframeHeight', height: 99999 },
        source: iframe.contentWindow,
      }),
    );
    expect(iframe.style.height).toBe('4000px');
  });
});
