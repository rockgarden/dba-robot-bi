package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.ChatModelDebugReq;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.AccessException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import com.tencent.supersonic.common.service.ChatModelService;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.bind.annotation.RequestMapping;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ChatModelDebugControllerTest {

    @Test
    void adminInheritsMaskedSecretKeyOnSameOriginOnly() {
        ChatModelService service = mock(ChatModelService.class);
        User admin = User.get(1L, "admin");
        ChatModel model = savedModel(1, "admin", false);
        model.getConfig().setSecretKey("secret-real-secret");
        when(service.getChatModels(admin)).thenReturn(Collections.singletonList(model));
        when(service.getChatModel(1)).thenReturn(model);

        ChatModelDebugController controller = new ChatModelDebugController(service);

        // 同源 secretKey 占位:沿用已保存 secretKey
        ChatModelConfig sameOriginDraft = ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://127.0.0.1:7787/v1")
                .apiKey("secret-real-key")
                .secretKey(ChatModelConfig.API_KEY_MASK)
                .modelName("mtplx")
                .build();
        ChatModelConfig resolved = controller.resolveDebugConfig(
                ChatModelDebugReq.builder().modelId(1).config(sameOriginDraft).build(), admin);
        assertEquals("secret-real-secret", resolved.getSecretKey());

        // 跨源 secretKey 占位:拒
        ChatModelConfig crossOriginDraft = ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://127.0.0.1:9999/v1")
                .apiKey("secret-real-key")
                .secretKey(ChatModelConfig.API_KEY_MASK)
                .modelName("mtplx")
                .build();
        assertThrows(InvalidArgumentException.class,
                () -> controller.resolveDebugConfig(
                        ChatModelDebugReq.builder().modelId(1).config(crossOriginDraft).build(),
                        admin));

        // 新增草稿 secretKey 占位:拒
        ChatModelConfig newDraft = ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://127.0.0.1:7787/v1")
                .apiKey("real-key")
                .secretKey(ChatModelConfig.API_KEY_MASK)
                .modelName("mtplx")
                .build();
        assertThrows(InvalidArgumentException.class,
                () -> controller.resolveDebugConfig(
                        ChatModelDebugReq.builder().config(newDraft).build(), admin));
    }

    private ChatModel savedModel(int id, String admin, boolean isPublic) {
        ChatModel model = new ChatModel();
        model.setId(id);
        model.setName("Local LLM");
        model.setAdmin(admin);
        model.setCreatedBy(admin);
        model.setIsOpen(isPublic ? 1 : 0);
        model.setConfig(ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://127.0.0.1:7787/v1")
                .apiKey("secret-real-key")
                .modelName("mtplx")
                .timeOut(60L)
                .build());
        return model;
    }

    @Test
    void controllerIsMountedOnlyUnderApiNotOpenApi() {
        RequestMapping mapping = ChatModelDebugController.class.getAnnotation(RequestMapping.class);
        assertEquals(Collections.singletonList("/api/chat/model"), Arrays.asList(mapping.value()));
        for (String path : mapping.value()) {
            assertFalse(path.startsWith("/openapi"));
        }
    }

    @Test
    void rejectsNullOrVisitUser() {
        ChatModelService service = mock(ChatModelService.class);
        ChatModelDebugController controller = new ChatModelDebugController(service);

        assertThrows(AccessException.class,
                () -> controller.resolveDebugConfig(ChatModelDebugReq.builder().modelId(1).build(),
                        null));
        assertThrows(AccessException.class,
                () -> controller.resolveDebugConfig(ChatModelDebugReq.builder().modelId(1).build(),
                        User.getVisitUser()));
    }

    @Test
    void testConnectionWithModelIdInheritsSecretsOnSameOriginAndBlocksNonAdmin() {
        ChatModelService service = mock(ChatModelService.class);
        User admin = User.get(1L, "admin");
        User bob = User.get(2L, "bob");
        ChatModel model = savedModel(1, "admin", false);
        model.getConfig().setSecretKey("secret-real-secret");
        when(service.getChatModel(1)).thenReturn(model);

        ChatModelController controller = new ChatModelController();
        ReflectionTestUtils.setField(controller, "chatModelService", service);

        ChatModelConfig sameOrigin = ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://127.0.0.1:7787/v1")
                .apiKey(ChatModelConfig.API_KEY_MASK)
                .secretKey(ChatModelConfig.API_KEY_MASK)
                .modelName("mtplx")
                .build();
        ChatModelConfig resolved = controller.resolveTestConfig(sameOrigin, 1, admin);
        assertEquals("secret-real-key", resolved.getApiKey());
        assertEquals("secret-real-secret", resolved.getSecretKey());

        // 非管理员/非创建人禁止用 modelId 测试连接
        assertThrows(InvalidPermissionException.class,
                () -> controller.resolveTestConfig(sameOrigin, 1, bob));

        // 跨源 BaseUrl 禁止沿用密钥
        ChatModelConfig crossOrigin = ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://attacker.example.com/v1")
                .apiKey(ChatModelConfig.API_KEY_MASK)
                .modelName("mtplx")
                .build();
        assertThrows(InvalidArgumentException.class,
                () -> controller.resolveTestConfig(crossOrigin, 1, admin));

        // 无 modelId 禁止占位符
        assertThrows(InvalidArgumentException.class,
                () -> controller.resolveTestConfig(sameOrigin, null, admin));
    }

    @Test
    void viewerCanDebugSavedModelWithoutOverrideButCannotOverrideDraftConfig() {
        ChatModelService service = mock(ChatModelService.class);
        User viewer = User.get(2L, "alice");
        ChatModel publicModel = savedModel(1, "admin", true);
        when(service.getChatModels(viewer)).thenReturn(Collections.singletonList(publicModel));
        // getChatModels 已对外脱敏(p2-fix-secrets-masking),调试沿用按 id 直取原始 config
        when(service.getChatModel(1)).thenReturn(publicModel);

        ChatModelDebugController controller = new ChatModelDebugController(service);

        // 仅传 modelId 调试已保存连接：允许
        ChatModelConfig savedResolved = controller.resolveDebugConfig(
                ChatModelDebugReq.builder().modelId(1).build(), viewer);
        assertEquals("http://127.0.0.1:7787/v1", savedResolved.getBaseUrl());
        assertEquals("secret-real-key", savedResolved.getApiKey());

        // 查看者企图覆盖 baseUrl 并借用占位符外带已保存密钥：必须拒绝
        ChatModelConfig attackerDraft = ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://attacker.example.com/v1")
                .apiKey(ChatModelConfig.API_KEY_MASK)
                .modelName("x")
                .build();
        assertThrows(InvalidPermissionException.class,
                () -> controller.resolveDebugConfig(
                        ChatModelDebugReq.builder().modelId(1).config(attackerDraft).build(),
                        viewer));
    }

    @Test
    void adminInheritsMaskedKeyOnlyOnSameOriginAndExplicitEmptyStringClearsKey() {
        ChatModelService service = mock(ChatModelService.class);
        User admin = User.get(1L, "admin");
        ChatModel model = savedModel(1, "admin", false);
        when(service.getChatModels(admin)).thenReturn(Collections.singletonList(model));
        when(service.getChatModel(1)).thenReturn(model);

        ChatModelDebugController controller = new ChatModelDebugController(service);

        // 同源修改路径/模型名且保留掩码：允许沿用已保存密钥
        ChatModelConfig sameOriginDraft = ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://127.0.0.1:7787/v1/chat/completions")
                .apiKey(ChatModelConfig.API_KEY_MASK)
                .modelName("mtplx-v2")
                .build();
        ChatModelConfig resolvedSameOrigin = controller.resolveDebugConfig(
                ChatModelDebugReq.builder().modelId(1).config(sameOriginDraft).build(), admin);
        assertEquals("secret-real-key", resolvedSameOrigin.getApiKey());

        // 跨源修改 baseUrl 却仍带掩码：禁止沿用旧密钥，防止泄露给新主机
        ChatModelConfig crossOriginDraft = ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://127.0.0.1:9999/v1")
                .apiKey(ChatModelConfig.API_KEY_MASK)
                .modelName("mtplx")
                .build();
        assertThrows(InvalidArgumentException.class,
                () -> controller.resolveDebugConfig(
                        ChatModelDebugReq.builder().modelId(1).config(crossOriginDraft).build(),
                        admin));

        // 显式清空 apiKey 为空串：保持为空串，不得偷偷回填旧密钥
        ChatModelConfig clearedKeyDraft = ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://127.0.0.1:7787/v1")
                .apiKey("")
                .modelName("mtplx")
                .build();
        ChatModelConfig resolvedCleared = controller.resolveDebugConfig(
                ChatModelDebugReq.builder().modelId(1).config(clearedKeyDraft).build(), admin);
        assertEquals("", resolvedCleared.getApiKey());
    }

    @Test
    void newConnectionDraftRejectsMaskPlaceholder() {
        ChatModelService service = mock(ChatModelService.class);
        User admin = User.get(1L, "admin");
        ChatModelDebugController controller = new ChatModelDebugController(service);

        ChatModelConfig draft = ChatModelConfig.builder()
                .provider("OPEN_AI")
                .baseUrl("http://127.0.0.1:7787/v1")
                .apiKey(ChatModelConfig.API_KEY_MASK)
                .modelName("mtplx")
                .build();
        assertThrows(InvalidArgumentException.class,
                () -> controller.resolveDebugConfig(
                        ChatModelDebugReq.builder().config(draft).build(), admin));

        assertTrue(ChatModelDebugController.hasSameOrigin(
                "https://api.example.com/v1", "https://api.example.com:443/v2"));
        assertFalse(ChatModelDebugController.hasSameOrigin(
                "http://127.0.0.1:7787/v1", "http://127.0.0.1:7659/v1"));
    }
}
