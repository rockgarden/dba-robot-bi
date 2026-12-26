/** SQL/提示词编辑器的统一组件契约（P0 编辑器选型 spike，ADR-0003）。 */
export interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  /** 编辑区高度（CSS 值），默认 240px */
  height?: string;
}
