package com.tencent.supersonic.telemetry;

import jakarta.servlet.Filter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/**
 * 遥测通道请求体上限——Content-Length 或实际流式读取字节超过 128KB 直接返回 HTTP 413，
 * 同时覆盖常规请求与 Transfer-Encoding: chunked 流式请求，防止超大 JSON body 耗尽内存。
 */
public class TelemetryPayloadLimitFilter implements Filter {

    static final long MAX_PAYLOAD_BYTES = 128L * 1024;

    private static final String TOO_LARGE_BODY =
            "{\"code\":413,\"msg\":\"telemetry payload too large\",\"data\":null}";

    @Override
    public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)
            throws IOException, ServletException {
        if (!(request instanceof HttpServletRequest http)
                || !(response instanceof HttpServletResponse resp)) {
            chain.doFilter(request, response);
            return;
        }
        long declared = http.getContentLengthLong();
        if (declared > MAX_PAYLOAD_BYTES) {
            writeTooLarge(resp);
            return;
        }
        // 对于未知长度（如 Transfer-Encoding: chunked）的请求，在进入 Spring MVC 之前有界预读
        // 最多 MAX_PAYLOAD_BYTES + 1 字节，超限直接返回 HTTP 413，避免被全局异常处理改写成 500。
        if (declared < 0) {
            byte[] buffered = readUpToLimit(http.getInputStream(), (int) MAX_PAYLOAD_BYTES);
            if (buffered == null) {
                writeTooLarge(resp);
                return;
            }
            chain.doFilter(new CachedBodyHttpServletRequest(http, buffered), response);
            return;
        }
        try {
            chain.doFilter(new LimitedHttpServletRequest(http, MAX_PAYLOAD_BYTES), response);
        } catch (PayloadTooLargeException e) {
            if (!resp.isCommitted()) {
                resp.resetBuffer();
                writeTooLarge(resp);
            }
        } catch (IOException | ServletException | RuntimeException e) {
            if (hasPayloadTooLargeCause(e) && !resp.isCommitted()) {
                resp.resetBuffer();
                writeTooLarge(resp);
                return;
            }
            throw e;
        }
    }

    /** 最多读取 maxBytes 字节；若流中还有更多字节则立即中止并返回 null。 */
    private static byte[] readUpToLimit(ServletInputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(Math.min(maxBytes, 4096));
        byte[] buf = new byte[4096];
        int total = 0;
        int n;
        while ((n = in.read(buf)) != -1) {
            total += n;
            if (total > maxBytes) {
                return null;
            }
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static void writeTooLarge(HttpServletResponse resp) throws IOException {
        resp.setStatus(413);
        resp.setContentType("application/json;charset=UTF-8");
        resp.getWriter().write(TOO_LARGE_BODY);
    }

    private static boolean hasPayloadTooLargeCause(Throwable throwable) {
        Throwable cur = throwable;
        while (cur != null) {
            if (cur instanceof PayloadTooLargeException) {
                return true;
            }
            cur = cur.getCause();
        }
        return false;
    }

    static final class PayloadTooLargeException extends IOException {
        PayloadTooLargeException() {
            super("telemetry payload exceeds " + MAX_PAYLOAD_BYTES + " bytes");
        }
    }

    private static final class CachedBodyHttpServletRequest extends HttpServletRequestWrapper {
        private final byte[] body;

        CachedBodyHttpServletRequest(HttpServletRequest request, byte[] body) {
            super(request);
            this.body = body;
        }

        @Override
        public int getContentLength() {
            return body.length;
        }

        @Override
        public long getContentLengthLong() {
            return body.length;
        }

        @Override
        public ServletInputStream getInputStream() {
            ByteArrayInputStream bais = new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override
                public int read() {
                    return bais.read();
                }

                @Override
                public int read(byte[] b, int off, int len) {
                    return bais.read(b, off, len);
                }

                @Override
                public boolean isFinished() {
                    return bais.available() == 0;
                }

                @Override
                public boolean isReady() {
                    return true;
                }

                @Override
                public void setReadListener(ReadListener readListener) {
                    // 同步 Servlet 过滤器，不支持异步读监听
                }
            };
        }

        @Override
        public BufferedReader getReader() {
            String enc = getCharacterEncoding();
            return new BufferedReader(new InputStreamReader(getInputStream(),
                    enc != null ? java.nio.charset.Charset.forName(enc) : StandardCharsets.UTF_8));
        }
    }

    private static final class LimitedHttpServletRequest extends HttpServletRequestWrapper {
        private final long maxBytes;
        private ServletInputStream limitedStream;
        private BufferedReader reader;

        LimitedHttpServletRequest(HttpServletRequest request, long maxBytes) {
            super(request);
            this.maxBytes = maxBytes;
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            if (limitedStream == null) {
                limitedStream = new LimitedServletInputStream(super.getInputStream(), maxBytes);
            }
            return limitedStream;
        }

        @Override
        public BufferedReader getReader() throws IOException {
            if (reader == null) {
                String enc = getCharacterEncoding();
                reader = new BufferedReader(new InputStreamReader(getInputStream(),
                        enc != null ? enc : StandardCharsets.UTF_8.name()));
            }
            return reader;
        }
    }

    private static final class LimitedServletInputStream extends ServletInputStream {
        private final ServletInputStream delegate;
        private final long maxBytes;
        private long totalRead = 0;

        LimitedServletInputStream(ServletInputStream delegate, long maxBytes) {
            this.delegate = delegate;
            this.maxBytes = maxBytes;
        }

        @Override
        public int read() throws IOException {
            int b = delegate.read();
            if (b != -1) {
                increment(1);
            }
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            int n = delegate.read(b, off, len);
            if (n > 0) {
                increment(n);
            }
            return n;
        }

        private void increment(int bytes) throws PayloadTooLargeException {
            totalRead += bytes;
            if (totalRead > maxBytes) {
                throw new PayloadTooLargeException();
            }
        }

        @Override
        public boolean isFinished() {
            return delegate.isFinished();
        }

        @Override
        public boolean isReady() {
            return delegate.isReady();
        }

        @Override
        public void setReadListener(ReadListener readListener) {
            delegate.setReadListener(readListener);
        }

        @Override
        public void close() throws IOException {
            delegate.close();
        }
    }
}
