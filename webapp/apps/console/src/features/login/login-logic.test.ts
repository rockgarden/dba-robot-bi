// 登录页纯逻辑用例(切片 p5-3;校验/登录体/redirect 清洗,legacy Login/index.tsx 对齐)。
import { describe, expect, it } from 'vitest';
import { buildLoginBody, sanitizeRedirect, validateLoginForm } from './login-logic';

describe('validateLoginForm', () => {
  it('空名/空密码报对应 i18n key', () => {
    const errors = validateLoginForm({ name: '', password: '' });
    expect(errors.name).toBe('login.name.required');
    expect(errors.password).toBe('login.password.required');
  });

  it('纯空格用户名视为空(legacy required 语义)', () => {
    expect(validateLoginForm({ name: '   ', password: 'x' }).name).toBe('login.name.required');
  });

  it('合法输入返回空串(通过)', () => {
    const errors = validateLoginForm({ name: ' admin ', password: '123456' });
    expect(errors.name).toBe('');
    expect(errors.password).toBe('');
  });
});

describe('buildLoginBody', () => {
  it('name trim,密码原样透传(密文由调用方生成)', () => {
    expect(buildLoginBody(' admin ', '密文占位')).toEqual({ name: 'admin', password: '密文占位' });
  });
});

describe('sanitizeRedirect', () => {
  it('缺省回退 /model', () => {
    expect(sanitizeRedirect(null)).toBe('/model');
    expect(sanitizeRedirect('')).toBe('/model');
  });

  it('站内路径原样保留', () => {
    expect(sanitizeRedirect('/model?tab=x')).toBe('/model?tab=x');
  });

  it('拒绝外链、协议相对路径与 /login 自环', () => {
    expect(sanitizeRedirect('https://evil.example/path')).toBe('/model');
    expect(sanitizeRedirect('//evil.example/path')).toBe('/model');
    expect(sanitizeRedirect('model')).toBe('/model');
    expect(sanitizeRedirect('/login')).toBe('/model');
    expect(sanitizeRedirect('/login?redirect=x')).toBe('/model');
    expect(sanitizeRedirect('/login/next')).toBe('/model');
  });
});
