package com.tencent.supersonic.telemetry;

import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;

/**
 * 遥测过滤器注册：{@link TelemetryPayloadLimitFilter} 仅挂 /api/telemetry/events，
 * 其余请求路径零开销（不进过滤器链）。
 */
@Configuration
public class TelemetryFilterConfig {

    @Bean
    public FilterRegistrationBean<TelemetryPayloadLimitFilter> telemetryPayloadLimitFilter() {
        FilterRegistrationBean<TelemetryPayloadLimitFilter> registration =
                new FilterRegistrationBean<>(new TelemetryPayloadLimitFilter());
        registration.addUrlPatterns("/api/telemetry/events");
        registration.setName("telemetryPayloadLimitFilter");
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE);
        return registration;
    }
}
