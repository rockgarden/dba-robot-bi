package com.tencent.supersonic.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.tencent.supersonic.telemetry.TelemetryController;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.security.SecureRandom;
import java.util.HashSet;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * 新旧控制台分流判定（重构计划 §5.1「路由清单单一来源」）：
 * 读 webapp-next/route-manifest.json（由 webapp/apps/console 构建生成），
 * 决定导航请求 forward 到 /webapp-next/index.html 还是留在旧 /webapp/index.html。
 *
 * <p>清单匹配为<b>前缀匹配</b>（已迁移路由的子路径同属新控制台，2026-12-26 评审整改：
 * 精确匹配会让深链子路径漏回旧版，且 ErrorPage 兜底分支不可达）。
 */
@Component
public class ConsoleRouteService {

    private static final Logger log = LoggerFactory.getLogger(ConsoleRouteService.class);

    static final String NEXT_INDEX_PATH = "/webapp-next/index.html";
    private static final String MANIFEST_CLASSPATH = "webapp-next/route-manifest.json";
    private static final String NEXT_INDEX_CLASSPATH = "webapp-next/index.html";
    static final String CONSOLE_COOKIE = "s2_console";
    private static final String BUCKET_COOKIE = "s2_console_bucket";

    private final ConsoleRouteProperties properties;
    private final ObjectMapper objectMapper;

    private volatile Set<String> manifestRoutes = Set.of();
    private volatile boolean manifestLoaded = false;
    private final boolean nextIndexExists = new ClassPathResource(NEXT_INDEX_CLASSPATH).exists();
    private final SecureRandom random = new SecureRandom();

    public ConsoleRouteService(ConsoleRouteProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    public boolean isNextIndexAvailable() {
        return nextIndexExists;
    }

    public int getRolloutPercent() {
        return properties.getRolloutPercent();
    }

    /** 404 兜底（ErrorPageConfig）与导航分流（Filter）共用的清单查询（前缀匹配）。 */
    public boolean isManifestRoute(HttpServletRequest request) {
        if (properties.isLegacy()) {
            return false;
        }
        return matchesManifest(webappPathOf(request));
    }

    private boolean matchesManifest(String path) {
        for (String route : loadManifest()) {
            if (path.equals(route) || path.startsWith(route + "/")) {
                return true;
            }
        }
        return false;
    }

    /** @return 命中且允许时返回新控制台 index 路径；否则返回 null（留在旧控制台）。 */
    public String resolveNextIndex(HttpServletRequest request, HttpServletResponse response) {
        Decision decision = decide(request, response);
        emitRoutingDecision(request, decision);
        return decision.index;
    }

    private Decision decide(HttpServletRequest request, HttpServletResponse response) {
        String path = webappPathOf(request);
        if (!nextIndexExists || properties.isLegacy()) {
            return properties.isLegacy() ? Decision.legacy(path) : Decision.none(path);
        }
        if (!matchesManifest(path)) {
            return Decision.none(path);
        }

        // 自有环境应急/试用开关：cookie s2_console=legacy|next 强制覆盖（计划 §5.1 第 4 条）
        String cookieOverride = getCookieValue(request, CONSOLE_COOKIE);
        if ("legacy".equalsIgnoreCase(cookieOverride)) {
            return Decision.cookieOverride(path, false);
        }
        if ("next".equalsIgnoreCase(cookieOverride)) {
            return Decision.cookieOverride(path, true);
        }

        int percent = Math.max(0, Math.min(100, properties.getRolloutPercent()));
        if (percent >= 100) {
            return Decision.of(path, NEXT_INDEX_PATH, "new", -1);
        }
        if (percent <= 0) {
            return Decision.of(path, null, "legacy", -1);
        }
        // 灰度分桶（2026-12-26 定稿：浏览器 cookie sticky）。
        // 评审整改：首刷先分配桶并下发 cookie，再按桶值比较——否则 -1 < percent 恒真，
        // 所有新访客首刷必进新版，percent 实际语义变成「老访客留旧版比例」。
        int bucketValue = bucket(request);
        boolean assigned = false;
        if (bucketValue < 0) {
            bucketValue = newBucket();
            assigned = true;
            issueBucketCookie(response, bucketValue);
        }
        boolean goesNext = bucketValue < percent;
        return new Decision(path, goesNext ? NEXT_INDEX_PATH : null, "bucket", bucketValue, assigned);
    }

    /**
     * 分流打点（telemetry-plan.md §2 分流打点行：服务端直采，与前端版本无关）。
     * 决策字段 decision ∈ new|legacy|cookie-override|bucket；bucket 仅在 decision=bucket 时有意义，
     * assigned 表示本次是否新分配桶（「legacy 回退次数」= s2_console=legacy 的 cookie-override 行数）。
     */
    private void emitRoutingDecision(HttpServletRequest request, Decision decision) {
        if ("none".equals(decision.label)) {
            // 非清单路径没有做出分流决策，不打点
            return;
        }
        try {
            ObjectNode event = objectMapper.createObjectNode();
            event.put("type", "routing");
            event.put("ts", System.currentTimeMillis());
            event.put("path", decision.path);
            event.put("decision", decision.label);
            event.put("rolloutPercent", properties.getRolloutPercent());
            if (decision.bucket >= 0) {
                event.put("bucket", decision.bucket);
                event.put("bucketAssigned", decision.bucketAssigned);
            }
            event.put("method", request.getMethod());
            TelemetryController.TELEMETRY.info(event.toString());
        } catch (Exception e) {
            // 打点失败不影响分流
        }
    }

    /** 单次分流决策：index=新控制台入口或 null；label ∈ none|new|legacy|cookie-override|bucket。 */
    private record Decision(String path, String index, String label, int bucket, boolean bucketAssigned) {

        static Decision none(String path) {
            return new Decision(path, null, "none", -1, false);
        }

        static Decision legacy(String path) {
            return new Decision(path, null, "legacy", -1, false);
        }

        static Decision cookieOverride(String path, boolean goesNext) {
            return new Decision(path, goesNext ? NEXT_INDEX_PATH : null, "cookie-override", -1, false);
        }

        static Decision of(String path, String index, String label, int bucket) {
            return new Decision(path, index, label, bucket, false);
        }
    }

    private void issueBucketCookie(HttpServletResponse response, int value) {
        Cookie cookie = new Cookie(BUCKET_COOKIE, String.valueOf(value));
        cookie.setPath("/");
        cookie.setMaxAge(365 * 24 * 3600);
        response.addCookie(cookie);
    }

    /** sticky 分桶：同一浏览器稳定落在同一桶。无有效桶 cookie 时返回 -1（由调用方分配）。 */
    private int bucket(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return -1;
        }
        for (Cookie cookie : cookies) {
            if (BUCKET_COOKIE.equals(cookie.getName())) {
                try {
                    int value = Integer.parseInt(cookie.getValue());
                    if (value >= 0 && value < 100) {
                        return value;
                    }
                } catch (NumberFormatException ignored) {
                    // 落到重新分配
                }
            }
        }
        return -1;
    }

