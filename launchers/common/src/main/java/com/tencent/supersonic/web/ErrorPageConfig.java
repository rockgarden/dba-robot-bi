package com.tencent.supersonic.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.web.server.ErrorPage;
import org.springframework.boot.web.server.ErrorPageRegistrar;
import org.springframework.boot.web.server.ErrorPageRegistry;
import org.springframework.core.Ordered;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerExceptionResolver;
import org.springframework.web.servlet.ModelAndView;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import org.springframework.web.servlet.resource.ResourceHttpRequestHandler;

/**
 * P7 单入口（2026-12-28）：旧版前端已删除、分流清单已退役，资源 404 兜底一律指向
 * 新控制台入口 /webapp-next/index.html；新控制台自身静态资源（/webapp-next/**）404
 * 保持 404，否则 bundle 路径写错会静默回退首页排障困难（2026-12-26 评审整改保留）。
 */
@Component
public class ErrorPageConfig implements ErrorPageRegistrar, HandlerExceptionResolver, Ordered {

    private static final String SPA_INDEX_HTML = "webapp-next/index.html";

    /**
     * The SPA fallback is only enabled when the frontend static resources have
     * been packaged into the classpath. Otherwise, forwarding to a non-existent
     * index.html would dispatch back to the current handler URL and trigger a
     * "Circular view path" exception.
     */
    private final boolean spaIndexHtmlExists = new ClassPathResource(SPA_INDEX_HTML).exists();

    @Override
    public void registerErrorPages(ErrorPageRegistry registry) {
        if (!spaIndexHtmlExists) {
            return;
        }
        ErrorPage error404Page = new ErrorPage(HttpStatus.NOT_FOUND, "/webapp-next/index.html");
        registry.addErrorPages(error404Page);
    }

    @Override
    public int getOrder() {
        return Ordered.HIGHEST_PRECEDENCE;
    }

    @Override
    public ModelAndView resolveException(HttpServletRequest request, HttpServletResponse response,
            Object handler, Exception ex) {
        if (spaIndexHtmlExists
                && handler instanceof ResourceHttpRequestHandler
                && ex instanceof NoResourceFoundException) {
            // 新控制台自身静态资源 404 保持 404
            if (uriWithinContext(request).startsWith("/webapp-next/")) {
                return null;
            }
            ModelAndView modelAndView = new ModelAndView("/webapp-next/index.html");
            response.setStatus(HttpStatus.OK.value());
            return modelAndView;
        }

        return null;
    }

    private String uriWithinContext(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isEmpty() && uri.startsWith(contextPath)) {
            return uri.substring(contextPath.length());
        }
        return uri;
    }
}
