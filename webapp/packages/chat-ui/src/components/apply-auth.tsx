// 列级无权限标识（legacy ApplyAuth 平移）：表格单元格/图表内展示申请入口。
// legacy 点击跳权限申请页；console 无对应路由，收敛为只读标识（挂账 parity 表）。
export function ApplyAuth() {
  return (
    <span className="cu-apply-auth" title="暂无该字段的权限，请联系管理员申请">
      申请权限
    </span>
  );
}
