package com.tencent.supersonic.web;

import java.util.concurrent.TimeUnit;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.CacheControl;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfig implements WebMvcConfigurer {

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/webapp/**").addResourceLocations("classpath:/webapp/");

        // 新控制台静态资源（重构计划 §5.1）：构建产物位于 classpath:/webapp-next/。
        // 缓存策略（ops-runbook.md §4.2，P2-1 落地）：带内容 hash 的 assets 长缓存 immutable，
        // 其余（index.html、route-manifest.json）no-cache 强制回源——防止发版后浏览器
        // 启发式缓存旧 index.html 引用已消失的旧 hash 资源导致 404 白屏。
        registry.addResourceHandler("/webapp-next/assets/**")
                .addResourceLocations("classpath:/webapp-next/assets/")
                .setCacheControl(CacheControl.maxAge(365, TimeUnit.DAYS).cachePublic().immutable());
        registry.addResourceHandler("/webapp-next/**")
                .addResourceLocations("classpath:/webapp-next/")
                .setCacheControl(CacheControl.noCache());

        registry.addResourceHandler("/favicon.ico").addResourceLocations("classpath:/webapp/");
    }

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        registry.addViewController("/").setViewName("redirect:/webapp/");
        registry.addViewController("/webapp/").setViewName("forward:/webapp/index.html");
        registry.addViewController("/webapp/**/{path:[^\\.]*}")
                .setViewName("forward:/webapp/index.html");
    }
}
