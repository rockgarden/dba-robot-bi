package dev.langchain4j.model.openai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import dev.ai4j.openai4j.OpenAiHttpException;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.model.output.Response;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OpenAiChatModelTest {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final String SUCCESS_RESPONSE = """
            {
              "id": "chatcmpl-test",
              "object": "chat.completion",
              "created": 1700000000,
              "model": "qwen-test",
              "choices": [
                {
                  "index": 0,
                  "message": {
                    "role": "assistant",
                    "content": "ok"
                  },
                  "finish_reason": "stop"
                }
              ],
              "usage": {
                "prompt_tokens": 5,
                "completion_tokens": 2,
                "total_tokens": 7
              }
            }
            """;

    @Test
    void timeoutRetryPreservesCustomThinkingParametersAndDoesNotFallback() throws Exception {
        List<String> capturedBodies = new CopyOnWriteArrayList<>();
        AtomicInteger attempts = new AtomicInteger();
        ExecutorService executor = Executors.newCachedThreadPool();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(executor);
        server.createContext("/v1/chat/completions", exchange -> {
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            capturedBodies.add(body);
            int attempt = attempts.incrementAndGet();
            if (attempt == 1) {
                try {
                    Thread.sleep(1000L);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
            byte[] bytes = SUCCESS_RESPONSE.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            } catch (IOException ignored) {
                // Client already timed out on attempt 1.
            }
        });
        server.start();
        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
            OpenAiChatModel model = OpenAiChatModel.builder()
                    .baseUrl(baseUrl)
                    .apiKey("test-key")
                    .modelName("qwen-test")
                    .timeout(Duration.ofMillis(300))
                    .maxRetries(2)
                    .enableThinking(false)
                    .build();

            Response<AiMessage> response = model.generate(UserMessage.from("hello"));
            assertEquals("ok", response.content().text());
            assertEquals(2, capturedBodies.size());
            for (String body : capturedBodies) {
                JsonNode node = OBJECT_MAPPER.readTree(body);
                assertFalse(node.get("enable_thinking").asBoolean());
                assertEquals("disabled", node.get("thinking").get("type").asText());
                assertFalse(node.get("chat_template_kwargs").get("thinking").asBoolean());
            }
        } finally {
            server.stop(0);
            executor.shutdownNow();
        }
    }

    @Test
    void exhaustedTimeoutsThrowIoExceptionWithoutFallbackDuplication() throws Exception {
        AtomicInteger attempts = new AtomicInteger();
        ExecutorService executor = Executors.newCachedThreadPool();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(executor);
        server.createContext("/v1/chat/completions", exchange -> {
            exchange.getRequestBody().readAllBytes();
            attempts.incrementAndGet();
            try {
                Thread.sleep(1000L);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            exchange.close();
        });
        server.start();
        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
            OpenAiChatModel model = OpenAiChatModel.builder()
                    .baseUrl(baseUrl)
                    .apiKey("test-key")
                    .modelName("qwen-test")
                    .timeout(Duration.ofMillis(250))
                    .maxRetries(2)
                    .enableThinking(false)
                    .build();

            RuntimeException thrown = assertThrows(RuntimeException.class,
                    () -> model.generate(UserMessage.from("hello")));
            assertInstanceOf(IOException.class, thrown.getCause());
            assertEquals(2, attempts.get());
        } finally {
            server.stop(0);
            executor.shutdownNow();
        }
    }

    @Test
    void httpErrorPropagatesOpenAiHttpExceptionWithoutFallback() throws Exception {
        AtomicInteger attempts = new AtomicInteger();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/chat/completions", exchange -> {
            exchange.getRequestBody().readAllBytes();
            attempts.incrementAndGet();
            byte[] bytes = "{\"error\":\"bad request\"}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(400, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        server.start();
        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
            OpenAiChatModel model = OpenAiChatModel.builder()
                    .baseUrl(baseUrl)
                    .apiKey("test-key")
                    .modelName("qwen-test")
                    .timeout(Duration.ofSeconds(5))
                    .maxRetries(1)
                    .enableThinking(false)
                    .build();

            RuntimeException thrown = assertThrows(RuntimeException.class,
                    () -> model.generate(UserMessage.from("hello")));
            OpenAiHttpException httpException =
                    assertInstanceOf(OpenAiHttpException.class, thrown.getCause());
            assertEquals(400, httpException.code());
            assertEquals(1, attempts.get());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void instancesShareUnderlyingConnectionPoolAndDispatcher() {
        OpenAiChatModel shortTimeoutModel = OpenAiChatModel.builder()
                .baseUrl("http://127.0.0.1:8080/v1")
                .apiKey("test-key")
                .modelName("qwen-test")
                .timeout(Duration.ofSeconds(5))
                .enableThinking(false)
                .build();
        OpenAiChatModel longTimeoutModel = OpenAiChatModel.builder()
                .baseUrl("http://127.0.0.1:8080/v1")
                .apiKey("test-key")
                .modelName("qwen-test")
                .timeout(Duration.ofSeconds(30))
                .enableThinking(false)
                .build();

        assertSame(shortTimeoutModel.okHttpClient().connectionPool(),
                longTimeoutModel.okHttpClient().connectionPool());
        assertSame(shortTimeoutModel.okHttpClient().dispatcher(),
                longTimeoutModel.okHttpClient().dispatcher());
        assertNotEquals(shortTimeoutModel.okHttpClient().callTimeoutMillis(),
                longTimeoutModel.okHttpClient().callTimeoutMillis());
    }

    @Test
    void geminiEndpointWithThinkingDisabledUsesReasoningEffortNoneWithoutNonStandardFields() throws Exception {
        List<String> capturedBodies = new CopyOnWriteArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1beta/openai/chat/completions", exchange -> {
            capturedBodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] bytes = SUCCESS_RESPONSE.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        server.start();
        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1beta/openai/";
            OpenAiChatModel model = OpenAiChatModel.builder()
                    .baseUrl(baseUrl)
                    .apiKey("test-key")
                    .modelName("gemini-2.5-flash")
                    .timeout(Duration.ofSeconds(5))
                    .maxRetries(1)
                    .enableThinking(false)
                    .build();

            Response<AiMessage> response = model.generate(UserMessage.from("hello"));
            assertEquals("ok", response.content().text());
            assertEquals(1, capturedBodies.size());
            JsonNode node = OBJECT_MAPPER.readTree(capturedBodies.get(0));
            assertEquals("none", node.get("reasoning_effort").asText());
            assertNull(node.get("enable_thinking"));
            assertNull(node.get("thinking"));
            assertNull(node.get("chat_template_kwargs"));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void geminiEndpointWithThinkingDisabledFallsBackWhenReasoningEffortNoneIsRejected() throws Exception {
        List<String> capturedBodies = new CopyOnWriteArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1beta/openai/chat/completions", exchange -> {
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            capturedBodies.add(body);
            JsonNode node = OBJECT_MAPPER.readTree(body);
            if (node.has("reasoning_effort") && "none".equals(node.get("reasoning_effort").asText())) {
                byte[] err = "{\"error\":{\"message\":\"Budget 0 is invalid\"}}".getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(400, err.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(err);
                }
                return;
            }
            byte[] bytes = SUCCESS_RESPONSE.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        server.start();
        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1beta/openai/";
            OpenAiChatModel model = OpenAiChatModel.builder()
                    .baseUrl(baseUrl)
                    .apiKey("test-key")
                    .modelName("gemini-2.5-pro")
                    .timeout(Duration.ofSeconds(5))
                    .maxRetries(1)
                    .enableThinking(false)
                    .build();

            Response<AiMessage> response = model.generate(UserMessage.from("hello"));
            assertEquals("ok", response.content().text());
            assertEquals(2, capturedBodies.size());
            JsonNode first = OBJECT_MAPPER.readTree(capturedBodies.get(0));
            assertEquals("none", first.get("reasoning_effort").asText());
            JsonNode second = OBJECT_MAPPER.readTree(capturedBodies.get(1));
            assertNull(second.get("reasoning_effort"));
            assertNull(second.get("enable_thinking"));
            assertNull(second.get("thinking"));
            assertNull(second.get("chat_template_kwargs"));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void geminiEndpointWithThinkingEnabledAndNormalizedChatCompletionsUrlWorks() throws Exception {
        List<String> capturedBodies = new CopyOnWriteArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1beta/openai/chat/completions", exchange -> {
            capturedBodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] bytes = SUCCESS_RESPONSE.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        server.start();
        try {
            String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1beta/openai/chat/completions";
            OpenAiChatModel model = OpenAiChatModel.builder()
                    .baseUrl(baseUrl)
                    .apiKey("test-key")
                    .modelName("gemini-2.5-flash")
                    .timeout(Duration.ofSeconds(5))
                    .maxRetries(1)
                    .enableThinking(true)
                    .reasoningEffort("low")
                    .build();

            Response<AiMessage> response = model.generate(UserMessage.from("hello"));
            assertEquals("ok", response.content().text());
            assertEquals(1, capturedBodies.size());
            JsonNode node = OBJECT_MAPPER.readTree(capturedBodies.get(0));
            assertEquals("low", node.get("reasoning_effort").asText());
            assertNull(node.get("enable_thinking"));
            assertNull(node.get("thinking"));
            assertNull(node.get("chat_template_kwargs"));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void detectsGoogleGeminiEndpointAndNormalizesBaseUrl() {
        assertTrue(OpenAiChatModel.isGoogleGeminiEndpoint(
                "https://generativelanguage.googleapis.com/v1beta/openai/"));
        assertTrue(OpenAiChatModel.isGoogleGeminiEndpoint(
                "https://generativelanguage.googleapis.com/v1beta/openai"));
        assertFalse(OpenAiChatModel.isGoogleGeminiEndpoint("https://api.openai.com/v1"));
        assertEquals("https://generativelanguage.googleapis.com/v1beta/openai",
                OpenAiChatModel.normalizeBaseUrl(
                        "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"));
        assertEquals("https://generativelanguage.googleapis.com/v1beta/openai/",
                OpenAiChatModel.normalizeBaseUrl(
                        "https://generativelanguage.googleapis.com/v1beta/openai/"));
    }
}
