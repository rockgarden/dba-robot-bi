package com.tencent.supersonic.headless.server.utils;

import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.langchain4j.provider.DifyModelFactory;
import com.tencent.supersonic.common.langchain4j.provider.ModelProvider;
import com.tencent.supersonic.common.langchain4j.provider.OllamaModelFactory;
import com.tencent.supersonic.common.langchain4j.provider.OpenAiModelFactory;
import com.tencent.supersonic.common.pojo.ChatApp;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.ChatModelDebugResp;
import com.tencent.supersonic.common.pojo.ChatModelDebugResp.EffectiveConfig;
import com.tencent.supersonic.common.pojo.ChatModelDebugResp.ErrorType;
import com.tencent.supersonic.common.pojo.ChatModelDebugResp.TokenUsageInfo;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.service.ChatModelService;
import com.tencent.supersonic.common.util.ContextUtils;
import dev.ai4j.openai4j.OpenAiHttpException;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.output.Response;
import dev.langchain4j.model.output.TokenUsage;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.BeanUtils;

import java.io.InterruptedIOException;
import java.net.ConnectException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
public class ModelConfigHelper {

    static final String DEFAULT_DEBUG_PROMPT = "Hi, please reply with OK.";
    static final int MAX_DEBUG_PROMPT_LENGTH = 2000;
    static final int DEFAULT_MAX_DEBUG_TIMEOUT_SECONDS = 30;
    static final int MAX_DEBUG_TIMEOUT_SECONDS = 60;
    static final int MAX_PREVIEW_LENGTH = 1000;

    private static final Set<String> SUPPORTED_PROVIDERS = Set.of(
            OpenAiModelFactory.PROVIDER,
            OllamaModelFactory.PROVIDER,
            DifyModelFactory.PROVIDER);

    private static final Pattern BEARER_TOKEN_PATTERN =
            Pattern.compile("(?i)(Bearer\\s+)\\S+");
    private static final Pattern HTTP_STATUS_PATTERN = Pattern.compile(
            "(?:Http请求失败\\[(\\d{3})\\]|(?i)\\bHTTP\\s+(\\d{3})\\b|(?i)\\bstatus(?:\\s+code)?\\s*[:=]\\s*(\\d{3})\\b)");

    public static boolean testConnection(ChatModelConfig modelConfig) {
        try {
            if (modelConfig == null || StringUtils.isBlank(modelConfig.getBaseUrl())) {
                return false;
            }
            ChatLanguageModel chatLanguageModel = ModelProvider.getChatModel(modelConfig);
            String response = chatLanguageModel.generate("Hi there");
            return StringUtils.isNotEmpty(response);
        } catch (Exception e) {
            log.warn("connect to llm failed:", e);
            throw new InvalidArgumentException(e.getMessage());
        }
    }

    public static ChatModelDebugResp debugConnection(ChatModelConfig modelConfig, String prompt,
            Integer timeoutSeconds) {
        return debugConnection(modelConfig, prompt, timeoutSeconds, ModelProvider::getChatModel);
    }

