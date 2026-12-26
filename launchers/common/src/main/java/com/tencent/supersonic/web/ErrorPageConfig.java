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

/** error page config */
@Component
public class ErrorPageConfig implements ErrorPageRegistrar, HandlerExceptionResolver, Ordered {

    private static final String SPA_INDEX_HTML = "webapp/index.html";

    /**
     * The SPA fallback is only enabled when the frontend static resources have
     * been packaged into the classpath. Otherwise, forwarding to a non-existent
     * index.html would dispatch back to the current handler URL and trigger a
     * "Circular view path" exception.
     */
    private final boolean spaIndexHtmlExists = new ClassPathResource(SPA_INDEX_HTML).exists();

    private final ConsoleRouteService consoleRouteService;

    public ErrorPageConfig(ConsoleRouteService consoleRouteService) {
        this.consoleRouteService = consoleRouteService;
    }

    @Override
    public void registerErrorPages(ErrorPageRegistry registry) {
        if (!spaIndexHtmlExists) {
            return;
        }
        ErrorPage error404Page = new ErrorPage(HttpStatus.NOT_FOUND, "/webapp/index.html");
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
            // 评审整改（2026-12-26）：新控制台自身静态资源 404 保持 404，
            // 否则 bundle 路径写错会静默回退旧版页面，排障困难
            if (uriWithinContext(request).startsWith("/webapp-next/")) {
                return null;
            }
            // 与 ConsoleRouteFilter 共用同一份路由清单前缀判断（重构计划 §5.1）：
            // 已迁移路径（含子路径与其下资源）兜底到新控制台入口，其余兜底到旧入口
            if (consoleRouteService.isNextIndexAvailable() && consoleRouteService.isManifestRoute(request)) {
                ModelAndView modelAndView = new ModelAndView(ConsoleRouteService.NEXT_INDEX_PATH);
                response.setStatus(HttpStatus.OK.value());
                return modelAndView;
            }
            ModelAndView modelAndView = new ModelAndView("/webapp/index.html");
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
