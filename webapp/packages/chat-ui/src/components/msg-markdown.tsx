// Markdown 渲染（legacy MarkDown 平移）：react-markdown + remark-gfm，链接新窗打开。
// legacy 链上的 rehype-highlight/highlight.js 不迁（体积：highlight.js 会顶爆 chat-markdown ≤40KB gzip 门禁，
// 且问答 textResult 以表格/文本为主，代码块极少——偏差记 parity 表 §10）。
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export default function MsgMarkDown({ textResult }: { textResult: string }) {
  return (
    <div className="cu-markdown" data-testid="chat-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: (props) => <a {...props} target="_blank" rel="noreferrer" />,
        }}
      >
        {textResult}
      </ReactMarkdown>
    </div>
  );
}
