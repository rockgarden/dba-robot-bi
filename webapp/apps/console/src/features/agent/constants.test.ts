// agent 常量叶子模块单测(切片 p3-3,签字用例 3 前半:记忆徽标映射)。
import { describe, expect, it } from 'vitest';
import {
  MEMORY_REVIEW_NEGATIVE,
  MEMORY_REVIEW_POSITIVE,
  MEMORY_STATUS_DISABLED,
  MEMORY_STATUS_ENABLED,
  MEMORY_STATUS_LABEL_KEYS,
  MEMORY_STATUS_PENDING,
} from './constants';

describe('记忆徽标映射(签字用例 3 前半)', () => {
  it('三状态各有 i18n key 尾段(缺状态即缺徽标,不允许)', () => {
    expect(MEMORY_STATUS_LABEL_KEYS[MEMORY_STATUS_PENDING]).toBe('pending');
    expect(MEMORY_STATUS_LABEL_KEYS[MEMORY_STATUS_ENABLED]).toBe('enabled');
    expect(MEMORY_STATUS_LABEL_KEYS[MEMORY_STATUS_DISABLED]).toBe('disabled');
    expect(Object.keys(MEMORY_STATUS_LABEL_KEYS).sort()).toEqual(['DISABLED', 'ENABLED', 'PENDING']);
  });

  it('评估结果枚举两键(POSITIVE/NEGATIVE)', () => {
    expect([MEMORY_REVIEW_POSITIVE, MEMORY_REVIEW_NEGATIVE].sort()).toEqual(['NEGATIVE', 'POSITIVE']);
  });
});
