package com.tencent.supersonic.telemetry;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.concurrent.ConcurrentHashMap;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 遥测上报端点（telemetry-plan.md P1；重构计划 §7.2 可观测性行）。
 *
 * <p>设计约定（见 telemetry-plan.md）：后端只做通道——客户端事件原样落 JSON 行日志
 * （外面包一层 serverTs/ipHash 信封，便于 grep/jq 周报），不做看板不入库；
 * 脱敏红线（prompt/密钥/token 不采集）在客户端 enforce，服务端只做结构与配额防御：
 * 批量上限、单条大小上限、每 IP 每分钟配额。
 *
 * <p>匿名可写：登录页的报错也要上报，因此在 application.yaml 将 /api/telemetry 加入
 * s2.authentication.exclude.path；限流防匿名风暴。
 */
@RestController
@RequestMapping("/api/telemetry")
public class TelemetryController {

    /** 专用 logger：logback 中 additivity=false 直写 logs/telemetry.jsonl（%msg%n，一事件一行）。 */
    public static final Logger TELEMETRY = LoggerFactory.getLogger("TELEMETRY");

    private static final int MAX_EVENTS_PER_REQUEST = 20;
    private static final int MAX_EVENT_CHARS = 4096;
    private static final int MAX_EVENTS_PER_IP_PER_MINUTE = 120;
    private static final int MAX_TRACKED_IPS = 10_000;

    private final ObjectMapper objectMapper;
    private final ConcurrentHashMap<String, WindowCount> rateLimiter = new ConcurrentHashMap<>();

    public TelemetryController(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    /** 批量上报（客户端 error/vitals/action 共用一条管道）。返回接受条数（经 ResultData 信封）。 */
    @PostMapping(value = "/events", consumes = MediaType.APPLICATION_JSON_VALUE)
    public int accept(@RequestBody JsonNode body, HttpServletRequest request) {
        if (body == null || !body.isArray()) {
            return 0;
        }
        String ipHash = ipHashOf(request);
        int accepted = 0;
        Iterator<JsonNode> events = body.elements();
        while (events.hasNext() && accepted < MAX_EVENTS_PER_REQUEST) {
            JsonNode event = events.next();
            if (!event.isObject()) {
                continue;
            }
            if (accepted == 0 && !tryAcquire(ipHash)) {
                // 触发限流时至少保证首批丢弃，避免风暴；静默丢弃不打正常日志
                TELEMETRY.warn(String.format(
                        "{\"serverTs\":%d,\"dropped\":\"rate-limit\",\"ipHash\":\"%s\"}",
                        System.currentTimeMillis(), ipHash));
                break;
            }
            append(ipHash, event);
            accepted++;
        }
        return accepted;
    }

    private void append(String ipHash, JsonNode event) {
        try {
            ObjectNode envelope = objectMapper.createObjectNode();
            envelope.put("serverTs", System.currentTimeMillis());
            envelope.put("ipHash", ipHash);
            envelope.set("event", event);
            String line = objectMapper.writeValueAsString(envelope);
            if (line.length() > MAX_EVENT_CHARS + 128) {
                TELEMETRY.warn(String.format(
                        "{\"serverTs\":%d,\"dropped\":\"oversize\",\"size\":%d}",
                        System.currentTimeMillis(), line.length()));
                return;
            }
            TELEMETRY.info(line);
        } catch (Exception e) {
            // 通道故障不反噬业务：吞掉并降级为丢弃计数
            TELEMETRY.warn(String.format(
                    "{\"serverTs\":%d,\"dropped\":\"serialize-error\"}", System.currentTimeMillis()));
        }
    }

    /** 固定窗口限流：每 IP 每分钟 MAX_EVENTS_PER_IP_PER_MINUTE 条。 */
    private boolean tryAcquire(String ipHash) {
        long window = System.currentTimeMillis() / 60_000;
        WindowCount count = rateLimiter.computeIfAbsent(ipHash, k -> new WindowCount());
        if (count.window != window) {
            synchronized (count) {
                if (count.window != window) {
                    count.window = window;
                    count.value = 0;
                }
            }
        }
        if (rateLimiter.size() > MAX_TRACKED_IPS) {
            // 防御性清理：哈希碰撞攻击面极小，直接清空重新计数
            rateLimiter.clear();
        }
        return count.value++ < MAX_EVENTS_PER_IP_PER_MINUTE;
    }

    /** ip 只做 sha256 截断哈希（不在日志存原始 IP，对齐「不采集个人信息」红线）。 */
    private String ipHashOf(HttpServletRequest request) {
        String ip = request.getHeader("X-Forwarded-For");
        if (ip != null && !ip.isBlank()) {
            ip = ip.split(",")[0].trim();
        } else {
            ip = request.getRemoteAddr();
        }
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest((ip + "|telemetry").getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest, 0, 4);
        } catch (Exception e) {
            return "unknown";
        }
    }

    private static final class WindowCount {
        private long window;
        private int value;
    }
}
