// 系统设置域端点(切片 p5-3;legacy 真源 services/user.ts:59-70 + SystemConfigController.java)。
import { request } from '../../shared/api/client';

/** 依赖声明(legacy System/types.ts dependenciesItem;show.includesValue 控显隐,setDefaultValue 级联)。 */
export type ConfigDependency = {
  name: string;
  show?: { includesValue: string[] };
  setDefaultValue?: Record<string, string>;
};

/** 参数项(legacy ConfigParametersItem;wire 值全字符串,bool 以 'true'/'false' 传输)。 */
export type ConfigParameter = {
  dataType: string;
  name: string;
  comment: string;
  value: string;
  defaultValue?: string;
  candidateValues?: Array<string | { label?: string; value?: string }>;
  description?: string;
  require?: boolean;
  placeholder?: string;
  visible?: boolean;
  module?: string;
  dependencies?: ConfigDependency[];
  sliderConfig?: {
    start: { text: string; value: number | string };
    end: { text: string; value: number | string };
    unit: number | string;
  };
};

/** 系统配置(legacy SystemConfig;保存走整包 spread 防覆盖)。 */
export type SystemConfig = {
  id?: number;
  admin?: string;
  admins?: string[];
  parameters: ConfigParameter[];
};

/** 系统配置读取(GET /api/semantic/parameter)。 */
export function getSystemConfig(): Promise<SystemConfig> {
  return request<SystemConfig>('/api/semantic/parameter');
}

/** 系统配置保存(POST 整包;legacy querySaveSystemConfig 合并语义在 system-logic.buildSaveBody)。 */
export function saveSystemConfig(body: SystemConfig): Promise<boolean> {
  return request<boolean>('/api/semantic/parameter', {
    method: 'POST',
    body,
  });
}

/** 系统管理员列表独立保存(POST /api/semantic/parameter/admins;SystemConfigController 仅由此端点落库 admins)。 */
export function saveSystemAdmins(admins: string[]): Promise<boolean> {
  return request<boolean>('/api/semantic/parameter/admins', {
    method: 'POST',
    body: { admins },
  });
}
