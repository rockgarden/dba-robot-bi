package com.tencent.supersonic.telemetry;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.LongSupplier;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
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
 * 批量上限、单条大小上限、每 IP 每分钟配额、type 白名单、请求体上限
 * （{@link TelemetryPayloadLimitFilter}）。
 *
 * <p>匿名可写：登录页的报错也要上报，因此在 s2-config.yaml 将 /api/telemetry 加入
 * s2.authentication.exclude.path；限流防匿名风暴。
 *
 * <p>backend-fix-plan B2（审计 #6）加固：配额按事件原子收取（CAS，批内不足收剩余量）；
 * XFF 默认不信任（s2.telemetry.trust-xff，防伪造逐请求换桶绕过配额）；限流表溢出仅清扫
 * 过期窗口条目、不再 clear 全表（clear 会重置所有人已用配额放行风暴）；type 白名单外
 * 事件占配额但不入库不计数（丢弃日志也受配额上界约束，防丢弃行洪水）。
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

    /** 与客户端 telemetry.ts 的 TelemetryEvent.type 联合类型保持一致；白名单外整条丢弃。 */
    private static final Set<String> ALLOWED_TYPES = Set.of("error", "vitals", "action");

    private final ObjectMapper objectMapper;
    /** 审计 #6：XFF 默认不信任（standalone 直连无代理，伪造 XFF 可绕过每 IP 配额）。 */
    private final boolean trustXff;
    /** 限流表条目上限（可注入以便测试溢出清扫路径）。 */
    private final int maxTrackedIps;

    /** 固定窗口时钟（包可见，测试注入固定值以消除分钟边界 flake 并驱动窗口翻转）。 */
    LongSupplier clockMillis = System::currentTimeMillis;

    private final ConcurrentHashMap<String, WindowCount> rateLimiter = new ConcurrentHashMap<>();

    public TelemetryController(
            ObjectMapper objectMapper,
            @Value("${s2.telemetry.trust-xff:false}") boolean trustXff,
            @Value("${s2.telemetry.max-tracked-ips:10000}") int maxTrackedIps) {
        this.objectMapper = objectMapper;
        this.trustXff = trustXff;
        this.maxTrackedIps = maxTrackedIps;
    }

    /** 批量上报（客户端 error/vitals/action 共用一条管道）。返回接受条数（经 ResultData 信封）。 */
    @PostMapping(value = "/events", consumes = MediaType.APPLICATION_JSON_VALUE)
    public int accept(@RequestBody JsonNode body, HttpServletRequest request) {
        if (body == null || !body.isArray()) {
            return 0;
        }
        String ipHash = ipHashOf(request);
        int accepted = 0;
        int droppedUnknownType = 0;
        boolean rateLimitLogged = false;
        Iterator<JsonNode> events = body.elements();
        while (events.hasNext() && accepted < MAX_EVENTS_PER_REQUEST) {
            JsonNode event = events.next();
            if (!event.isObject()) {
                continue;
            }
            if (!tryAcquire(ipHash)) {
                if (!rateLimitLogged) {
                    // 触发限流记一行丢弃计数（每请求至多一行），避免风暴打爆日志
                    TELEMETRY.warn(String.format(
                            "{\"serverTs\":%d,\"dropped\":\"rate-limit\",\"ipHash\":\"%s\"}",
                            System.currentTimeMillis(), ipHash));
                    rateLimitLogged = true;
                }
                break;
            }
            // 白名单外事件先占配额再丢弃：丢弃行总量受同一配额上界约束，无法被刷穿
            String type = event.path("type").asText(null);
            if (type == null || !ALLOWED_TYPES.contains(type)) {
                droppedUnknownType++;
                continue;
            }
            append(ipHash, event);
            accepted++;
        }
        if (droppedUnknownType > 0) {
            // 白名单外按请求聚合成一行（count=N），不逐条刷日志
            TELEMETRY.warn(String.format(
                    "{\"serverTs\":%d,\"dropped\":\"type\",\"count\":%d,\"ipHash\":\"%s\"}",
                    System.currentTimeMillis(), droppedUnknownType, ipHash));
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

    /** 固定窗口限流：每 IP 每分钟 MAX_EVENTS_PER_IP_PER_MINUTE 条，按事件原子收取。 */
    private boolean tryAcquire(String ipHash) {
        long window = clockMillis.getAsLong() / 60_000;
        WindowCount count = rateLimiter.get(ipHash);
        if (count == null) {
            if (rateLimiter.size() >= maxTrackedIps && sweepStale(window) >= maxTrackedIps) {
                // 溢出仅清扫过期窗口条目；仍超限拒绝新 IP 计数（不 clear 全表——会重置所有人已用配额）
                return false;
            }
            count = rateLimiter.computeIfAbsent(ipHash, k -> new WindowCount());
        }
        if (count.window != window) {
            synchronized (count) {
                if (count.window != window) {
                    count.window = window;
                    count.value.set(0);
                }
            }
        }
        // 原子收取：CAS 到上限，杜绝 value++ 丢更新导致超限
        while (true) {
            int current = count.value.get();
            if (current >= MAX_EVENTS_PER_IP_PER_MINUTE) {
                return false;
            }
            if (count.value.compareAndSet(current, current + 1)) {
                return true;
            }
        }
    }

    /** 清扫过期窗口条目，返回清扫后的表大小。 */
    private int sweepStale(long window) {
        rateLimiter.values().removeIf(c -> c.window != window);
        return rateLimiter.size();
    }

    /** ip 只做 sha256 截断哈希（不在日志存原始 IP，对齐「不采集个人信息」红线）。 */
    private String ipHashOf(HttpServletRequest request) {
        String ip = null;
        if (trustXff) {
            String xff = request.getHeader("X-Forwarded-For");
            if (xff != null && !xff.isBlank()) {
                ip = xff.split(",")[0].trim();
            }
        }
        if (ip == null) {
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
        private volatile long window;
        private final AtomicInteger value = new AtomicInteger();
    }
}
