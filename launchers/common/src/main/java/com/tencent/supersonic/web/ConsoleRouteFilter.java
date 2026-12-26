package com.tencent.supersonic.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 应用内新旧控制台分流（重构计划 §5.1）：前端由 Spring Boot 直接提供、无独立网关，
 * 对无扩展名的 /webapp/** 导航请求按路由清单（前缀匹配）forward 到 /webapp-next/index.html
 * 或留在旧入口。带扩展名的静态资源、API 与 /webapp-next/** 一律直接放行。
 *
 * <p>2026-12-26 评审整改：HEAD 视同导航一并分流（否则清单路径的 HEAD 探测会落旧入口，
 * Content-Length 头与 GET 实际响应不一致）。
 */
@Component
public class ConsoleRouteFilter extends OncePerRequestFilter {

    private static final String WEBAPP_PREFIX = "/webapp/";

    private final ConsoleRouteService consoleRouteService;

    public ConsoleRouteFilter(ConsoleRouteService consoleRouteService) {
        this.consoleRouteService = consoleRouteService;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String method = request.getMethod();
        if (!"GET".equalsIgnoreCase(method) && !"HEAD".equalsIgnoreCase(method)) {
            return true;
        }
        String path = pathWithinContext(request);
        if (!path.startsWith(WEBAPP_PREFIX) && !path.equals("/webapp")) {
            return true;
        }
        if (path.startsWith("/webapp-next/")) {
            return true;
        }
        // 静态资源（带扩展名）走资源处理器，不参与导航分流；清单内路径下的资源 404
        // 由 ErrorPageConfig 兜底到新控制台 index
        String lastSegment = path.substring(path.lastIndexOf('/') + 1);
        return lastSegment.contains(".");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        String nextIndex = consoleRouteService.resolveNextIndex(request, response);
        if (nextIndex != null) {
            request.getRequestDispatcher(nextIndex).forward(request, response);
            return;
        }
        filterChain.doFilter(request, response);
    }

    private String pathWithinContext(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isEmpty() && uri.startsWith(contextPath)) {
            return uri.substring(contextPath.length());
        }
        return uri;
    }
}
