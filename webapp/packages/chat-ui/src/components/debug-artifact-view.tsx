// trace artifact 六类呈现（P6-3，等价平移 chat-sdk TraceArtifactView；
// 零 antd 手写 cu-dbg-*。偏差：sql-formatter 不迁——SQL 原文展示+复制，
// legacy 失败兜底同为原文，格式化仅为可读性增强，零新依赖红线精神）。
import { useState } from 'react';
import type { TraceArtifactType } from '../types';

function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = (text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      })
      .catch(() => undefined);
  };
  return { copied, copy };
}

function CopyBtn({ text }: { text: string }) {
  const { copied, copy } = useCopy();
  return (
    <button type="button" className="cu-dbg-copy-btn" onClick={() => copy(text)}>
      {copied ? '已复制' : '复制'}
    </button>
  );
}

function CollapsibleBlock({
  label,
  content,
  defaultOpen = false,
}: {
  label: string;
  content: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="cu-dbg-subblock">
      <div className="cu-dbg-subblock-header" onClick={() => setOpen(!open)}>
        <span>
          {open ? '▾' : '▸'} {label}（{content.length} 字符）
        </span>
        <span onClick={(e) => e.stopPropagation()}>
          <CopyBtn text={content} />
        </span>
      </div>
      {open && <pre className="cu-dbg-pre">{content}</pre>}
    </div>
  );
}

type LlmIoData = { request?: unknown; response?: unknown; promptMeta?: unknown };
type SqlDiffData = { before?: unknown; after?: unknown };

const asText = (v: unknown): string => (v == null ? '' : String(v));

const TraceArtifactView = ({
  artifact,
  suppressTestId,
}: {
  artifact: TraceArtifactType;
  suppressTestId?: boolean;
}) => {
  const { title, type, data } = artifact;
  if (data == null) {
    return null;
  }
  const tid = (id: string) => (suppressTestId ? undefined : id);

  if (type === 'sql' && typeof data === 'string') {
    return (
      <div className="cu-dbg-artifact" data-testid={tid('cu-dbg-artifact-sql')}>
        <div className="cu-dbg-artifact-header">
          <span>{title}</span>
          <CopyBtn text={data} />
        </div>
        <pre className="cu-dbg-pre cu-dbg-sql-pre">{data}</pre>
      </div>
    );
  }

  if (type === 'sql_diff' && typeof data === 'object') {
    const diff = data as SqlDiffData;
    const before = asText(diff.before);
    const after = asText(diff.after);
    return (
      <div className="cu-dbg-artifact" data-testid={tid('cu-dbg-artifact-sql-diff')}>
        <div className="cu-dbg-artifact-header">
          <span>{title}</span>
        </div>
        <div className="cu-dbg-diff-grid">
          <div>
            <div className="cu-dbg-diff-label">
              <span className="cu-dbg-tag cu-dbg-tag-default">修正前</span>
              <CopyBtn text={before} />
            </div>
            <pre className="cu-dbg-pre cu-dbg-sql-pre">{before}</pre>
          </div>
          <div>
            <div className="cu-dbg-diff-label">
              <span className="cu-dbg-tag cu-dbg-tag-info">修正后</span>
              <CopyBtn text={after} />
            </div>
            <pre className="cu-dbg-pre cu-dbg-sql-pre">{after}</pre>
          </div>
        </div>
      </div>
    );
  }

  if (type === 'llm_io' && typeof data === 'object') {
    const io = data as LlmIoData;
    const reqText = asText(io.request);
    const respText = asText(io.response);
    return (
      <div className="cu-dbg-artifact" data-testid={tid('cu-dbg-artifact-llm-io')}>
        <div className="cu-dbg-artifact-header">
          <span>{title}</span>
          {io.promptMeta != null && (
            <span className="cu-dbg-tag cu-dbg-tag-purple">{String(io.promptMeta)}</span>
          )}
        </div>
        {reqText && <CollapsibleBlock label="Prompt 输入" content={reqText} />}
        {respText && <CollapsibleBlock label="模型输出" content={respText} defaultOpen />}
      </div>
    );
  }

  if (type === 'kv' && typeof data === 'object') {
    return (
      <div className="cu-dbg-artifact" data-testid={tid('cu-dbg-artifact-kv')}>
        <div className="cu-dbg-artifact-header">{title}</div>
        <div className="cu-dbg-kv-list">
          {Object.entries(data as Record<string, unknown>).map(([k, v]) => (
            <div className="cu-dbg-kv-row" key={k}>
              <span className="cu-dbg-kv-key">{k}</span>
              <span className="cu-dbg-kv-val">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  return (
    <div className="cu-dbg-artifact" data-testid={tid('cu-dbg-artifact-text')}>
      <div className="cu-dbg-artifact-header">
        <span>{title}</span>
        <CopyBtn text={text} />
      </div>
      <pre className="cu-dbg-pre">{text}</pre>
    </div>
  );
};

export default TraceArtifactView;
