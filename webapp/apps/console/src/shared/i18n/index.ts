import { zhCN, type MessageKey } from './zh-CN';

export type { MessageKey };

// p3-3 懒注册文案:仅被懒加载 chunk 消费的字典(如助理详情三页签)由组件模块顶层
// registerMessages 注册,避免整字典打进首屏 bundle(总账 270KB 红线)。
let extraMessages: Readonly<Record<string, string>> = {};

// 合并而非覆盖:p4b-1 起 /model 页内 domain 与 model 两个懒字典同屏并存
// (modelManage 页签挂 DomainListPage 注册的 zh-CN-domain 与 ModelManageTab 注册的
// zh-CN-model),单槽覆盖会把先注册字典整表清掉。同键仍以最后注册者为准。
export function registerMessages(dict: Readonly<Record<string, string>>): void {
  extraMessages = { ...extraMessages, ...dict };
}

/** 取文案；params 支持 {name} 占位插值（P2-1 起列表页计数徽标等需要）。 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  // 全未命中时回退 key 本身(懒注册缺失会在断言文案的测试中显形)。
  const text = (zhCN as Readonly<Record<string, string>>)[key] ?? extraMessages[key] ?? key;
  if (!params) {
    return text;
  }
  return text.replace(/\{(\w+)\}/g, (raw, name: string) =>
    name in params ? String(params[name]) : raw,
  );
}
