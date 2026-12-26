// 脱敏黑名单（telemetry-plan.md §3 红线：prompt/密钥/token 值不采集）。
// 命中黑名单的自由文本（错误消息/堆栈）整条丢弃，只上报一条脱敏计数——
// 让运维能看到「有东西被丢了」而不是把敏感值写进日志。
export const REDACTED_MESSAGE = '[telemetry:redacted]';

const SENSITIVE_PATTERN = /token|password|secret|bearer|prompt/i;

/** 自由文本是否命中脱敏黑名单（大小写不敏感）。 */
export function containsSensitive(text: string): boolean {
  return SENSITIVE_PATTERN.test(text);
}
