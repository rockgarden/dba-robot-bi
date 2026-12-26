package com.tencent.supersonic.web;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;

/**
 * 分流判定单测（重构计划 §5.1；spring-routing-spike.md 待办 2「launchers/common 无测试基建」）。
 * 清单/bundle 走 src/test/resources 下的 fixture（test classpath 先于 main，稳定不受构建产物影响）。
 */
class ConsoleRouteServiceTest {

    private static final String NEXT = ConsoleRouteService.NEXT_INDEX_PATH;
    private static final String BUCKET_COOKIE = "s2_console_bucket";

    private ConsoleRouteProperties properties;
    private ConsoleRouteService service;

    @BeforeEach
    void setUp() {
        properties = new ConsoleRouteProperties();
        service = new ConsoleRouteService(properties, new ObjectMapper());
    }

    private MockHttpServletRequest get(String uri) {
        return new MockHttpServletRequest("GET", uri);
    }

    private MockHttpServletRequest get(String uri, String contextPath) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", uri);
        request.setContextPath(contextPath);
        return request;
    }

    private MockHttpServletRequest get(String uri, Cookie... cookies) {
        MockHttpServletRequest request = get(uri);
        request.setCookies(cookies);
        return request;
    }

    @Test
    void manifestFixtureLoaded() {
        assertThat(service.isNextIndexAvailable()).isTrue();
    }

    @Test
    void manifestMatchesExactAndSubPaths() {
        assertThat(service.isManifestRoute(get("/webapp/console-spike"))).isTrue();
        assertThat(service.isManifestRoute(get("/webapp/console-spike/graph"))).isTrue();
        assertThat(service.isManifestRoute(get("/webapp/console-spike/graph/1"))).isTrue();
        assertThat(service.isManifestRoute(get("/webapp/console-spike/editor"))).isTrue();
    }

    @Test
    void manifestPrefixMustBeSegmentBoundary() {
        // 前缀匹配以「/」为界，/console-spikeXYZ 不属于 /console-spike 的子路径
        assertThat(service.isManifestRoute(get("/webapp/console-spikeXYZ"))).isFalse();
        assertThat(service.isManifestRoute(get("/webapp/login"))).isFalse();
        assertThat(service.isManifestRoute(get("/webapp"))).isFalse();
        assertThat(service.isManifestRoute(get("/other"))).isFalse();
    }

    @Test
    void contextPathStrippedBeforeManifestMatch() {
        assertThat(service.isManifestRoute(get("/supersonic/webapp/console-spike/graph", "/supersonic")))
                .isTrue();
        assertThat(service.isManifestRoute(get("/supersonic/webapp/login", "/supersonic"))).isFalse();
    }

    @Test
    void legacyModeDisablesRouting() {
        ReflectionTestUtils.setField(properties, "mode", "legacy");
        assertThat(service.isManifestRoute(get("/webapp/console-spike"))).isFalse();
        // 一键回退优先级最高：cookie 覆盖也不进新版
        MockHttpServletResponse response = new MockHttpServletResponse();
        assertThat(service.resolveNextIndex(
                get("/webapp/console-spike", new Cookie("s2_console", "next")), response))
                .isNull();
    }

    @Test
    void consoleCookieOverridesRollout() {
        ReflectionTestUtils.setField(properties, "rolloutPercent", 0);
        MockHttpServletResponse response = new MockHttpServletResponse();
        assertThat(service.resolveNextIndex(
                get("/webapp/console-spike", new Cookie("s2_console", "next")), response))
                .isEqualTo(NEXT);
        // 清单不命中时 cookie 覆盖不放行新版（门在清单之后）
        assertThat(service.resolveNextIndex(
                get("/webapp/login", new Cookie("s2_console", "next")), response))
                .isNull();
    }

    @Test
    void legacyCookieForcesOldConsoleEvenAtFullRollout() {
        ReflectionTestUtils.setField(properties, "rolloutPercent", 100);
        MockHttpServletResponse response = new MockHttpServletResponse();
        assertThat(service.resolveNextIndex(
                get("/webapp/console-spike", new Cookie("s2_console", "legacy")), response))
                .isNull();
    }

    @Test
    void rolloutBoundaries() {
        ReflectionTestUtils.setField(properties, "rolloutPercent", 100);
        assertThat(service.resolveNextIndex(get("/webapp/console-spike"), new MockHttpServletResponse()))
                .isEqualTo(NEXT);

        ReflectionTestUtils.setField(properties, "rolloutPercent", 0);
        MockHttpServletResponse zeroResponse = new MockHttpServletResponse();
        assertThat(service.resolveNextIndex(get("/webapp/console-spike"), zeroResponse)).isNull();
        // percent=0 不分桶，不下发 bucket cookie
        assertThat(zeroResponse.getCookies()).isEmpty();

        // 越界值夹取到 [0, 100]
        ReflectionTestUtils.setField(properties, "rolloutPercent", 150);
        assertThat(service.resolveNextIndex(get("/webapp/console-spike"), new MockHttpServletResponse()))
                .isEqualTo(NEXT);
        ReflectionTestUtils.setField(properties, "rolloutPercent", -5);
        assertThat(service.resolveNextIndex(get("/webapp/console-spike"), new MockHttpServletResponse()))
                .isNull();
    }

    @Test
    void existingBucketCookieIsSticky() {
        ReflectionTestUtils.setField(properties, "rolloutPercent", 50);
        assertThat(resolveWithBucket(99)).isNull();
        assertThat(resolveWithBucket(50)).isNull(); // 边界：50 < 50 不成立，留旧
        assertThat(resolveWithBucket(49)).isEqualTo(NEXT);
        assertThat(resolveWithBucket(0)).isEqualTo(NEXT);
    }

    private String resolveWithBucket(int bucketValue) {
        return service.resolveNextIndex(
                get("/webapp/console-spike", new Cookie(BUCKET_COOKIE, String.valueOf(bucketValue))),
                new MockHttpServletResponse());
    }

    @Test
    void invalidBucketCookieIsReassigned() {
        ReflectionTestUtils.setField(properties, "rolloutPercent", 50);
        for (String bad : new String[] {"abc", "100", "-1", "999", ""}) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            service.resolveNextIndex(get("/webapp/console-spike", new Cookie(BUCKET_COOKIE, bad)), response);
            assertThat(response.getCookies())
                    .extracting(Cookie::getName)
                    .containsExactly(BUCKET_COOKIE);
        }
    }

    @Test
    void bucketAssignedAndIssuedBeforeDecision() {
        // 评审整改回归：首刷先分桶并下发 cookie，再按桶值分流（否则 -1 < percent 恒真，灰度失效）
        ReflectionTestUtils.setField(properties, "rolloutPercent", 50);
        for (int i = 0; i < 20; i++) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            String result = service.resolveNextIndex(get("/webapp/console-spike"), response);
            assertThat(response.getCookies())
                    .extracting(Cookie::getName)
                    .containsExactly(BUCKET_COOKIE);
            int bucketValue = Integer.parseInt(response.getCookies()[0].getValue());
            assertThat(bucketValue).isBetween(0, 99);
            assertThat(result).isEqualTo(bucketValue < 50 ? NEXT : null);
        }
    }

    @Test
    void newBucketInRange() {
        for (int i = 0; i < 100; i++) {
            assertThat(service.newBucket()).isBetween(0, 99);
        }
    }
}
