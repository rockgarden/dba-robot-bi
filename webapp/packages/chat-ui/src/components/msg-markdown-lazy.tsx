// Markdown 懒容器：react-markdown 链拆 chat-markdown 懒 chunk（任务包 §4）。
// 注意：fallback 不能引 ./spinner——spinner 属 chat-ui 块，会形成 chat-ui→chat-markdown→chat-ui
// 循环 chunk 警告（P6-2 勘误），此处内联纯文本占位。
import { lazy, Suspense } from 'react';

const MsgMarkDown = lazy(() => import('./msg-markdown'));

export function MsgMarkDownLazy({ textResult }: { textResult: string }) {
  return (
    <Suspense fallback={<div className="cu-chart-loading">加载中…</div>}>
      <MsgMarkDown textResult={textResult} />
    </Suspense>
  );
}
