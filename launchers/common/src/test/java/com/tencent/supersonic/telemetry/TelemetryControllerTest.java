package com.tencent.supersonic.telemetry;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.mock.web.MockHttpServletRequest;

/**
 * backend-fix-plan B2 回归（审计 #6）：按事件原子配额（120/分钟/IP 真实成立）、批内不足收
 * 剩余量、并发不超限、XFF 默认不信任、溢出清扫不清空存活配额、type 白名单外丢弃聚合。
 * 断言一律按返回 accepted 数与 telemetry 日志行（envelope 通道行为），不涉及 HTTP status。
 */
class TelemetryControllerTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final String REMOTE = "10.0.0.1";

    private final ListAppender<ILoggingEvent> logAppender = new ListAppender<>();
    private final Logger telemetryLogger = (Logger) LoggerFactory.getLogger("TELEMETRY");

    @AfterEach
    void detachAppender() {
        telemetryLogger.detachAppender(logAppender);
    }

    @Test
    void acceptsAtMost120EventsPerMinutePerIp() throws Exception {
        TelemetryController controller = new TelemetryController(MAPPER, false, 10_000);
        attachLog();
        int total = 0;
        for (int i = 0; i < 7; i++) {
            total += controller.accept(batchOf("error", 20), request(REMOTE, null));
        }
        assertEquals(120, total);
        // 第 7 请求整批拒：记一行 rate-limit 丢弃
        assertTrue(logged("\"dropped\":\"rate-limit\""));
    }

    @Test
    void partialBatchChargesRemainingQuota() throws Exception {
        TelemetryController controller = new TelemetryController(MAPPER, false, 10_000);
        int charged = 0;
        for (int i = 0; i < 5; i++) {
            charged += controller.accept(batchOf("error", 20), request(REMOTE, null));
        }
        charged += controller.accept(batchOf("error", 18), request(REMOTE, null));
        assertEquals(118, charged);
        // 剩 2 条配额：部分收取
        assertEquals(2, controller.accept(batchOf("error", 20), request(REMOTE, null)));
        assertEquals(0, controller.accept(batchOf("error", 20), request(REMOTE, null)));
    }

    @Test
    void concurrentChargingNeverExceedsQuota() throws Exception {
        TelemetryController controller = new TelemetryController(MAPPER, false, 10_000);
        ExecutorService pool = Executors.newFixedThreadPool(8);
        try {
            List<Future<Integer>> futures = new ArrayList<>();
            for (int i = 0; i < 10; i++) {
                Callable<Integer> task = () ->
                        controller.accept(batchOf("error", 20), request(REMOTE, null));
                futures.add(pool.submit(task));
            }
            int total = 0;
            for (Future<Integer> future : futures) {
                total += future.get();
            }
            assertEquals(120, total);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void xffIgnoredByDefaultSharesSingleBucket() throws Exception {
        TelemetryController controller = new TelemetryController(MAPPER, false, 10_000);
        int total = 0;
        for (int i = 0; i < 7; i++) {
            // XFF 逐请求变化：默认不信任，同 remoteAddr 共享同一配额桶
            total += controller.accept(batchOf("error", 20), request(REMOTE, "9.9.9." + i));
        }
        assertEquals(120, total);
    }

    @Test
    void xffTrustedWhenEnabledSeparatesBuckets() throws Exception {
        TelemetryController controller = new TelemetryController(MAPPER, true, 10_000);
        int bucketA = 0;
        int bucketB = 0;
        for (int i = 0; i < 7; i++) {
            bucketA += controller.accept(batchOf("error", 20), request(REMOTE, "1.1.1.1"));
            bucketB += controller.accept(batchOf("error", 20), request(REMOTE, "2.2.2.2"));
        }
        assertEquals(120, bucketA);
        assertEquals(120, bucketB);
    }

    @Test
    void overflowSweepsStaleInsteadOfClearingLiveQuota() throws Exception {
        TelemetryController controller = new TelemetryController(MAPPER, false, 2);
        AtomicLong clock = new AtomicLong(1_000_000_000_000L);
        controller.clockMillis = clock::get;
        for (int i = 0; i < 6; i++) {
            assertEquals(20, controller.accept(batchOf("error", 20), request("10.0.1.1", null)));
        }
        assertEquals(1, controller.accept(batchOf("error", 1), request("10.0.1.2", null)));
        // 表满（2/2）且无过期条目：拒绝新 IP
        assertEquals(0, controller.accept(batchOf("error", 1), request("10.0.1.3", null)));
        // 关键差异：不 clear 全表——IP1 已用尽的配额保持原状（仍拒）
        assertEquals(0, controller.accept(batchOf("error", 5), request("10.0.1.1", null)));
        // 时钟推进 2 分钟：旧窗口条目过期，sweep 清出空位后新 IP 可入表
        clock.addAndGet(120_000L);
        assertEquals(1, controller.accept(batchOf("error", 1), request("10.0.1.3", null)));
    }

    @Test
    void unknownTypeDroppedNotCountedAndAggregated() throws Exception {
        TelemetryController controller = new TelemetryController(MAPPER, false, 10_000);
        attachLog();
        String mixed = "[{\"type\":\"error\"},{\"type\":\"foo\"},{\"type\":\"action\"},"
                + "{\"type\":\"vitals\"}]";
        assertEquals(3, controller.accept(MAPPER.readTree(mixed), request(REMOTE, null)));
        assertEquals(0, controller.accept(
                MAPPER.readTree("[{\"type\":\"foo\"},{\"type\":\"bar\"}]"), request(REMOTE, null)));
        // 白名单外按请求聚合一行：count=1 与 count=2 各一条
        assertTrue(logged("\"dropped\":\"type\",\"count\":1"));
        assertTrue(logged("\"dropped\":\"type\",\"count\":2"));
    }

    @Test
    void nonObjectEntriesSkippedWithoutCharging() throws Exception {
        TelemetryController controller = new TelemetryController(MAPPER, false, 10_000);
        assertEquals(1, controller.accept(
                MAPPER.readTree("[\"s\",42,{\"type\":\"error\"}]"), request(REMOTE, null)));
    }

    private MockHttpServletRequest request(String remoteAddr, String xff) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/telemetry/events");
        request.setRemoteAddr(remoteAddr);
        if (xff != null) {
            request.addHeader("X-Forwarded-For", xff);
        }
        return request;
    }

    private JsonNode batchOf(String type, int count) throws Exception {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < count; i++) {
            if (i > 0) {
                sb.append(',');
            }
            sb.append("{\"type\":\"").append(type).append("\",\"ts\":1}");
        }
        return MAPPER.readTree(sb.append(']').toString());
    }

    private void attachLog() {
        logAppender.start();
        telemetryLogger.addAppender(logAppender);
    }

    private boolean logged(String fragment) {
        return logAppender.list.stream()
                .anyMatch(event -> event.getFormattedMessage().contains(fragment));
    }
}
