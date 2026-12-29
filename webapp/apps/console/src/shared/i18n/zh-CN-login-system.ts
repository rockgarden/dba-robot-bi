// 第十刀:登录页+系统设置页文案(切片 p5-3;i18n 懒注册——MessageKey 类型侧合并零首屏增量)。
export const zhCNLoginSystem = {
  // ---- 登录页(#14) ----
  'login.subtitle': 'Chat BI 与 Headless BI 一体化数据分析平台',
  'login.name.placeholder': '用户名',
  'login.password.placeholder': '密码',
  'login.submit': '登录',
  'login.name.required': '请输入用户名',
  'login.password.required': '请输入密码',
  'login.submit.fail': '登录失败',

  // ---- 系统设置页(#17 本体) ----
  'system.title': '系统设置',
  'system.save': '保存',
  'system.save.success': '保存成功',
  'system.save.fail': '保存失败',
  'system.save.invalid': '请补全必填项',
  'system.loading': '加载中',
  'system.load.fail': '获取系统配置失败',
  'system.field.required': '请输入{comment}',
  'system.admins': '管理员',
  'system.admins.placeholder': '请选择用户名',
  'system.admins.search': '搜索用户',
  'system.admins.empty': '无匹配用户',
  'system.admins.remove': '移除',
  'system.password.show': '显示',
  'system.password.hide': '隐藏',
  'system.bool.legacyTag': '历史兼容 · 不推荐',
  'system.slider.low': '精确',
  'system.slider.high': '随机',
  'system.leave.title': '未保存的更改',
  'system.leave.body': '系统设置尚未保存，确认放弃修改并离开当前页面？',
  'system.leave.stay': '留在当前页',
  'system.leave.discard': '放弃并离开',
  'system.selfConsistency.tip':
    '多路投票需依赖采样差异：若缺少多样 few-shot 样例且模型 Temperature 为 0，多次输出可能一致。建议前往「助理管理」（选中目标助理 → 问答配置 → SQL 生成与修正 → 语义SQL解析）单独覆盖 self-consistency 执行个数或将 Temperature 设为 0.2～0.5，或在「模型配置」（编辑对应模型 → Temperature）调整模型连接；同时注意 Token 消耗约为设定值的 {count} 倍。',
} as const;
