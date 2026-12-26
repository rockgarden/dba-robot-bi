package com.tencent.supersonic.web;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 新旧控制台分流配置（重构计划 §5.1）。
 *
 * <p>s2.webapp.console = auto | legacy：auto 按路由清单分流；legacy 全部回旧版（客户现场一键回退，
 * 无需重新部署）。交付环境保持默认 auto/100；rollout-percent 与 cookie 覆盖仅用于自有环境灰度。
 */
@Component
public class ConsoleRouteProperties {

    /** auto | legacy */
    @Value("${s2.webapp.console:auto}")
    private String mode = "auto";

    /** 0–100。&lt;100 时按浏览器 sticky 分桶灰度（详见 {@link ConsoleRouteService}）。 */
    @Value("${s2.webapp.console.rollout-percent:100}")
    private int rolloutPercent = 100;

    public boolean isLegacy() {
        return "legacy".equalsIgnoreCase(mode);
    }

    public int getRolloutPercent() {
        return rolloutPercent;
    }
}
