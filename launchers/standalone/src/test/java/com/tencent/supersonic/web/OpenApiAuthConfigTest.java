package com.tencent.supersonic.web;

import com.tencent.supersonic.auth.api.authentication.config.AuthenticationConfig;
import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.auth.authentication.interceptor.DefaultAuthenticationInterceptor;
import com.tencent.supersonic.auth.authentication.utils.TokenService;
import com.tencent.supersonic.common.pojo.exception.AccessException;
import com.tencent.supersonic.common.util.ContextUtils;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.impl.DefaultClaims;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.context.ApplicationContext;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * backend-fix-plan B1-3(审计 #3):/openapi 双挂载写面收口的拦截器语义回归。
 * include=/api,/openapi 后未列入白名单的 /openapi 全部 401(AccessException);
 * 白名单=chat-ui 移动端实际调用叶子(precise startsWith),/openapi/chat/query/
 * 为整子树(全查询语义,debugTrace 带 {queryId} 无法逐条)。
 * plain JUnit+ContextUtils 静态注入,不起 Spring 上下文。
 */
class OpenApiAuthConfigTest {

    private static final String EXCLUDE_PATH = String.join(",",
            "/api/auth/user/register", "/api/auth/user/login", "/api/telemetry",
            "/openapi/chat/agent/getAgentList",
            "/openapi/chat/model/getModelAppList",
            "/openapi/chat/manage/save",
            "/openapi/chat/manage/updateChatName",
            "/openapi/chat/manage/delete",
            "/openapi/chat/manage/getAll",
            "/openapi/chat/manage/pageQueryInfo",
            "/openapi/chat/manage/updateQAFeedback",
            "/openapi/chat/query/");

    private ApplicationContext applicationContext;
    private TokenService tokenService;
    private DefaultAuthenticationInterceptor interceptor;

    @BeforeEach
    void setUp() {
        AuthenticationConfig config = new AuthenticationConfig();
        config.setEnabled(true);
        config.setIncludePath("/api,/openapi");
        config.setExcludePath(EXCLUDE_PATH);
        tokenService = mock(TokenService.class);
        UserService userService = mock(UserService.class);
        when(tokenService.getClaims(any(HttpServletRequest.class))).thenReturn(java.util.Optional.empty());
        applicationContext = Mockito.mock(ApplicationContext.class);
        when(applicationContext.getBean(AuthenticationConfig.class)).thenReturn(config);
        when(applicationContext.getBean(UserService.class)).thenReturn(userService);
        when(applicationContext.getBean(TokenService.class)).thenReturn(tokenService);
        new ContextUtils().setApplicationContext(applicationContext);
        interceptor = new DefaultAuthenticationInterceptor();
    }

    @AfterEach
    void tearDown() {
        new ContextUtils().setApplicationContext(null);
    }

    private boolean preHandle(String method, String uri) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest(method, uri);
        request.setServletPath(uri);
        return interceptor.preHandle(request, new MockHttpServletResponse(), new Object());
    }

    @Test
    void anonymousWritesUnderOpenapiAreBlocked() {
        // 双挂载破坏性写面收口(audit #3):全部匿名拒绝
        assertThrows(AccessException.class, () -> preHandle("DELETE", "/openapi/chat/agent/1"));
        assertThrows(AccessException.class, () -> preHandle("PUT", "/openapi/chat/model"));
        assertThrows(AccessException.class, () -> preHandle("DELETE", "/openapi/semantic/dataSet/1"));
        assertThrows(AccessException.class, () -> preHandle("PUT", "/openapi/chat/conf"));
        assertThrows(AccessException.class, () -> preHandle("POST", "/openapi/semantic/parameter"));
        assertThrows(AccessException.class, () -> preHandle("DELETE", "/openapi/chat/manage/12"));
    }

    @Test
    void anonymousWhitelistLeavesPassThrough() throws Exception {
        // chat-ui 移动端实际调用叶子(含 save/delete/updateChatName/updateQAFeedback
        // 会话写=legacy-parity 匿名通道,IDOR 挂账)放行
        assertTrue(preHandle("GET", "/openapi/chat/agent/getAgentList"));
        assertTrue(preHandle("GET", "/openapi/chat/model/getModelAppList"));
        assertTrue(preHandle("GET", "/openapi/chat/manage/getAll"));
        assertTrue(preHandle("POST", "/openapi/chat/manage/save"));
        assertTrue(preHandle("POST", "/openapi/chat/manage/delete"));
        assertTrue(preHandle("POST", "/openapi/chat/manage/pageQueryInfo"));
        assertTrue(preHandle("POST", "/openapi/chat/manage/updateChatName"));
        assertTrue(preHandle("POST", "/openapi/chat/manage/updateQAFeedback"));
        assertTrue(preHandle("POST", "/openapi/chat/query/parse"));
        assertTrue(preHandle("POST", "/openapi/chat/query/queryData"));
    }

    @Test
    void anonymousQuerySubtreePrefixCoversPathParams() throws Exception {
        // /openapi/chat/query/ 整子树(全查询语义):export/{id} 与 {id}/debugTrace 带路径参数
        assertTrue(preHandle("GET", "/openapi/chat/query/export/9"));
        assertTrue(preHandle("GET", "/openapi/chat/query/99/debugTrace"));
    }

    @Test
    void apiSurfaceStaysProtected() {
        // /api 面不在白名单的 URI 照旧要求登录(遥测除外)
        assertThrows(AccessException.class, () -> preHandle("GET", "/api/chat/agent/getAgentList"));
        assertThrows(AccessException.class, () -> preHandle("POST", "/api/semantic/database/testConnect"));
    }

    @Test
    void telemetryStaysAnonymous() throws Exception {
        assertTrue(preHandle("POST", "/api/telemetry"));
    }

    @Test
    void tokenUserPassesEverywhere() throws Exception {
        Map<String, Object> claimsMap = new HashMap<>();
        claimsMap.put("token_user_id", 1);
        claimsMap.put("token_user_name", "admin");
        Claims claims = new DefaultClaims(claimsMap);
        when(tokenService.getClaims(any(HttpServletRequest.class)))
                .thenReturn(java.util.Optional.of(claims));
        assertDoesNotThrow(() -> assertTrue(preHandle("DELETE", "/openapi/chat/agent/1")));
        assertDoesNotThrow(() -> assertTrue(preHandle("PUT", "/openapi/chat/model")));
    }
}