    /** 给当前响应分配一个稳定桶值。 */
    public int newBucket() {
        return random.nextInt(100);
    }

    private String getCookieValue(HttpServletRequest request, String name) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return null;
        }
        for (Cookie cookie : cookies) {
            if (name.equals(cookie.getName())) {
                return cookie.getValue();
            }
        }
        return null;
    }

    private Set<String> loadManifest() {
        if (manifestLoaded) {
            return manifestRoutes;
        }
        synchronized (this) {
            if (manifestLoaded) {
                return manifestRoutes;
            }
            Set<String> routes = Set.of();
            try {
                ClassPathResource resource = new ClassPathResource(MANIFEST_CLASSPATH);
                if (resource.exists()) {
                    JsonNode root = objectMapper.readTree(resource.getInputStream());
                    JsonNode array = root.get("routes");
                    Set<String> parsed = new HashSet<>();
                    if (array != null && array.isArray()) {
                        array.forEach(node -> parsed.add(node.asText()));
                    }
                    routes = Set.copyOf(parsed);
                }
            } catch (Exception e) {
                // 清单缺失或损坏时全部留在旧控制台，宁可保守
                log.warn("Failed to load webapp-next route manifest, console routing disabled", e);
            }
            manifestRoutes = routes;
            manifestLoaded = true;
            return routes;
        }
    }

    /** 统一入口：剥离 contextPath（评审整改：三处判断共用）再剥离 /webapp 前缀。 */
    private String webappPathOf(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isEmpty() && uri.startsWith(contextPath)) {
            uri = uri.substring(contextPath.length());
        }
        return stripWebappPrefix(uri);
    }

    /** "/webapp/model" -> "/model"；"/webapp" -> "/" */
    private String stripWebappPrefix(String uri) {
        String path = uri.startsWith("/") ? uri : "/" + uri;
        if (path.equals("/webapp")) {
            return "/";
        }
        if (path.startsWith("/webapp/")) {
            return path.substring("/webapp".length());
        }
        return path;
    }
}
