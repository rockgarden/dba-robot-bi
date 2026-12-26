package com.tencent.supersonic.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** 分流 Filter 单测：只放行 GET/HEAD 的 /webapp 无扩展名导航，命中清单才 forward。 */
class ConsoleRouteFilterTest {

    private static final String NEXT = ConsoleRouteService.NEXT_INDEX_PATH;

    private ConsoleRouteService routeService;
    private ConsoleRouteFilter filter;

    @BeforeEach
    void setUp() {
        routeService = mock(ConsoleRouteService.class);
        filter = new ConsoleRouteFilter(routeService);
    }

    /** 跑一次请求；断言 forwardedUrl（非空=发生 forward）与链是否继续。 */
    private Outcome run(String method, String uri, String contextPath) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest(method, uri);
        request.setContextPath(contextPath);
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();
        filter.doFilter(request, response, chain);
        return new Outcome(response.getForwardedUrl(), chain.getRequest() != null);
    }

    private record Outcome(String forwardedUrl, boolean chainInvoked) {}

    @Test
    void forwardsManifestNavigation() throws Exception {
        when(routeService.resolveNextIndex(any(), any())).thenReturn(NEXT);
        Outcome outcome = run("GET", "/webapp/console-spike", "");
        assertThat(outcome.forwardedUrl()).isEqualTo(NEXT);
        assertThat(outcome.chainInvoked()).isFalse(); // forward 发生，链未继续
    }

    @Test
    void fallsThroughWhenServiceDeclines() throws Exception {
        when(routeService.resolveNextIndex(any(), any())).thenReturn(null);
        Outcome outcome = run("GET", "/webapp/login", "");
        assertThat(outcome.forwardedUrl()).isNull();
        assertThat(outcome.chainInvoked()).isTrue(); // 留在旧入口，链继续
    }

    @Test
    void headCountsAsNavigation() throws Exception {
        // 评审整改回归：HEAD 视同导航分流（HEAD 探测 Content-Length 与 GET 一致）
        when(routeService.resolveNextIndex(any(), any())).thenReturn(NEXT);
        Outcome outcome = run("HEAD", "/webapp/console-spike", "");
        assertThat(outcome.forwardedUrl()).isEqualTo(NEXT);
        assertThat(outcome.chainInvoked()).isFalse();
    }

    @Test
    void postIsNeverRouted() throws Exception {
        Outcome outcome = run("POST", "/webapp/console-spike", "");
        verifyNoInteractions(routeService);
        assertThat(outcome.forwardedUrl()).isNull();
        assertThat(outcome.chainInvoked()).isTrue();
    }

    @Test
    void staticResourcesWithExtensionSkipRouting() throws Exception {
        when(routeService.resolveNextIndex(any(), any())).thenReturn(NEXT);
        Outcome outcome = run("GET", "/webapp/console-spike/assets/logo.png", "");
        verify(routeService, never()).resolveNextIndex(any(), any());
        assertThat(outcome.forwardedUrl()).isNull();
        assertThat(outcome.chainInvoked()).isTrue();
    }

    @Test
    void webappNextAssetsSkipRouting() throws Exception {
        when(routeService.resolveNextIndex(any(), any())).thenReturn(NEXT);
        Outcome outcome = run("GET", "/webapp-next/assets/app.js", "");
        verifyNoInteractions(routeService);
        assertThat(outcome.chainInvoked()).isTrue();
    }

    @Test
    void nonWebappPathsSkipRouting() throws Exception {
        when(routeService.resolveNextIndex(any(), any())).thenReturn(NEXT);
        Outcome outcome = run("GET", "/api/chat/query", "");
        verifyNoInteractions(routeService);
        assertThat(outcome.chainInvoked()).isTrue();
    }

    @Test
    void contextPathStrippedBeforeGate() throws Exception {
        when(routeService.resolveNextIndex(any(), any())).thenReturn(NEXT);
        Outcome outcome = run("GET", "/supersonic/webapp/console-spike", "/supersonic");
        assertThat(outcome.forwardedUrl()).isEqualTo(NEXT); // 参与分流且 forward
    }

    @Test
    void bareWebappPathParticipates() throws Exception {
        when(routeService.resolveNextIndex(any(), any())).thenReturn(null);
        Outcome outcome = run("GET", "/webapp", "");
        verify(routeService).resolveNextIndex(any(), any());
        assertThat(outcome.chainInvoked()).isTrue();
    }
}
