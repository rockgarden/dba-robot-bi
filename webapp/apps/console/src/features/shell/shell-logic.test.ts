// shell-logic 纯逻辑单测(切片 p5-2;红线:fixture 全占位串零真实业务名)。
import { describe, expect, it } from 'vitest';
import type { MyDataItem, UserItem } from './api';
import {
  SHELL_NAV_ITEMS,
  activeNavKey,
  buildExpireTime,
  buildUserSaveBody,
  filterMyData,
  groupMyData,
  isChatPagePath,
  isSamePassword,
  isSelf,
  isValidEmail,
  maskToken,
  validatePasswordRule,
} from './shell-logic';
import { encryptLoginPassword } from './crypto';

const user = (over: Partial<UserItem> = {}): UserItem => ({
  id: 1,
  name: '占位用户甲',
  ...over,
});

const data = (over: Partial<MyDataItem> = {}): MyDataItem => ({
  id: 1,
  name: '占位数据集甲',
  bizName: 'ds_placeholder_a',
  domainId: 11,
  authorized: true,
  adminPermission: false,
  ...over,
});

describe('activeNavKey', () => {
  it('精确命中', () => {
    expect(activeNavKey('/model')).toBe('model');
  });

  it('前缀匹配含段边界:/model/metric 归语义建模而非指标管理', () => {
    expect(activeNavKey('/model/metric')).toBe('model');
    expect(activeNavKey('/model/dataset/1/2')).toBe('model');
  });

  it('/metric 命中指标管理;未知前缀返回 null', () => {
    expect(activeNavKey('/metric/detail/9')).toBe('metric');
    expect(activeNavKey('/nomatch')).toBe(null);
  });

  it('导航七项:智能问答入口已移除(/chat 路由保留),system 项 P5-3 起放开', () => {
    expect(SHELL_NAV_ITEMS).toHaveLength(7);
    expect(SHELL_NAV_ITEMS.find((item) => item.key === 'system')?.enabled).toBe(true);
    expect(SHELL_NAV_ITEMS.find((item) => item.key === 'chat')).toBeUndefined();
  });
});

describe('isChatPagePath', () => {
  it('精确 /chat 与子路径命中', () => {
    expect(isChatPagePath('/chat')).toBe(true);
    expect(isChatPagePath('/chat/')).toBe(true);
  });

  it('段边界:查询串与其它路由不误伤(location.pathname 不含查询串)', () => {
    expect(isChatPagePath('/chat?agentId=3')).toBe(false);
    expect(isChatPagePath('/model')).toBe(false);
    expect(isChatPagePath('/chatbot')).toBe(false);
  });
});

describe('isSelf', () => {
  it('id 优先精确匹配', () => {
    expect(isSelf(user({ id: 1, name: '占位用户乙' }), { id: 1, name: '占位用户丙' })).toBe(true);
    expect(isSelf(user({ id: 1, name: '占位用户乙' }), { id: 2, name: '占位用户乙' })).toBe(false);
  });

  it('无 id 兜底用户名;用户名不等返回 false', () => {
    expect(isSelf(user({ id: 1, name: '占位用户乙' }), { name: '占位用户乙' })).toBe(true);
    expect(isSelf(user({ name: '占位用户乙' }), { name: '占位用户丙' })).toBe(false);
  });

  it('current 为 null 时恒 false', () => {
    expect(isSelf(user(), null)).toBe(false);
  });
});

describe('buildExpireTime', () => {
  it('过期日零点与 now 的毫秒差', () => {
    const now = new Date('2026-12-27T12:00:00');
    expect(buildExpireTime('2026-12-28', now)).toBe(12 * 3600_000);
  });

  it('过期日已过为负数如实下发', () => {
    const now = new Date('2026-12-27T12:00:00');
    expect(buildExpireTime('2026-12-26', now)).toBe(-36 * 3600_000);
  });
});

describe('validatePasswordRule', () => {
  it('6-10 字符通过', () => {
    expect(validatePasswordRule('123456')).toBe(null);
    expect(validatePasswordRule('1234567890')).toBe(null);
  });

  it('5/11 字符返回哨兵', () => {
    expect(validatePasswordRule('12345')).toBe('password.length');
    expect(validatePasswordRule('12345678901')).toBe('password.length');
  });
});

