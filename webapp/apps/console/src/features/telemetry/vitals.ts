// Web Vitals 懒加载采集：dynamic import 让 web-vitals 落在独立异步 chunk，
// 不进首屏（telemetry-plan.md §2：vitals 采集不允许挤占 270KB 预算）。
import { reportVital } from './telemetry';

export async function initVitals(): Promise<void> {
  const { onCLS, onFCP, onINP, onLCP, onTTFB } = await import('web-vitals');
  const report = (metric: { name: string; value: number }): void =>
    reportVital(metric.name.toLowerCase(), metric.value);
  onCLS(report);
  onFCP(report);
  onINP(report);
  onLCP(report);
  onTTFB(report);
}
