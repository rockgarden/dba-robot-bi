// 脱敏黑名单（telemetry-plan.md §3 红线：prompt/密钥/token 值不采集）。
// 命中黑名单的自由文本（错误消息/堆栈）整条丢弃，只上报一条脱敏计数——
// 让运维能看到「有东西被丢了」而不是把敏感值写进日志。
export const REDACTED_MESSAGE = '[telemetry:redacted]';

const SENSITIVE_PATTERN =
  /token|password|secret|bearer|prompt|api[_-]?key|sk-[a-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+|[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@|jdbc:[^\s]*(?:user|pass|pwd)=/i;

const ACTION_KEY_PATTERN = /^[a-zA-Z0-9._-]{1,80}$/;
const SECRET_VALUE_PATTERN = /sk-[a-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+/i;

/** 自由文本是否命中脱敏黑名单（大小写不敏感）。 */
export function containsSensitive(text: string): boolean {
  return SENSITIVE_PATTERN.test(text);
}

/** 固定埋点事件名白名单形态（如 shell.token.create）：不含空格、赋值符号与真实密钥形态。 */
export function isSafeActionKey(name: string): boolean {
  return ACTION_KEY_PATTERN.test(name) && !SECRET_VALUE_PATTERN.test(name);
}
