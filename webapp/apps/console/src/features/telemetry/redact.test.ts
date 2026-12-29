import { describe, expect, it } from 'vitest';
import { containsSensitive, REDACTED_MESSAGE } from './redact';

// 脱敏红线（telemetry-plan.md §3）：黑名单词大小写不敏感，命中即丢
describe('containsSensitive', () => {
  it.each([
    ['Invalid token supplied'],
    ['failed to fetch TOKEN from header'],
    ['password must not appear'],
    ['Wrong PASSWORD format'],
    ['client secret leaked'],
    ['SECRET_KEY missing'],
    ['Bearer eyJhbGciOiJIUzI1NiJ9 expired'],
    ['bearer'],
    ['prompt template too long'],
    ['PromptEngine error'],
    ['missing api_key in header'],
    ['invalid apiKey provided'],
    ['leaked sk-1234567890abcdef'],
    ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig'],
    ['connect failed: mysql://root:s3cr3t@10.0.0.1:3306/db'],
    ['jdbc:mysql://127.0.0.1:3306/s2?user=admin&pwd=123'],
  ])('drops "%s"', (text) => {
    expect(containsSensitive(text)).toBe(true);
  });

  it.each([
    ['Network failure'],
    ['Cannot read properties of undefined'],
    ['ChunkLoadError: loading chunk 3 failed'],
    [''], // 空串不算敏感
  ])('passes "%s"', (text) => {
    expect(containsSensitive(text)).toBe(false);
  });

  it('redacted placeholder carries no original content', () => {
    expect(REDACTED_MESSAGE).toBe('[telemetry:redacted]');
  });
});
