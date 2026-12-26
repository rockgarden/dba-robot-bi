package com.tencent.supersonic.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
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
 * 决定无扩展名的导航请求 forward 到 /webapp-next/index.html 还是留在旧 /webapp/index.html。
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

    /** 404 兜底（ErrorPageConfig）也要走同一份判断，所以暴露该查询。 */
    public boolean isManifestRoute(String pathWithinContext) {
        if (properties.isLegacy()) {
            return false;
        }
        return loadManifest().contains(stripWebappPrefix(pathWithinContext));
    }

    /** @return 命中且允许时返回新控制台 index 路径；否则返回 null（留在旧控制台）。 */
    public String resolveNextIndex(HttpServletRequest request) {
        if (!nextIndexExists || properties.isLegacy()) {
            return null;
        }
        String path = stripWebappPrefix(request.getRequestURI());
        if (!loadManifest().contains(path)) {
            return null;
        }

        // 自有环境应急/试用开关：cookie s2_console=legacy|next 强制覆盖（计划 §5.1 第 4 条）
        String cookieOverride = getCookieValue(request, CONSOLE_COOKIE);
        if ("legacy".equalsIgnoreCase(cookieOverride)) {
            return null;
        }
        if ("next".equalsIgnoreCase(cookieOverride)) {
            return NEXT_INDEX_PATH;
        }

        int percent = Math.max(0, Math.min(100, properties.getRolloutPercent()));
        if (percent >= 100) {
            return NEXT_INDEX_PATH;
        }
        if (percent <= 0) {
            return null;
        }
        return bucket(request) < percent ? NEXT_INDEX_PATH : null;
    }

    /**
     * sticky 分桶：同一浏览器稳定落在同一桶。
     * 计划 §5.1 原义为「按登录用户 ID 哈希」，但页面导航请求不携带登录态（token 在 localStorage），
     * 用户级分桶需登录态支持，由后端评审定稿（§8）；spike 先按浏览器 cookie 分桶实现。
     */
    private int bucket(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies != null) {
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
        }
        return -1;
    }

    /** 给当前响应分配一个稳定桶值（由 Filter 在灰度模式下调用）。 */
    public int newBucket() {
        return random.nextInt(100);
    }

    public String getBucketCookieName() {
        return BUCKET_COOKIE;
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
