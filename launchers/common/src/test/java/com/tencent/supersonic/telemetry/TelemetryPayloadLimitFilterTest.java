package com.tencent.supersonic.telemetry;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.DelegatingServletInputStream;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** 遥测请求体上限回归：同时覆盖 Content-Length > 128KB 与 chunked 流式读取 > 128KB。 */
class TelemetryPayloadLimitFilterTest {

    private final TelemetryPayloadLimitFilter filter = new TelemetryPayloadLimitFilter();

    @Test
    void rejectsPayloadOver128KB() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/telemetry/events");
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
    void allowsChunkedWithinLimit() throws Exception {
        byte[] payload = new byte[1024];
        MockHttpServletRequest request = chunkedRequest(payload);
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain readingChain = (req, res) -> req.getInputStream().readAllBytes();

        filter.doFilter(request, response, readingChain);

        assertEquals(200, response.getStatus());
    }

    @Test
    void rejectsChunkedStreamExceeding128KB() throws Exception {
        byte[] payload = new byte[128 * 1024 + 64];
        MockHttpServletRequest request = chunkedRequest(payload);
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain readingChain = (req, res) -> {
            // 模拟 Jackson 流式反序列化读取至超限后包装 IOException
            try {
                req.getInputStream().readAllBytes();
            } catch (IOException ex) {
                throw new RuntimeException("jackson read wrapper", ex);
            }
        };

        filter.doFilter(request, response, readingChain);

        assertEquals(413, response.getStatus());
        assertTrue(response.getContentAsString().contains("payload too large"));
    }

    private static MockHttpServletRequest chunkedRequest(byte[] body) {
        return new MockHttpServletRequest("POST", "/api/telemetry/events") {
            @Override
            public long getContentLengthLong() {
                return -1L;
            }

            @Override
            public int getContentLength() {
                return -1;
            }

            @Override
            public jakarta.servlet.ServletInputStream getInputStream() {
                return new DelegatingServletInputStream(new ByteArrayInputStream(body));
            }
        };
    }
}
