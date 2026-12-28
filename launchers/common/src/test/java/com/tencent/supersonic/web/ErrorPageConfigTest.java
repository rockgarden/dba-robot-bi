package com.tencent.supersonic.web;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.web.server.ErrorPage;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.ModelAndView;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import org.springframework.web.servlet.resource.ResourceHttpRequestHandler;

/**
 * P7 单入口 404 兜底单测：/webapp-next/** 保持 404，其余资源 404 一律兜底新控制台入口。
 */
class ErrorPageConfigTest {

    private ErrorPageConfig config;

    @BeforeEach
    void setUp() {
        config = new ErrorPageConfig();
    }

    private ModelAndView resolve(String uri, String contextPath, Object handler, Exception ex) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", uri);
        request.setContextPath(contextPath);
        MockHttpServletResponse response = new MockHttpServletResponse();
        response.setStatus(HttpStatus.NOT_FOUND.value());
        return config.resolveException(request, response, handler, ex);
    }

    @Test
    void registersNextIndex404ErrorPage() {
        // src/test/resources/webapp-next/index.html fixture 保证 SPA 入口存在
        java.util.List<ErrorPage> pages = new java.util.ArrayList<>();
        config.registerErrorPages(errorPages -> {
            for (ErrorPage errorPage : errorPages) {
                pages.add(errorPage);
            }
        });
        assertThat(pages).hasSize(1);
        assertThat(pages.get(0).getStatus()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(pages.get(0).getPath()).isEqualTo("/webapp-next/index.html");
    }

    @Test
    void webappNextResource404IsPreserved() {
        // 评审整改回归：新控制台自身静态资源 404 保持 404，不静默回退首页
        Exception ex = new NoResourceFoundException(HttpMethod.GET, "assets/app.js");
        ModelAndView mv = resolve("/webapp-next/assets/app.js", "", new ResourceHttpRequestHandler(), ex);
        assertThat(mv).isNull();
    }

    @Test
    void webappResource404FallsBackToNextIndex() {
        // P7 单入口：旧版已删除，任意 /webapp/** 资源 404 一律兜底新控制台入口
        Exception ex = new NoResourceFoundException(HttpMethod.GET, "login/missing.js");
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/webapp/login/missing.js");
        MockHttpServletResponse response = new MockHttpServletResponse();
        response.setStatus(HttpStatus.NOT_FOUND.value());
        ModelAndView mv =
                config.resolveException(request, response, new ResourceHttpRequestHandler(), ex);
        assertThat(mv).isNotNull();
        assertThat(mv.getViewName()).isEqualTo("/webapp-next/index.html");
        assertThat(response.getStatus()).isEqualTo(HttpStatus.OK.value());
    }

    @Test
    void contextPathIsStrippedForNextPrefixCheck() {
        Exception ex = new NoResourceFoundException(HttpMethod.GET, "assets/app.js");
        ModelAndView mv =
                resolve("/svc/webapp-next/assets/app.js", "/svc", new ResourceHttpRequestHandler(), ex);
        assertThat(mv).isNull();
    }

    @Test
    void nonResourceHandlerExceptionIsNotResolved() {
        Exception ex = new NoResourceFoundException(HttpMethod.GET, "login/missing.js");
        ModelAndView mv = resolve("/webapp/login/missing.js", "", new Object(), ex);
        assertThat(mv).isNull();
    }

    @Test
    void otherExceptionTypesAreNotResolved() {
        Exception ex = new IllegalStateException("boom");
        ModelAndView mv = resolve("/webapp/login/missing.js", "", new ResourceHttpRequestHandler(), ex);
        assertThat(mv).isNull();
    }
}
