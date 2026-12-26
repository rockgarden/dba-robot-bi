import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportError } from '../features/telemetry/telemetry';
import { t } from '../shared/i18n';

// 渲染层错误兜底（telemetry-plan.md §2：ErrorBoundary 补获 window 兜底漏掉的渲染错误）。
// 挂在 RouterProvider 外层，捕获路由渲染抛出的同步错误。
// 兜底 UI 刻意不用 antd：崩溃可能正来自组件库本身，fallback 必须零依赖可用
//（这也保住 vendor-antd 的 size-limit 预算，P1-4 门禁实测拦下过 +3.96KB）。
export class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    reportError({
      message: error instanceof Error ? error.message : String(error),
      stack: info.componentStack ?? undefined,
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="app-error-fallback" role="alert">
          <p>{t('app.errorFallback.title')}</p>
          <button type="button" onClick={() => window.location.reload()}>
            {t('app.errorFallback.retry')}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
