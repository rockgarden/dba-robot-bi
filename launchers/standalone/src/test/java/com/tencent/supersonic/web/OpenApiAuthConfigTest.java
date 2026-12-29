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
 * /openapi 与 /api 统一鉴权回归：撤回 /openapi/chat/* 匿名白名单后，
 * 除登录、注册与遥测通道外，所有 /api 与 /openapi 读写请求均要求有效 Token。
 */
class OpenApiAuthConfigTest {

    private static final String EXCLUDE_PATH = String.join(",",
            "/api/auth/user/register", "/api/auth/user/login", "/api/telemetry");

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
        assertThrows(AccessException.class, () -> preHandle("DELETE", "/openapi/chat/agent/1"));
        assertThrows(AccessException.class, () -> preHandle("PUT", "/openapi/chat/model"));
        assertThrows(AccessException.class, () -> preHandle("DELETE", "/openapi/semantic/dataSet/1"));
        assertThrows(AccessException.class, () -> preHandle("PUT", "/openapi/chat/conf"));
        assertThrows(AccessException.class, () -> preHandle("POST", "/openapi/semantic/parameter"));
        assertThrows(AccessException.class, () -> preHandle("DELETE", "/openapi/chat/manage/12"));
    }

    @Test
    void anonymousChatReadsAndQueriesUnderOpenapiAreAlsoBlocked() {
        assertThrows(AccessException.class, () -> preHandle("GET", "/openapi/chat/agent/getAgentList"));
        assertThrows(AccessException.class, () -> preHandle("GET", "/openapi/chat/model/getModelAppList"));
        assertThrows(AccessException.class, () -> preHandle("GET", "/openapi/chat/manage/getAll"));
        assertThrows(AccessException.class, () -> preHandle("POST", "/openapi/chat/manage/pageQueryInfo"));
        assertThrows(AccessException.class, () -> preHandle("POST", "/openapi/chat/query/parse"));
        assertThrows(AccessException.class, () -> preHandle("GET", "/openapi/chat/query/export/9"));
        assertThrows(AccessException.class, () -> preHandle("GET", "/openapi/chat/query/99/debugTrace"));
    }

    @Test
    void apiSurfaceStaysProtected() {
        assertThrows(AccessException.class, () -> preHandle("GET", "/api/chat/agent/getAgentList"));
        assertThrows(AccessException.class, () -> preHandle("POST", "/api/semantic/database/testConnect"));
    }

    @Test
    void loginRegisterAndTelemetryStayAnonymous() throws Exception {
        assertTrue(preHandle("POST", "/api/auth/user/login"));
        assertTrue(preHandle("POST", "/api/auth/user/register"));
        assertTrue(preHandle("POST", "/api/telemetry/events"));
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
        assertDoesNotThrow(() -> assertTrue(preHandle("GET", "/openapi/chat/agent/getAgentList")));
        assertDoesNotThrow(() -> assertTrue(preHandle("GET", "/openapi/chat/query/99/debugTrace")));
    }
}
