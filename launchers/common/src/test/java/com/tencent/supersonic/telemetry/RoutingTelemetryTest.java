package com.tencent.supersonic.telemetry;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tencent.supersonic.web.ConsoleRouteProperties;
import com.tencent.supersonic.web.ConsoleRouteService;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;

/**
 * 分流打点单测（telemetry-plan.md §2：服务端直采与分流单测同批加）。
 * 用 ListAppender 捕获 TELEMETRY logger 输出，断言 decision 字段与分流行为一致。
 */
class RoutingTelemetryTest {

    private ConsoleRouteProperties properties;
    private ConsoleRouteService service;
    private ListAppender<ILoggingEvent> appender;
    private Logger telemetryLogger;

    @BeforeEach
    void setUp() {
        properties = new ConsoleRouteProperties();
        service = new ConsoleRouteService(properties, new ObjectMapper());
        telemetryLogger = (Logger) LoggerFactory.getLogger("TELEMETRY");
        appender = new ListAppender<>();
        appender.start();
        telemetryLogger.addAppender(appender);
    }

    @AfterEach
    void tearDown() {
        telemetryLogger.detachAppender(appender);
    }

    private JsonNode singleRoutingEvent() {
        List<ILoggingEvent> events = appender.list;
        assertThat(events).hasSize(1);
        return assertJson(events.get(0).getFormattedMessage());
    }

    private JsonNode assertJson(String line) {
        try {
            return new ObjectMapper().readTree(line);
        } catch (Exception e) {
            throw new AssertionError("打点不是合法 JSON 行: " + line, e);
        }
    }

    @Test
    void fullRolloutEmitsNewDecision() {
        ReflectionTestUtils.setField(properties, "rolloutPercent", 100);
        service.resolveNextIndex(new MockHttpServletRequest("GET", "/webapp/console-spike"),
                new MockHttpServletResponse());
        JsonNode event = singleRoutingEvent();
        assertThat(event.get("type").asText()).isEqualTo("routing");
        assertThat(event.get("decision").asText()).isEqualTo("new");
        assertThat(event.get("path").asText()).isEqualTo("/console-spike");
        assertThat(event.get("rolloutPercent").asInt()).isEqualTo(100);
        assertThat(event.has("bucket")).isFalse();
        assertThat(event.hasNonNull("ts")).isTrue();
    }

    @Test
    void cookieLegacyOverrideEmitsCookieOverride() {
        // 「legacy 回退次数」= s2_console=legacy 的 cookie-override 行数
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/webapp/console-spike");
        request.setCookies(new jakarta.servlet.http.Cookie("s2_console", "legacy"));
        service.resolveNextIndex(request, new MockHttpServletResponse());
        JsonNode event = singleRoutingEvent();
        assertThat(event.get("decision").asText()).isEqualTo("cookie-override");
        assertThat(event.get("path").asText()).isEqualTo("/console-spike");
    }

    @Test
    void bucketDecisionCarriesBucketValueAndAssignmentFlag() {
        ReflectionTestUtils.setField(properties, "rolloutPercent", 50);
        service.resolveNextIndex(new MockHttpServletRequest("GET", "/webapp/console-spike/graph"),
                new MockHttpServletResponse());
        JsonNode event = singleRoutingEvent();
        assertThat(event.get("decision").asText()).isEqualTo("bucket");
        assertThat(event.get("bucket").asInt()).isBetween(0, 99);
        assertThat(event.get("bucketAssigned").asBoolean()).isTrue();
        assertThat(event.get("path").asText()).isEqualTo("/console-spike/graph");
    }

    @Test
    void existingBucketIsNotFlaggedAsAssigned() {
        ReflectionTestUtils.setField(properties, "rolloutPercent", 50);
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/webapp/console-spike");
        request.setCookies(new jakarta.servlet.http.Cookie("s2_console_bucket", "99"));
        assertThat(service.resolveNextIndex(request, new MockHttpServletResponse())).isNull();
        JsonNode event = singleRoutingEvent();
        assertThat(event.get("decision").asText()).isEqualTo("bucket");
        assertThat(event.get("bucket").asInt()).isEqualTo(99);
        assertThat(event.get("bucketAssigned").asBoolean()).isFalse();
    }

    @Test
    void nonManifestPathIsNotTracked() {
        service.resolveNextIndex(new MockHttpServletRequest("GET", "/webapp/login"),
                new MockHttpServletResponse());
        assertThat(appender.list).isEmpty();
    }

    @Test
    void legacyModeEmitsLegacyDecision() {
        ReflectionTestUtils.setField(properties, "mode", "legacy");
        service.resolveNextIndex(new MockHttpServletRequest("GET", "/webapp/console-spike"),
                new MockHttpServletResponse());
        JsonNode event = singleRoutingEvent();
        assertThat(event.get("decision").asText()).isEqualTo("legacy");
    }
}
