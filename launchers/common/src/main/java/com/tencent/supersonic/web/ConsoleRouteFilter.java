package com.tencent.supersonic.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * 应用内新旧控制台分流（重构计划 §5.1）：前端由 Spring Boot 直接提供、无独立网关，
 * 对无扩展名的 /webapp/** 导航请求按路由清单 forward 到 /webapp-next/index.html 或留在旧入口。
 * 带扩展名的静态资源、API 与 /webapp-next/** 一律直接放行。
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
        if (!"GET".equalsIgnoreCase(request.getMethod())) {
            return true;
        }
        String path = pathWithinContext(request);
        if (!path.startsWith(WEBAPP_PREFIX) && !path.equals("/webapp")) {
            return true;
        }
        if (path.startsWith("/webapp-next/")) {
            return true;
        }
        // 静态资源（带扩展名）走资源处理器，不参与分流
        String lastSegment = path.substring(path.lastIndexOf('/') + 1);
        return lastSegment.contains(".");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        String nextIndex = consoleRouteService.resolveNextIndex(request);
        if (nextIndex != null) {
            markBucketCookie(request, response);
            request.getRequestDispatcher(nextIndex).forward(request, response);
            return;
        }
        filterChain.doFilter(request, response);
    }

    /** 灰度模式下首次命中新控制台时下发稳定桶 cookie，保证同一浏览器 sticky。 */
    private void markBucketCookie(HttpServletRequest request, HttpServletResponse response) {
        if (consoleRouteService.getRolloutPercent() >= 100) {
            return;
        }
        for (Cookie cookie : request.getCookies() != null ? request.getCookies() : new Cookie[0]) {
            if (consoleRouteService.getBucketCookieName().equals(cookie.getName())) {
                return;
            }
        }
        Cookie bucket = new Cookie(consoleRouteService.getBucketCookieName(),
                String.valueOf(consoleRouteService.newBucket()));
        bucket.setPath("/");
        bucket.setMaxAge(365 * 24 * 3600);
        response.addCookie(bucket);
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
