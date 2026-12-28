package com.tencent.supersonic.common.service;

import com.baomidou.mybatisplus.extension.service.IService;
import com.tencent.supersonic.common.config.SystemConfig;
import com.tencent.supersonic.common.persistence.dataobject.SystemConfigDO;

import java.util.List;

public interface SystemConfigService extends IService<SystemConfigDO> {

    SystemConfig getSystemConfig();

    void save(SystemConfig systemConfig);

    /** 管理员名单变更唯一入口(backend-fix-plan B1-4):通用 save 不再接受 admins。 */
    void saveAdmins(List<String> admins);
}