    static ChatModelDebugResp debugConnection(ChatModelConfig modelConfig, String prompt,
            Integer timeoutSeconds, Function<ChatModelConfig, ChatLanguageModel> modelSupplier) {
        long startTime = System.currentTimeMillis();
        if (modelConfig == null) {
            return buildConfigInvalid("模型配置不能为空", 0L, null, null);
        }

        ChatModelConfig debugConfig = copyForDebug(modelConfig, timeoutSeconds);
        String resolvedEndpoint = resolveEndpoint(debugConfig);
        EffectiveConfig effectiveConfig = buildEffectiveConfig(debugConfig);

        String validationError = validateDebugConfig(debugConfig);
        if (validationError != null) {
            return buildConfigInvalid(validationError, 0L, resolvedEndpoint, effectiveConfig);
        }

        String effectivePrompt = normalizePrompt(prompt);
        String decryptedApiKey = debugConfig.keyDecrypt();

        try {
            ChatLanguageModel chatLanguageModel = modelSupplier.apply(debugConfig);
            String text;
            TokenUsageInfo tokenUsage = null;
            if (DifyModelFactory.PROVIDER.equals(debugConfig.getProvider())) {
                // DifyAiChatModel.generate(List<ChatMessage>) 会将 UserMessage.toString() 直接发给 Dify 且空响应会 NPE/IAE，
                // 走 generate(String) 与线上调用保持兼容
                text = chatLanguageModel.generate(effectivePrompt);
            } else {
                Response<AiMessage> response =
                        chatLanguageModel.generate(UserMessage.from(effectivePrompt));
                text = response != null && response.content() != null
                        ? response.content().text() : null;
                tokenUsage = response != null ? toTokenUsageInfo(response.tokenUsage()) : null;
            }
            long latencyMs = System.currentTimeMillis() - startTime;
            if (StringUtils.isEmpty(text)) {
                return ChatModelDebugResp.builder()
                        .success(false)
                        .errorType(ErrorType.UNKNOWN_ERROR)
                        .latencyMs(latencyMs)
                        .resolvedEndpoint(resolvedEndpoint)
                        .effectiveConfig(effectiveConfig)
                        .errorMessage("模型返回内容为空")
                        .suggestion("接口已连通但返回空文本，请检查模型服务日志或模型名称是否正确。")
                        .build();
            }
            return ChatModelDebugResp.builder()
                    .success(true)
                    .errorType(ErrorType.NONE)
                    .httpStatus(200)
                    .latencyMs(latencyMs)
                    .resolvedEndpoint(resolvedEndpoint)
                    .effectiveConfig(effectiveConfig)
                    .responsePreview(truncate(text, MAX_PREVIEW_LENGTH))
                    .tokenUsage(tokenUsage)
                    .build();
        } catch (Exception e) {
            long latencyMs = System.currentTimeMillis() - startTime;
            log.warn("debug llm connection failed, endpoint={}, latencyMs={}",
                    resolvedEndpoint, latencyMs, e);
            ClassifiedError classified = classifyException(e, decryptedApiKey);
            return ChatModelDebugResp.builder()
                    .success(false)
                    .errorType(classified.errorType)
                    .httpStatus(classified.httpStatus)
                    .latencyMs(latencyMs)
                    .resolvedEndpoint(resolvedEndpoint)
                    .effectiveConfig(effectiveConfig)
                    .errorMessage(classified.errorMessage)
                    .suggestion(classified.suggestion)
                    .build();
        }
    }

    public static ChatModelConfig getChatModelConfig(ChatApp chatApp) {
        ChatModelService chatModelService = ContextUtils.getBean(ChatModelService.class);
        ChatModel chatModel = chatModelService.getChatModel(chatApp.getChatModelId());
        if (Objects.isNull(chatModel)) {
            return null;
        }

        return chatModel.getConfig();
    }

    private static ChatModelConfig copyForDebug(ChatModelConfig source, Integer timeoutOverride) {
        ChatModelConfig copy = new ChatModelConfig();
        BeanUtils.copyProperties(source, copy);
        if (copy.getProvider() != null) {
            copy.setProvider(copy.getProvider().trim().toUpperCase(Locale.ROOT));
        }
        if (copy.getBaseUrl() != null) {
            copy.setBaseUrl(copy.getBaseUrl().trim());
        }
        if (copy.getModelName() != null) {
            copy.setModelName(copy.getModelName().trim());
        }
        long resolvedTimeout;
        if (timeoutOverride != null && timeoutOverride > 0) {
            resolvedTimeout = Math.min(timeoutOverride, MAX_DEBUG_TIMEOUT_SECONDS);
        } else if (copy.getTimeOut() != null && copy.getTimeOut() > 0) {
            resolvedTimeout = Math.min(copy.getTimeOut(), DEFAULT_MAX_DEBUG_TIMEOUT_SECONDS);
        } else {
            resolvedTimeout = DEFAULT_MAX_DEBUG_TIMEOUT_SECONDS;
        }
        copy.setTimeOut(resolvedTimeout);
        // 调试强制单次请求不重试，避免失败时等待 timeout * 3
        copy.setMaxRetries(1);
        return copy;
    }

