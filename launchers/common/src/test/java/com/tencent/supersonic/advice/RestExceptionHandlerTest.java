package com.tencent.supersonic.advice;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.tencent.supersonic.common.pojo.ResultData;
import com.tencent.supersonic.common.pojo.exception.AccessException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

/** 鉴权与权限拒绝信封码值标准契约回归：401=未登录/会话失效，403=无权限。 */
class RestExceptionHandlerTest {

    private final RestExceptionHandler handler = new RestExceptionHandler();
    private final MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/test");

    @Test
    void accessExceptionMapsTo401() {
        ResultData<String> res = handler.accessException(new AccessException("please login"), req);
        assertEquals(401, res.getCode());
        assertEquals("please login", res.getMsg());
    }

    @Test
    void invalidPermissionMapsTo403() {
        ResultData<String> res = handler.invalidPermissionException(
                new InvalidPermissionException("forbidden"), req);
        assertEquals(403, res.getCode());
        assertEquals("forbidden", res.getMsg());
    }

    @Test
    void illegalAccessMapsTo403() {
        ResultData<String> res = handler.invalidPermissionException(
                new IllegalAccessException("only admin"), req);
        assertEquals(403, res.getCode());
        assertEquals("only admin", res.getMsg());
    }

    @Test
    void responseStatusExceptionPreservesStatusCode() {
        ResultData<String> forbidden = handler.responseStatusException(
                new ResponseStatusException(HttpStatus.FORBIDDEN, "no agent admin"), req);
        assertEquals(403, forbidden.getCode());
        assertEquals("no agent admin", forbidden.getMsg());
    }
}
