package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.common.config.SystemConfig;
import com.tencent.supersonic.common.pojo.Parameter;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.service.SystemConfigService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.util.CollectionUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.stream.Collectors;

/**
 * 系统参数读写。backend-fix-plan B1-4(审计 #4):
 * 读写均要求超管;GET 出口对 password 型参数脱敏(脱敏副本,严禁就地改——
 * Parameter 默认实例为共享静态常量,就地改会污染缓存与常量);
 * admins 变更剥离到独立 /admins 入口,通用 save 不再接受 admins。
 * (自 common/rest 迁入:common 不能依赖 auth-api,UserHolder 校验只能放在有 auth 依赖的模块。)
 */
@Slf4j
@RestController
@RequestMapping({"/api/semantic/parameter"})
public class SystemConfigController {

    @Autowired
    private SystemConfigService sysConfigService;

    @PostMapping
    public Boolean save(@RequestBody SystemConfig systemConfig, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        UserHolder.requireSuperAdmin(user);
        sysConfigService.save(systemConfig);
        return true;
    }

    @GetMapping
    public SystemConfig get(HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        UserHolder.requireSuperAdmin(user);
        return maskPasswordParams(sysConfigService.getSystemConfig());
    }

    /** 管理员名单变更唯一入口:仅超管可调,记录审计日志(操作者+新名单)。 */
    @PostMapping("/admins")
    public Boolean saveAdmins(@RequestBody SystemConfig systemConfig,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        UserHolder.requireSuperAdmin(user);
        List<String> admins = systemConfig == null ? null : systemConfig.getAdmins();
        sysConfigService.saveAdmins(admins);
        log.info("system admins updated, operator: {}, newAdmins: {}", user.getName(), admins);
        return true;
    }

    private SystemConfig maskPasswordParams(SystemConfig config) {
        SystemConfig masked = new SystemConfig();
        masked.setId(config.getId());
        masked.setAdmins(config.getAdmins());
        List<Parameter> parameters = config.getParameters();
        if (CollectionUtils.isEmpty(parameters)) {
            return masked;
        }
        masked.setParameters(parameters.stream().map(p -> {
            Parameter copy = new Parameter();
            BeanUtils.copyProperties(p, copy);
            if ("password".equals(p.getDataType())) {
                copy.setValue("******");
            }
            return copy;
        }).collect(Collectors.toList()));
        return masked;
    }
}
