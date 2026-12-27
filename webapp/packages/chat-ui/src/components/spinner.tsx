// 轻量 spinner（替代 antd Spin；零 antd 约束，见 package.json 注记）。
export function Spinner({ label }: { label?: string }) {
  return <span className="cu-spinner" role="status" aria-label={label ?? '加载中'} />;
}
