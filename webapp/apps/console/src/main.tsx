import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { AppErrorBoundary } from './app/error-boundary';
import { AppProviders } from './app/providers';
import { router } from './app/router';
import { absorbTokenFromUrl } from './app/auth';
import { initTelemetry } from './features/telemetry/telemetry';
import { initVitals } from './features/telemetry/vitals';
import './styles/tokens.css';
import './styles/global.css';

// 遥测先于渲染安装（telemetry-plan.md §2：登录页报错也要上报，越早越好）
initTelemetry();
// vitals 懒加载不阻塞首屏（web-vitals 在独立异步 chunk）
void initVitals();

absorbTokenFromUrl();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProviders>
      <AppErrorBoundary>
        <RouterProvider router={router} />
      </AppErrorBoundary>
    </AppProviders>
  </StrictMode>,
);
