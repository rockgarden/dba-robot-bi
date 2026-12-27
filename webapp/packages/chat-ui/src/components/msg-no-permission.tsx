// 指标/维度无权限时的图表占位（legacy NoPermissionChart 平移）：
// metricColumn.authorized=false 时 Trend/Bar/Pie 渲染此占位而非空图。
import { ApplyAuth } from './apply-auth';

export function NoPermissionChart() {
  return (
    <div className="cu-no-permission" data-testid="chat-no-permission">
      <div className="cu-no-permission-title">您暂无该指标的权限</div>
      <ApplyAuth />
    </div>
  );
}
