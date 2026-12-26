package com.tencent.supersonic.advice;

import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.media.IntegerSchema;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.ObjectSchema;
import io.swagger.v3.oas.models.media.StringSchema;
import io.swagger.v3.oas.models.responses.ApiResponse;
import org.springdoc.core.customizers.OperationCustomizer;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;

/**
 * OpenAPI 响应信封（重构计划 §7.1 契约管线）：{@link ResponseAdvice} 会把所有
 * RestController 返回包装成 {@code ResultData<T>}（code/msg/data/timestamp/traceId），
 * 但 springdoc 只能看到方法声明类型——不包装的话 openapi-typescript 生成的类型
 * 与真实线上格式不符。这里把 2xx 响应 schema 包一层信封；前端按约定取 {@code .data}。
 */
@Component
public class OpenApiEnvelopeCustomizer implements OperationCustomizer {

    @Override
    public Operation customize(Operation operation, HandlerMethod handlerMethod) {
        if (operation == null || operation.getResponses() == null) {
            return operation;
        }
        operation.getResponses().forEach((code, response) -> {
            if (!code.startsWith("2")) {
                return;
            }
            wrapWithEnvelope(response);
        });
        return operation;
    }

    private void wrapWithEnvelope(ApiResponse response) {
        if (response.getContent() == null) {
            return;
        }
        for (MediaType mediaType : response.getContent().values()) {
            ObjectSchema envelope = new ObjectSchema();
            envelope.addProperty("code", new IntegerSchema());
            envelope.addProperty("msg", new StringSchema());
            envelope.addProperty("data", mediaType.getSchema());
            envelope.addProperty("timestamp", new IntegerSchema().format("int64"));
            envelope.addProperty("traceId", new StringSchema());
            mediaType.setSchema(envelope);
        }
    }
}
