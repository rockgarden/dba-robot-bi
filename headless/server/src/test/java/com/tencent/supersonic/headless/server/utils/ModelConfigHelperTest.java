package com.tencent.supersonic.headless.server.utils;

import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.ChatModelDebugResp;
import com.tencent.supersonic.common.pojo.ChatModelDebugResp.ErrorType;
import dev.ai4j.openai4j.OpenAiHttpException;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.model.chat.ChatLanguageModel;
import dev.langchain4j.model.output.Response;
import dev.langchain4j.model.output.TokenUsage;
import org.junit.jupiter.api.Test;

import java.io.InterruptedIOException;
import java.net.ConnectException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ModelConfigHelperTest {

    private ChatModelConfig sampleOpenAiConfig() {
        return ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://127.0.0.1:7787/v1")
                .apiKey("rockgarden")
                .modelName("mtplx")
                .temperature(0.0)
                .timeOut(60L)
                .maxRetries(3)
                .enableThinking(false)
                .build();
    }

    @Test
    void debugConnectionSuccessForcesSingleAttemptAndMasksApiKey() {
        AtomicReference<ChatModelConfig> captured = new AtomicReference<>();
        ChatLanguageModel fakeModel = new ChatLanguageModel() {
            @Override
            public Response<AiMessage> generate(List<ChatMessage> messages) {
                return Response.from(AiMessage.from("OK"), new TokenUsage(10, 2, 12));
            }
        };

        ChatModelDebugResp resp = ModelConfigHelper.debugConnection(
                sampleOpenAiConfig(), "ping", null, cfg -> {
                    captured.set(cfg);
                    return fakeModel;
                });

        assertTrue(resp.isSuccess());
        assertEquals(ErrorType.NONE, resp.getErrorType());
        assertEquals(200, resp.getHttpStatus());
        assertEquals("http://127.0.0.1:7787/v1/chat/completions", resp.getResolvedEndpoint());
        assertEquals("OK", resp.getResponsePreview());
        assertNotNull(resp.getTokenUsage());
        assertEquals(12, resp.getTokenUsage().getTotalTokens());
        assertEquals(1, captured.get().getMaxRetries());
        assertEquals(30L, captured.get().getTimeOut());
        assertTrue(resp.getEffectiveConfig().isApiKeyConfigured());
        assertEquals("ro***en", resp.getEffectiveConfig().getApiKeyMasked());
    }

    @Test
    void debugConnectionReturnsConfigInvalidWhenMissingBaseUrl() {
        ChatModelConfig config = sampleOpenAiConfig();
        config.setBaseUrl("   ");

        ChatModelDebugResp resp = ModelConfigHelper.debugConnection(config, null, null, c -> null);

        assertFalse(resp.isSuccess());
        assertEquals(ErrorType.CONFIG_INVALID, resp.getErrorType());
    }

    @Test
    void debugConnectionClassifiesConnectTimeoutAndReadTimeout() {
        ChatModelDebugResp connectTimeout = ModelConfigHelper.debugConnection(
                sampleOpenAiConfig(), null, 10, cfg -> new ChatLanguageModel() {
                    @Override
                    public Response<AiMessage> generate(List<ChatMessage> messages) {
                        throw new RuntimeException(new SocketTimeoutException("Connect timed out"));
                    }
                });
        assertFalse(connectTimeout.isSuccess());
        assertEquals(ErrorType.CONNECT_TIMEOUT, connectTimeout.getErrorType());

        ChatModelDebugResp readTimeout = ModelConfigHelper.debugConnection(
                sampleOpenAiConfig(), null, 10, cfg -> new ChatLanguageModel() {
                    @Override
                    public Response<AiMessage> generate(List<ChatMessage> messages) {
                        throw new RuntimeException(new SocketTimeoutException("Read timed out"));
                    }
                });
        assertFalse(readTimeout.isSuccess());
        assertEquals(ErrorType.READ_TIMEOUT, readTimeout.getErrorType());
    }

    @Test
    void debugConnectionClassifiesOkHttpCallTimeoutDuringConnectAsConnectTimeout() {
        SocketException socketClosed = new SocketException("Socket closed");
        socketClosed.setStackTrace(new StackTraceElement[] {
                new StackTraceElement("sun.nio.ch.NioSocketImpl", "endConnect", "NioSocketImpl.java", 531),
                new StackTraceElement("sun.nio.ch.NioSocketImpl", "connect", "NioSocketImpl.java", 604)
        });
        InterruptedIOException okHttpTimeout = new InterruptedIOException("timeout");
        okHttpTimeout.initCause(socketClosed);

        ChatModelDebugResp resp = ModelConfigHelper.debugConnection(
                sampleOpenAiConfig(), null, 10, cfg -> new ChatLanguageModel() {
                    @Override
                    public Response<AiMessage> generate(List<ChatMessage> messages) {
                        throw new RuntimeException(okHttpTimeout);
                    }
                });

        assertFalse(resp.isSuccess());
        assertEquals(ErrorType.CONNECT_TIMEOUT, resp.getErrorType());
    }

    @Test
    void debugConnectionClassifiesHttpAndNetworkErrorsAndMasksSecret() {
        ChatModelDebugResp authErr = ModelConfigHelper.debugConnection(
                sampleOpenAiConfig(), null, 10, cfg -> new ChatLanguageModel() {
                    @Override
                    public Response<AiMessage> generate(List<ChatMessage> messages) {
                        throw new OpenAiHttpException(401, "invalid key rockgarden");
                    }
                });
        assertEquals(ErrorType.AUTH_ERROR, authErr.getErrorType());
        assertEquals(401, authErr.getHttpStatus());
        assertFalse(authErr.getErrorMessage().contains("rockgarden"));
        assertTrue(authErr.getErrorMessage().contains("******"));

        ChatModelDebugResp notFoundErr = ModelConfigHelper.debugConnection(
                sampleOpenAiConfig(), null, 10, cfg -> new ChatLanguageModel() {
                    @Override
                    public Response<AiMessage> generate(List<ChatMessage> messages) {
                        throw new OpenAiHttpException(404, "model not found");
                    }
                });
        assertEquals(ErrorType.MODEL_OR_PATH_NOT_FOUND, notFoundErr.getErrorType());
        assertEquals(404, notFoundErr.getHttpStatus());

        ChatModelDebugResp serverErr = ModelConfigHelper.debugConnection(
                sampleOpenAiConfig(), null, 10, cfg -> new ChatLanguageModel() {
                    @Override
                    public Response<AiMessage> generate(List<ChatMessage> messages) {
                        throw new OpenAiHttpException(500, "insufficient_memory");
                    }
                });
        assertEquals(ErrorType.HTTP_SERVER_ERROR, serverErr.getErrorType());
        assertEquals(500, serverErr.getHttpStatus());

        ChatModelDebugResp refusedErr = ModelConfigHelper.debugConnection(
                sampleOpenAiConfig(), null, 10, cfg -> new ChatLanguageModel() {
                    @Override
                    public Response<AiMessage> generate(List<ChatMessage> messages) {
                        throw new RuntimeException(new ConnectException("Connection refused"));
                    }
                });
        assertEquals(ErrorType.CONNECTION_REFUSED, refusedErr.getErrorType());

        ChatModelDebugResp dnsErr = ModelConfigHelper.debugConnection(
                sampleOpenAiConfig(), null, 10, cfg -> new ChatLanguageModel() {
                    @Override
                    public Response<AiMessage> generate(List<ChatMessage> messages) {
                        throw new RuntimeException(new UnknownHostException("bad.host.local"));
                    }
                });
        assertEquals(ErrorType.DNS_ERROR, dnsErr.getErrorType());
    }

    @Test
    void debugConnectionSupportsDifyStringGenerateAndGenericHttpErrorClassification() {
        AtomicReference<String> receivedPrompt = new AtomicReference<>();
        ChatModelConfig difyConfig = ChatModelConfig.builder()
                .provider("DIFY")
                .baseUrl("https://dify.example.com/v1/chat-messages")
                .apiKey("abc")
                .modelName("demo")
                .timeOut(30L)
                .build();

        ChatLanguageModel fakeDifyModel = new ChatLanguageModel() {
            @Override
            public String generate(String userMessage) {
                receivedPrompt.set(userMessage);
                return "dify-ok";
            }

            @Override
            public Response<AiMessage> generate(List<ChatMessage> messages) {
                throw new AssertionError("DIFY debug should invoke generate(String) directly");
            }
        };

        ChatModelDebugResp okResp = ModelConfigHelper.debugConnection(
                difyConfig, "hello dify", null, cfg -> fakeDifyModel);
        assertTrue(okResp.isSuccess());
        assertEquals("hello dify", receivedPrompt.get());
        assertEquals("dify-ok", okResp.getResponsePreview());

        // Dify HttpUtils 报错格式 + Bearer 脱敏（即使密钥短于 4 位也应隐藏 Bearer token）
        ChatModelDebugResp dify401 = ModelConfigHelper.debugConnection(
                difyConfig, "ping", 10, cfg -> new ChatLanguageModel() {
                    @Override
                    public String generate(String userMessage) {
                        throw new RuntimeException(
                                "Http请求失败[401]: unauthorized Bearer abc");
                    }

                    @Override
                    public Response<AiMessage> generate(List<ChatMessage> messages) {
                        throw new AssertionError();
                    }
                });
        assertFalse(dify401.isSuccess());
        assertEquals(ErrorType.AUTH_ERROR, dify401.getErrorType());
        assertEquals(401, dify401.getHttpStatus());
        assertFalse(dify401.getErrorMessage().contains("Bearer abc"));
        assertTrue(dify401.getErrorMessage().contains("Bearer ******"));

        // Ollama 404 模型未拉取报错格式
        ChatModelConfig ollamaConfig = ChatModelConfig.builder()
                .provider("OLLAMA")
                .baseUrl("http://127.0.0.1:11434")
                .modelName("missing-model")
                .timeOut(30L)
                .build();
        ChatModelDebugResp ollama404 = ModelConfigHelper.debugConnection(
                ollamaConfig, "ping", 10, cfg -> new ChatLanguageModel() {
                    @Override
                    public Response<AiMessage> generate(List<ChatMessage> messages) {
                        throw new RuntimeException("HTTP 404 Not Found: model not found");
                    }
                });
        assertFalse(ollama404.isSuccess());
        assertEquals(ErrorType.MODEL_OR_PATH_NOT_FOUND, ollama404.getErrorType());
        assertEquals(404, ollama404.getHttpStatus());
        assertEquals("http://127.0.0.1:11434/api/chat", ollama404.getResolvedEndpoint());
    }
}
