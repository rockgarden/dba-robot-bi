package com.tencent.supersonic.common.pojo;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

@Data
@Builder
@AllArgsConstructor
@NoArgsConstructor
public class ChatModelDebugResp implements Serializable {
    private static final long serialVersionUID = 1L;

    public enum ErrorType {
        NONE,
        CONFIG_INVALID,
        DNS_ERROR,
        CONNECTION_REFUSED,
        CONNECT_TIMEOUT,
        READ_TIMEOUT,
        AUTH_ERROR,
        MODEL_OR_PATH_NOT_FOUND,
        HTTP_CLIENT_ERROR,
        HTTP_SERVER_ERROR,
        UNKNOWN_ERROR
    }

    private boolean success;
    private ErrorType errorType;
    private Integer httpStatus;
    private long latencyMs;
    private String resolvedEndpoint;
    private EffectiveConfig effectiveConfig;
    private String responsePreview;
    private TokenUsageInfo tokenUsage;
    private String errorMessage;
    private String suggestion;

    @Data
    @Builder
    @AllArgsConstructor
    @NoArgsConstructor
    public static class EffectiveConfig implements Serializable {
        private static final long serialVersionUID = 1L;

        private String provider;
        private String baseUrl;
        private String modelName;
        private Double temperature;
        private Long timeoutSeconds;
        private Boolean enableThinking;
        private String reasoningEffort;
        private boolean apiKeyConfigured;
        private String apiKeyMasked;
    }

    @Data
    @Builder
    @AllArgsConstructor
    @NoArgsConstructor
    public static class TokenUsageInfo implements Serializable {
        private static final long serialVersionUID = 1L;

        private Integer inputTokens;
        private Integer outputTokens;
        private Integer totalTokens;
    }
}