    private static String validateDebugConfig(ChatModelConfig config) {
        if (StringUtils.isBlank(config.getProvider())
                || !SUPPORTED_PROVIDERS.contains(config.getProvider())) {
            return "不支持的接口协议：" + config.getProvider()
                    + "，支持：" + String.join(" / ", SUPPORTED_PROVIDERS);
        }
        if (StringUtils.isBlank(config.getBaseUrl())) {
            return "BaseUrl 不能为空";
        }
        if (StringUtils.isBlank(config.getModelName())) {
            return "ModelName 不能为空";
        }
        return null;
    }

    private static String normalizePrompt(String prompt) {
        if (StringUtils.isBlank(prompt)) {
            return DEFAULT_DEBUG_PROMPT;
        }
        String trimmed = prompt.trim();
        return trimmed.length() > MAX_DEBUG_PROMPT_LENGTH
                ? trimmed.substring(0, MAX_DEBUG_PROMPT_LENGTH) : trimmed;
    }

    static String resolveEndpoint(ChatModelConfig config) {
        if (config == null || StringUtils.isBlank(config.getBaseUrl())) {
            return null;
        }
        String baseUrl = config.getBaseUrl().trim();
        String provider = config.getProvider() == null
                ? "" : config.getProvider().trim().toUpperCase(Locale.ROOT);
        if (OpenAiModelFactory.PROVIDER.equals(provider)) {
            String lower = baseUrl.toLowerCase(Locale.ROOT);
            if (lower.endsWith("/chat/completions/") || lower.endsWith("/chat/completions")) {
                return baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
            }
            return baseUrl.endsWith("/") ? baseUrl + "chat/completions"
                    : baseUrl + "/chat/completions";
        }
        if (OllamaModelFactory.PROVIDER.equals(provider)) {
            return baseUrl.endsWith("/") ? baseUrl + "api/chat" : baseUrl + "/api/chat";
        }
        return baseUrl;
    }

    private static EffectiveConfig buildEffectiveConfig(ChatModelConfig config) {
        String decryptedKey = config.keyDecrypt();
        boolean configured = StringUtils.isNotBlank(decryptedKey);
        return EffectiveConfig.builder()
                .provider(config.getProvider())
                .baseUrl(config.getBaseUrl())
                .modelName(config.getModelName())
                .temperature(config.getTemperature())
                .timeoutSeconds(config.getTimeOut())
                .enableThinking(config.getEnableThinking())
                .reasoningEffort(config.getReasoningEffort())
                .apiKeyConfigured(configured)
                .apiKeyMasked(maskSecret(decryptedKey))
                .build();
    }

    static String maskSecret(String secret) {
        if (StringUtils.isBlank(secret)) {
            return "";
        }
        String trimmed = secret.trim();
        if (trimmed.length() <= 4) {
            return "****";
        }
        return trimmed.substring(0, 2) + "***" + trimmed.substring(trimmed.length() - 2);
    }

    private static TokenUsageInfo toTokenUsageInfo(TokenUsage usage) {
        if (usage == null) {
            return null;
        }
        return TokenUsageInfo.builder()
                .inputTokens(usage.inputTokenCount())
                .outputTokens(usage.outputTokenCount())
                .totalTokens(usage.totalTokenCount())
                .build();
    }

    private static ChatModelDebugResp buildConfigInvalid(String message, long latencyMs,
            String resolvedEndpoint, EffectiveConfig effectiveConfig) {
        return ChatModelDebugResp.builder()
                .success(false)
                .errorType(ErrorType.CONFIG_INVALID)
                .latencyMs(latencyMs)
                .resolvedEndpoint(resolvedEndpoint)
                .effectiveConfig(effectiveConfig)
                .errorMessage(message)
                .suggestion("请补全接口协议、BaseUrl 与 ModelName 后重试。")
                .build();
    }