describe('isSamePassword', () => {
  it('一致且非空 true;不一致或空 false', () => {
    expect(isSamePassword('abc123', 'abc123')).toBe(true);
    expect(isSamePassword('abc123', 'abc124')).toBe(false);
    expect(isSamePassword('', '')).toBe(false);
  });
});

describe('isValidEmail', () => {
  it('合法形态通过', () => {
    expect(isValidEmail('a.b@x.example')).toBe(true);
  });

  it('无 TLD 或含空白拒绝', () => {
    expect(isValidEmail('a@b')).toBe(false);
    expect(isValidEmail('a b@c.example')).toBe(false);
  });
});

describe('maskToken', () => {
  it('长串前 5+********+后 5', () => {
    expect(maskToken('aaaaabbbbbccccc')).toBe('aaaaa********ccccc');
  });

  it('短串与缺省全掩', () => {
    expect(maskToken('abc')).toBe('***');
    expect(maskToken(undefined)).toBe('');
  });
});

describe('filterMyData', () => {
  const LIST = [
    data({ id: 1, name: '占位数据集甲', bizName: 'ds_placeholder_a', authorized: true, adminPermission: true }),
    data({ id: 2, name: '占位数据集乙', bizName: 'ds_placeholder_b', authorized: false, adminPermission: false }),
    data({ id: 3, name: '销售占位', bizName: 'ds_placeholder_c', authorized: true, adminPermission: false }),
  ];

  it('keyword 双字段不区分大小写', () => {
    expect(filterMyData(LIST, 'ds_PLACEHOLDER_A', 'all', 'all')).toHaveLength(1);
    expect(filterMyData(LIST, '销售', 'all', 'all')).toHaveLength(1);
  });

  it('授权态筛选', () => {
    expect(filterMyData(LIST, '', 'authorized', 'all')).toHaveLength(2);
    expect(filterMyData(LIST, '', 'unauthorized', 'all')).toHaveLength(1);
  });

  it('身份筛选', () => {
    expect(filterMyData(LIST, '', 'all', 'admin')).toHaveLength(1);
    expect(filterMyData(LIST, '', 'all', 'viewer')).toHaveLength(2);
  });

  it('空 keyword 直通', () => {
    expect(filterMyData(LIST, '', 'all', 'all')).toHaveLength(3);
  });
});

describe('groupMyData', () => {
  it('domainName 分组保序;空归未分类', () => {
    const grouped = groupMyData([
      data({ id: 1, domainName: '占位主题域乙' }),
      data({ id: 2, domainName: '占位主题域甲' }),
      data({ id: 3, domainName: '占位主题域乙' }),
      data({ id: 4, domainName: '' }),
    ]);
    expect(grouped.map(([name]) => name)).toEqual(['占位主题域乙', '占位主题域甲', '未分类']);
  });
});

describe('buildUserSaveBody', () => {
  it('编辑恰六键:name 仍传,空串转 undefined,isAdmin 进体,无 password', () => {
    const body = buildUserSaveBody({
      editing: user({ id: 7 }),
      name: '占位用户甲',
      password: 'ignored',
      displayName: '',
      email: '',
      isAdmin: 1,
    });
    expect(body).toEqual({
      id: 7,
      name: '占位用户甲',
      displayName: undefined,
      email: undefined,
      isAdmin: 1,
    });
  });

  it('新增五键:password 原样透传(调用方负责 ECB),无 isAdmin', () => {
    const body = buildUserSaveBody({
      editing: null,
      name: '占位用户乙',
      password: 'cipher-text',
      displayName: '占位显示名',
      email: '',
      isAdmin: 0,
    });
    expect(body).toEqual({
      name: '占位用户乙',
      password: 'cipher-text',
      displayName: '占位显示名',
      email: undefined,
    });
  });
});

describe('encryptLoginPassword', () => {
  it('固定密文=legacy utils AES-ECB(supersonic@2024)', () => {
    expect(encryptLoginPassword('123456')).toBe('e6+jQ26AESREiBBuKM1u1A==');
  });
});
