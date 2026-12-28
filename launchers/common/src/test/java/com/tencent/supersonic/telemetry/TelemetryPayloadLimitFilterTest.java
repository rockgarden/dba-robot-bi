package com.tencent.supersonic.telemetry;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** backend-fix-plan B2-3 回归：Content-Length > 128KB → HTTP 413 且不进后续链；边界与 chunked 放行。 */
class TelemetryPayloadLimitFilterTest {

    private final TelemetryPayloadLimitFilter filter = new TelemetryPayloadLimitFilter();

    @Test
    void rejectsPayloadOver128KB() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/telemetry/events");
        // MockHttpServletRequest 无 Content-Length setter（spring-test 6.1）：
        // getContentLengthLong 由 setContent 的字节数推导
        request.setContent(new byte[128 * 1024 + 1]);
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertEquals(413, response.getStatus());
        assertTrue(response.getContentAsString().contains("payload too large"));
        assertNull(chain.getRequest());
    }

    @Test
    void allowsPayloadExactlyAtLimit() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/telemetry/events");
        request.setContent(new byte[128 * 1024]);
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertNotNull(chain.getRequest());
        assertEquals(200, response.getStatus());
    }

    @Test
    void allowsChunkedWithoutContentLength() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/telemetry/events");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertNotNull(chain.getRequest());
        assertEquals(200, response.getStatus());
    }
}