    static ClassifiedError classifyException(Throwable throwable, String secretToMask) {
        OpenAiHttpException httpEx = findCause(throwable, OpenAiHttpException.class);
        if (httpEx != null) {
            return classifyHttpStatus(httpEx.code(),
                    sanitizeMessage(httpEx.getMessage(), secretToMask));
        }

        UnknownHostException dnsEx = findCause(throwable, UnknownHostException.class);
        if (dnsEx != null) {
            return new ClassifiedError(ErrorType.DNS_ERROR, null,
                    sanitizeMessage(dnsEx.getMessage(), secretToMask),
                    "域名无法解析，请检查 BaseUrl 中的主机名或本机 DNS 配置。");
        }

        ConnectException connEx = findCause(throwable, ConnectException.class);
        if (connEx != null) {
            return new ClassifiedError(ErrorType.CONNECTION_REFUSED, null,
                    sanitizeMessage(connEx.getMessage(), secretToMask),
                    "目标地址拒绝连接，请确认本地/远程模型服务已启动且端口填写正确。");
        }

        SocketTimeoutException socketTimeoutEx = findCause(throwable, SocketTimeoutException.class);
        if (socketTimeoutEx != null) {
            String raw = StringUtils.defaultString(socketTimeoutEx.getMessage());
            if (raw.toLowerCase(Locale.ROOT).contains("connect")) {
                return new ClassifiedError(ErrorType.CONNECT_TIMEOUT, null,
                        sanitizeMessage(raw, secretToMask),
                        "TCP 建连超时，目标 IP/端口当前不可达，请检查网络、VPN、防火墙或地址是否填错。");
            }
            return new ClassifiedError(ErrorType.READ_TIMEOUT, null,
                    sanitizeMessage(raw, secretToMask),
                    "已连上服务但等待模型响应超时，可调大超时时间、缩短提示词或关闭 Thinking 思考模式。");
        }

        InterruptedIOException interruptedIoEx = findCause(throwable, InterruptedIOException.class);
        if (interruptedIoEx != null
                && StringUtils.defaultString(interruptedIoEx.getMessage())
                        .toLowerCase(Locale.ROOT).contains("timeout")) {
            if (isConnectPhaseTimeout(interruptedIoEx)) {
                return new ClassifiedError(ErrorType.CONNECT_TIMEOUT, null,
                        sanitizeMessage(interruptedIoEx.getMessage(), secretToMask),
                        "TCP 建连超时，目标 IP/端口当前不可达，请检查网络、VPN、防火墙或地址是否填错。");
            }
            return new ClassifiedError(ErrorType.READ_TIMEOUT, null,
                    sanitizeMessage(interruptedIoEx.getMessage(), secretToMask),
                    "请求总耗时超出超时限制，可调大超时时间、确认模型推理速度或关闭 Thinking 思考模式。");
        }

        String rootMsg = sanitizeMessage(extractDeepestMessage(throwable), secretToMask);
        Integer parsedStatus = extractHttpStatusCode(throwable);
        if (parsedStatus != null && parsedStatus >= 400 && parsedStatus <= 599) {
            return classifyHttpStatus(parsedStatus, rootMsg);
        }
        return new ClassifiedError(ErrorType.UNKNOWN_ERROR, null, rootMsg,
                "调用模型失败，请根据原始错误信息进一步排查。");
    }

