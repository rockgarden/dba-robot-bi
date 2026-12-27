// CodeMirror 6 JSON 变体(切片 p2-3 JSON 批量编辑;与 codemirror-sql-editor 共享
// manualChunks 归并的 codemirror-sql-editor chunk,vite.config.ts 按 @codemirror 前缀
// 匹配,lang-json 亦落入该共享 chunk,不进首屏)。
// 受控初值仅挂载取一次(非受控)+ onChange 回传,与 SQL 壳同约定。
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import { linter } from '@codemirror/lint';
import { useEffect, useRef } from 'react';
import type { CodeEditorProps } from './types';

/** 容器限高 theme:.cm-editor 撑满外层 div(inline height),内容在 .cm-scroller 内滚动。
 * 缺省 CM6 按文档高度撑开会溢出容器、盖住下方元素(Playwright 命中测试被拦)。 */
const heightTheme = EditorView.theme({
  '&': { height: '100%' },
  '.cm-scroller': { overflow: 'auto' },
});

export default function CodemirrorJsonEditor({ value, onChange, height = '360px' }: CodeEditorProps) {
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
          heightTheme,
          json(),
          linter(jsonParseLinter()),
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
    // 初值仅挂载时取一次(非受控);value/onChange 经 ref 闭包稳定,不参与依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={containerRef} style={{ height, width: '100%' }} />;
}
