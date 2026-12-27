// market-logic 纯逻辑单测(切片 p5-1;红线:fixture 全占位串零真实业务名)。
import { describe, expect, it } from 'vitest';
import type { MetricRow } from './api';
import {
  buildClassificationsBody,
  buildMarketDownloadBody,
  buildMarketQuery,
  hasAllPermissionOf,
  hasAdminResOf,
  parseMarketView,
} from './market-logic';

describe('buildMarketQuery', () => {
  it('isPublish:1 恒在(市场只看已发布)', () => {
    const body = buildMarketQuery({
      page: 1,
      pageSize: 20,
      filter: { keyword: '', sensitiveLevel: '', domainId: '', showFilter: '' },
    });
    expect(body.isPublish).toBe(1);
  });

  it('分页/keyword 进体;keyword trim 后空串不下发', () => {
    const body = buildMarketQuery({
      page: 3,
      pageSize: 20,
      filter: { keyword: '  占位  ', sensitiveLevel: '', domainId: '', showFilter: '' },
    });
    expect(body.current).toBe(3);
    expect(body.pageSize).toBe(20);
    expect(body.key).toBe('占位');
  });

  it('sensitiveLevel 空串不下发,数字透传', () => {
    const empty = buildMarketQuery({
      page: 1,
      pageSize: 20,
      filter: { keyword: '', sensitiveLevel: '', domainId: '', showFilter: '' },
    });
    expect('sensitiveLevel' in empty).toBe(false);
    const level = buildMarketQuery({
      page: 1,
      pageSize: 20,
      filter: { keyword: '', sensitiveLevel: 2, domainId: '', showFilter: '' },
    });
    expect(level.sensitiveLevel).toBe(2);
  });

  it('domainId 单选映射 domainIds:[d]', () => {
    const body = buildMarketQuery({
      page: 1,
      pageSize: 20,
      filter: { keyword: '', sensitiveLevel: '', domainId: 7, showFilter: '' },
    });
    expect(body.domainIds).toEqual([7]);
  });

  it('onlyShowMe→createdBy=当前用户名;无用户名不下发', () => {
    const withUser = buildMarketQuery({
      page: 1,
      pageSize: 20,
      filter: { keyword: '', sensitiveLevel: '', domainId: '', showFilter: 'onlyShowMe' },
      currentUserName: '占位人甲',
    });
    expect(withUser.createdBy).toBe('占位人甲');
    const noUser = buildMarketQuery({
      page: 1,
      pageSize: 20,
      filter: { keyword: '', sensitiveLevel: '', domainId: '', showFilter: 'onlyShowMe' },
    });
    expect('createdBy' in noUser).toBe(false);
  });

  it('hasCollect→布尔 true;showFilter 空不下发', () => {
    const collected = buildMarketQuery({
      page: 1,
      pageSize: 20,
      filter: { keyword: '', sensitiveLevel: '', domainId: '', showFilter: 'hasCollect' },
    });
    expect(collected.hasCollect).toBe(true);
    const all = buildMarketQuery({
      page: 1,
      pageSize: 20,
      filter: { keyword: '', sensitiveLevel: '', domainId: '', showFilter: '' },
    });
    expect('hasCollect' in all).toBe(false);
  });
});

describe('parseMarketView', () => {
  it('card 命中卡片视图;其余(含 null)回列表', () => {
    expect(parseMarketView('card')).toBe('card');
    expect(parseMarketView('table')).toBe('table');
    expect(parseMarketView(null)).toBe('table');
    expect(parseMarketView('bogus')).toBe('table');
  });
});

describe('权限门控', () => {
  const adminRow = { id: 1, hasAdminRes: true } as MetricRow;
  const plainRow = { id: 2, hasAdminRes: false } as MetricRow;

  it('hasAdminResOf 读行门控', () => {
    expect(hasAdminResOf(adminRow)).toBe(true);
    expect(hasAdminResOf(plainRow)).toBe(false);
  });

  it('勾选含非 hasAdminRes 行→hasAllPermission=false(legacy rowSelection)', () => {
    expect(hasAllPermissionOf([adminRow, adminRow])).toBe(true);
    expect(hasAllPermissionOf([adminRow, plainRow])).toBe(false);
    expect(hasAllPermissionOf([])).toBe(true);
  });
});

describe('批量下载/分类体', () => {
  it('下载体 BETWEEN+period 透传 DAY|MONTH', () => {
    expect(
      buildMarketDownloadBody([21, 22], '2026-12-21', '2026-12-27', 'DAY'),
    ).toEqual({
      metricIds: [21, 22],
      dateInfo: { dateMode: 'BETWEEN', startDate: '2026-12-21', endDate: '2026-12-27', period: 'DAY' },
    });
    expect(buildMarketDownloadBody([21], '2026-12-01', '2026-12-27', 'MONTH').dateInfo.period).toBe('MONTH');
  });

  it('分类体逗号拆分+去空(legacy MetricAddClass)', () => {
    expect(buildClassificationsBody([1, 2], ' 分类甲 ,分类乙,, ')).toEqual({
      ids: [1, 2],
      classifications: ['分类甲', '分类乙'],
    });
  });
});
