import { sql } from '@codemirror/lang-sql';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import type { CodeEditorProps } from './types';

/**
 * CodeMirror 6 封装（P0 编辑器选型 spike，ADR-0003）：
 * 原生 ESM、按 extension 组合能力，无需第三方 React 包装器。
 * spike 范围只做非受控初值 + onChange 回传；受控同步在正式切片（P2）按需加。
 */
export default function CodemirrorSqlEditor({ value, onChange, height = '240px' }: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          sql(),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current?.(update.state.doc.toString());
            }
          }),
        ],
      }),
      parent: container,
    });
    return () => {
      view.destroy();
    };
    // 初值仅挂载时取一次（非受控）；value/onChange 经 ref 闭包稳定，不参与依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={containerRef} style={{ height, width: '100%' }} />;
}
