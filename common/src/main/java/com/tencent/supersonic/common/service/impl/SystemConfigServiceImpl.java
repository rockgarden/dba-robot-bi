package com.tencent.supersonic.common.service.impl;

import com.alibaba.fastjson.JSONObject;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.core.type.TypeReference;
import com.tencent.supersonic.common.config.SystemConfig;
import com.tencent.supersonic.common.persistence.dataobject.SystemConfigDO;
import com.tencent.supersonic.common.persistence.mapper.SystemConfigMapper;
import com.tencent.supersonic.common.pojo.Parameter;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.service.SystemConfigService;
import com.tencent.supersonic.common.util.JsonUtil;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;

@Service
public class SystemConfigServiceImpl extends ServiceImpl<SystemConfigMapper, SystemConfigDO>
        implements SystemConfigService {

    private static final String PARAM_TYPE_PASSWORD = "password";
    private static final String PASSWORD_MASK = "******";

    @Autowired
    private Environment environment;

    // Cache field to store the system configuration
    private AtomicReference<SystemConfig> cachedSystemConfig = new AtomicReference<>();

    @Override
    public SystemConfig getSystemConfig() {
        SystemConfig cachedConfig = cachedSystemConfig.get();
        if (cachedConfig != null) {
            return cachedConfig;
        }
        SystemConfig systemConfigDb = getSystemConfigFromDB();
        cachedSystemConfig.set(systemConfigDb);
        return systemConfigDb;
    }

    private SystemConfig getSystemConfigFromDB() { // 加上id ，如果有多条记录，会出错
        // 字符串列 QueryWrapper(同 mergeProtectedFields,避免 lambda 缓存的单测可达性)
        List<SystemConfigDO> list = this.list(new QueryWrapper<SystemConfigDO>().eq("id", 1));
        if (CollectionUtils.isEmpty(list)) {
            SystemConfig systemConfig = new SystemConfig();
            systemConfig.setId(1);
            systemConfig.init();
            // use system property to initialize system parameter
            systemConfig.getParameters().stream().forEach(p -> {
                if (environment.containsProperty(p.getName())) {
                    p.setValue(environment.getProperty(p.getName()));
                }
            });
            save(systemConfig);
            return systemConfig;
        }

        return convert(list.iterator().next());
    }

    @Override
    public void save(SystemConfig sysConfig) {
        mergeProtectedFields(sysConfig);
        SystemConfigDO systemConfigDO = convert(sysConfig);
        persist(systemConfigDO);
        cachedSystemConfig.set(sysConfig);
    }

    /** 等价 saveOrUpdate(有 id 且存在→update,否则 insert);显式分支让单测可达
     * (saveOrUpdate 内部对 mapper 代理有反射依赖,mock 下不可达)。 */
    private void persist(SystemConfigDO systemConfigDO) {
        if (systemConfigDO.getId() == null || getById(systemConfigDO.getId()) == null) {
            save(systemConfigDO);
            return;
        }
        updateById(systemConfigDO);
    }

    /** backend-fix-plan B1-4(审计 #4):提权链切断。
     * 1) 通用保存不得变更 admins——UserHolder 按 SystemConfig.admins 置 isAdmin,若随参数保存
     *    则任意登录用户可自助提权;admins 变更只走 saveAdmins。首条种子记录(库内无行)不套用。
     * 2) password 型参数占位/空值沿用库内既有值,防止把 "******" 字面写库。
     * 注意 getParameters() 每次按默认参数重建,合并结果必须 setParameters 写回字段,
     * 否则 convert 序列化时的再一次重建会用输入原始值覆盖,沿用失效。 */
    private void mergeProtectedFields(SystemConfig sysConfig) {
        // 字符串列 QueryWrapper 而非 lambdaQuery:避免依赖 lambda 缓存的单测可达性(JsonTest 同款)
        List<SystemConfigDO> existing =
                this.list(new QueryWrapper<SystemConfigDO>().eq("id", 1));
        if (CollectionUtils.isEmpty(existing)) {
            return;
        }
        SystemConfig current = convert(existing.get(0));
        sysConfig.setAdmins(current.getAdmins());
        Map<String, String> currentPasswordValue = current.getParameters().stream()
                .filter(p -> PARAM_TYPE_PASSWORD.equals(p.getDataType()))
                .collect(Collectors.toMap(Parameter::getName, Parameter::getValue, (a, b) -> b));
        if (currentPasswordValue.isEmpty()) {
            return;
        }
        List<Parameter> merged = sysConfig.getParameters();
        merged.forEach(p -> {
            if (PARAM_TYPE_PASSWORD.equals(p.getDataType())
                    && (StringUtils.isBlank(p.getValue())
                            || PASSWORD_MASK.equals(p.getValue()))) {
                p.setValue(currentPasswordValue.get(p.getName()));
            }
        });
        sysConfig.setParameters(merged);
    }

    @Override
    public void saveAdmins(List<String> admins) {
        if (CollectionUtils.isEmpty(admins) || admins.stream().anyMatch(StringUtils::isBlank)) {
            throw new InvalidArgumentException("管理员名单不能为空且不得包含空项");
        }
        SystemConfig current = getSystemConfig();
        current.setAdmins(new ArrayList<>(admins));
        persist(convert(current));
        cachedSystemConfig.set(current);
    }

    private SystemConfig convert(SystemConfigDO systemConfigDO) {
        SystemConfig sysParameter = new SystemConfig();
        sysParameter.setId(systemConfigDO.getId());
        List<Parameter> parameters = JsonUtil.toObject(systemConfigDO.getParameters(),
                new TypeReference<List<Parameter>>() {});
        sysParameter.setParameters(parameters);
        sysParameter.setAdminList(systemConfigDO.getAdmin());
        return sysParameter;
    }

    private SystemConfigDO convert(SystemConfig sysParameter) {
        SystemConfigDO sysParameterDO = new SystemConfigDO();
        sysParameterDO.setId(sysParameter.getId());
        sysParameterDO.setParameters(JSONObject.toJSONString(sysParameter.getParameters()));
        sysParameterDO.setAdmin(sysParameter.getAdmin());
        return sysParameterDO;
    }
}
