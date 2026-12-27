// 登录页纯逻辑(切片 p5-3;legacy Login/index.tsx handleLogin/loginDone 语义)。
// 密文由调用方经 shell/crypto.ts encryptLoginPassword 生成(与 legacy encryptPassword 同款 ECB)。
import type { MessageKey } from '../../shared/i18n';

/** 必填校验(legacy Form rules required;返回 i18n key,空串即通过)。 */
export function validateLoginForm(values: {
  name: string;
  password: string;
}): { name: MessageKey | ''; password: MessageKey | '' } {
  return {
    name: values.name.trim() ? '' : 'login.name.required',
    password: values.password ? '' : 'login.password.required',
  };
}

/** 登录体:name trim + password 密文原样(legacy handleLogin spread content)。 */
export function buildLoginBody(name: string, encryptedPassword: string): {
  name: string;
  password: string;
} {
  return { name: name.trim(), password: encryptedPassword };
}

/**
 * redirect 参数清洗:只接受站内路径(单个 / 开头,拒绝 //、外链与 /login 自环);
 * 非法或缺省回退 /model(legacy history.push('/') → 壳 index 重定向语义)。
 * client.ts 改向时已剥 /webapp basename,此处只做防御性校验。
 */
export function sanitizeRedirect(raw: string | null): string {
  if (!raw) {
    return '/model';
  }
  if (!raw.startsWith('/') || raw.startsWith('//')) {
    return '/model';
  }
  if (raw === '/login' || raw.startsWith('/login?') || raw.startsWith('/login/')) {
    return '/model';
  }
  return raw;
}
