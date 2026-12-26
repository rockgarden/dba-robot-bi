package com.tencent.supersonic.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import jakarta.servlet.http.HttpServletRequest;
import java.util.ArrayList;
import java.util.List;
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

/** 404 兜底单测：/webapp-next/** 保持 404，清单内路径兜底新入口，其余兜底旧入口。 */
class ErrorPageConfigTest {

    private ConsoleRouteService routeService;
    private ErrorPageConfig config;

    @BeforeEach
    void setUp() {
        routeService = mock(ConsoleRouteService.class);
        config = new ErrorPageConfig(routeService);
    }

    private ModelAndView resolve(String uri, String contextPath, Object handler, Exception ex) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", uri);
        request.setContextPath(contextPath);
        MockHttpServletResponse response = new MockHttpServletResponse();
        response.setStatus(HttpStatus.NOT_FOUND.value());
        return config.resolveException(request, response, handler, ex);
    }

    @Test
    void registersLegacy404ErrorPage() {
        // src/test/resources/webapp/index.html fixture 保证 SPA 入口存在
        List<ErrorPage> pages = new ArrayList<>();
        config.registerErrorPages(errorPages -> {
            for (ErrorPage errorPage : errorPages) {
                pages.add(errorPage);
            }
        });
        assertThat(pages).hasSize(1);
        assertThat(pages.get(0).getStatus()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(pages.get(0).getPath()).isEqualTo("/webapp/index.html");
    }

    @Test
    void webappNextResource404IsPreserved() {
        // 评审整改回归：新控制台自身静态资源 404 保持 404，不静默回退旧版页
        Exception ex = new NoResourceFoundException(HttpMethod.GET, "assets/app.js");
        ModelAndView mv = resolve("/webapp-next/assets/app.js", "", new ResourceHttpRequestHandler(), ex);
        assertThat(mv).isNull();
        verify(routeService, never()).isManifestRoute(any(HttpServletRequest.class));
    }

    @Test
    void manifestRouteResource404FallsBackToNextIndex() {
        when(routeService.isNextIndexAvailable()).thenReturn(true);
        when(routeService.isManifestRoute(any(HttpServletRequest.class))).thenReturn(true);
        Exception ex = new NoResourceFoundException(HttpMethod.GET, "console-spike/missing.js");
        MockHttpServletResponse response = new MockHttpServletResponse();
        response.setStatus(HttpStatus.NOT_FOUND.value());
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/webapp/console-spike/missing.js");
        ModelAndView mv = config.resolveException(request, response, new ResourceHttpRequestHandler(), ex);
        assertThat(mv).isNotNull();
        assertThat(mv.getViewName()).isEqualTo(ConsoleRouteService.NEXT_INDEX_PATH);
        assertThat(response.getStatus()).isEqualTo(HttpStatus.OK.value());
    }

    @Test
    void nonManifestResource404FallsBackToLegacyIndex() {
        when(routeService.isNextIndexAvailable()).thenReturn(true);
        when(routeService.isManifestRoute(any(HttpServletRequest.class))).thenReturn(false);
        Exception ex = new NoResourceFoundException(HttpMethod.GET, "login/missing.js");
        ModelAndView mv = resolve("/webapp/login/missing.js", "", new ResourceHttpRequestHandler(), ex);
        assertThat(mv).isNotNull();
        assertThat(mv.getViewName()).isEqualTo("/webapp/index.html");
    }

    @Test
    void nonResourceHandlerExceptionIsNotResolved() {
        Exception ex = new NoResourceFoundException(HttpMethod.GET, "console-spike/missing.js");
        ModelAndView mv = resolve("/webapp/console-spike/missing.js", "", new Object(), ex);
        assertThat(mv).isNull();
    }

    @Test
    void otherExceptionTypesAreNotResolved() {
        Exception ex = new IllegalStateException("boom");
        ModelAndView mv = resolve("/webapp/console-spike/missing.js", "", new ResourceHttpRequestHandler(), ex);
        assertThat(mv).isNull();
    }
}
