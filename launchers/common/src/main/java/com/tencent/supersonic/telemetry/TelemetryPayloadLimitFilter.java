package com.tencent.supersonic.telemetry;

import jakarta.servlet.Filter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;

/**
 * backend-fix-plan B2-3（审计 #6）：遥测通道请求体上限——Content-Length 超过 128KB 直接 413，
 * 先于 Jackson 反序列化，避免超大 body 占用解析与内存。
 *
 * <p>仅注册在 /api/telemetry/events（见 {@link TelemetryFilterConfig}）；无 Content-Length
 * （chunked）放行，由控制器单条 4096 字符上限兜底。Filter 层不经 RestExceptionHandler，
 * 直接写 HTTP 413 + envelope 风格 JSON（ResultData 形状：code/msg/data）。
 */
public class TelemetryPayloadLimitFilter implements Filter {

    static final long MAX_PAYLOAD_BYTES = 128L * 1024;

    private static final String TOO_LARGE_BODY =
            "{\"code\":413,\"msg\":\"telemetry payload too large\",\"data\":null}";

    @Override
    public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)
            throws IOException, ServletException {
        if (request instanceof HttpServletRequest http
                && http.getContentLengthLong() > MAX_PAYLOAD_BYTES) {
            HttpServletResponse resp = (HttpServletResponse) response;
            // 字面量 413：SC_PAYLOAD_TOO_LARGE 需 Servlet 6.0，本仓 servlet-api 版本无此常量
            resp.setStatus(413);
            resp.setContentType("application/json;charset=UTF-8");
            resp.getWriter().write(TOO_LARGE_BODY);
            return;
        }
        chain.doFilter(request, response);
    }
}