    private static ClassifiedError classifyHttpStatus(int code, String sanitizedMsg) {
        if (code == 401 || code == 403) {
            return new ClassifiedError(ErrorType.AUTH_ERROR, code, sanitizedMsg,
                    "鉴权失败（HTTP " + code + "），请检查 API Key 是否正确或已过期。");
        }
        if (code == 404) {
            return new ClassifiedError(ErrorType.MODEL_OR_PATH_NOT_FOUND, code, sanitizedMsg,
                    "接口路径或模型不存在（HTTP 404），请核对 BaseUrl（是否缺少 /v1）与 ModelName。");
        }
        if (code >= 400 && code < 500) {
            return new ClassifiedError(ErrorType.HTTP_CLIENT_ERROR, code, sanitizedMsg,
                    "请求参数被服务端拒绝（HTTP " + code + "），请检查 ModelName、ApiVersion 或 Thinking 参数兼容性。");
        }
        if (code >= 500) {
            return new ClassifiedError(ErrorType.HTTP_SERVER_ERROR, code, sanitizedMsg,
                    "模型服务端内部错误（HTTP " + code + "），请查看模型服务日志（如显存/内存不足或服务过载）。");
        }
        return new ClassifiedError(ErrorType.UNKNOWN_ERROR, code, sanitizedMsg,
                "上游返回异常 HTTP 状态码 " + code + "，请查看原始错误信息。");
    }

    private static Integer extractHttpStatusCode(Throwable throwable) {
        Throwable cursor = throwable;
        int depth = 0;
        while (cursor != null && depth < 16) {
            String msg = cursor.getMessage();
            if (StringUtils.isNotBlank(msg)) {
                Matcher matcher = HTTP_STATUS_PATTERN.matcher(msg);
                if (matcher.find()) {
                    for (int group = 1; group <= matcher.groupCount(); group++) {
                        String codeStr = matcher.group(group);
                        if (codeStr != null) {
                            try {
                                return Integer.parseInt(codeStr);
                            } catch (NumberFormatException ignored) {
                                // continue
                            }
                        }
                    }
                }
            }
            cursor = cursor.getCause();
            depth++;
        }
        return null;
    }

    private static boolean isConnectPhaseTimeout(Throwable throwable) {
        Throwable cursor = throwable;
        int depth = 0;
        while (cursor != null && depth < 12) {
            if (cursor instanceof SocketException) {
                for (StackTraceElement frame : cursor.getStackTrace()) {
                    String method = frame.getMethodName();
                    if ("connect".equals(method) || "endConnect".equals(method)
                            || "connectSocket".equals(method)
                            || "timedFinishConnect".equals(method)) {
                        return true;
                    }
                }
            }
            cursor = cursor.getCause();
            depth++;
        }
        return false;
    }

    private static <T extends Throwable> T findCause(Throwable throwable, Class<T> targetType) {
        Throwable cursor = throwable;
        int depth = 0;
        while (cursor != null && depth < 16) {
            if (targetType.isInstance(cursor)) {
                return targetType.cast(cursor);
            }
            cursor = cursor.getCause();
            depth++;
        }
        return null;
    }

    private static String extractDeepestMessage(Throwable throwable) {
        String latest = null;
        Throwable cursor = throwable;
        int depth = 0;
        while (cursor != null && depth < 16) {
            if (StringUtils.isNotBlank(cursor.getMessage())) {
                latest = cursor.getClass().getSimpleName() + ": " + cursor.getMessage();
            }
            cursor = cursor.getCause();
            depth++;
        }
        return latest != null ? latest : throwable.getClass().getSimpleName();
    }

    private static String sanitizeMessage(String message, String secretToMask) {
        if (StringUtils.isBlank(message)) {
            return "";
        }
        String sanitized = BEARER_TOKEN_PATTERN.matcher(message).replaceAll("$1******");
        if (StringUtils.isNotBlank(secretToMask) && secretToMask.length() >= 4) {
            sanitized = sanitized.replace(secretToMask, "******");
        }
        return truncate(sanitized, MAX_PREVIEW_LENGTH);
    }

    private static String truncate(String text, int maxLen) {
        if (text == null || text.length() <= maxLen) {
            return text;
        }
        return text.substring(0, maxLen) + "...(truncated)";
    }

    static class ClassifiedError {
        final ErrorType errorType;
        final Integer httpStatus;
        final String errorMessage;
        final String suggestion;

        ClassifiedError(ErrorType errorType, Integer httpStatus, String errorMessage,
                String suggestion) {
            this.errorType = errorType;
            this.httpStatus = httpStatus;
            this.errorMessage = errorMessage;
            this.suggestion = suggestion;
        }
    }
}
