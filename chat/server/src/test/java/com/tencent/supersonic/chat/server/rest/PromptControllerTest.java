package com.tencent.supersonic.chat.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.AccessException;
import com.tencent.supersonic.common.prompt.PromptProperties;
import com.tencent.supersonic.common.prompt.PromptRegistry;
import com.tencent.supersonic.common.prompt.PromptReloadResult;
import com.tencent.supersonic.common.prompt.PromptSource;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;
import org.mockito.Mockito;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;

class PromptControllerTest {

    @Test
    void catalogAllowsAuthenticatedUsersWhilePreviewAndReloadRequireSuperAdmin() {
        PromptController controller = new PromptController();
        PromptRegistry registry = new PromptRegistry(new PromptProperties());
        ReflectionTestUtils.setField(controller, "promptRegistry", registry);

        HttpServletRequest req = mock(HttpServletRequest.class);
        HttpServletResponse resp = mock(HttpServletResponse.class);

        User normalUser = new User(2L, "alice", "alice", "a@test.com", 0, null);
        User adminUser = new User(1L, "admin", "admin", "admin@test.com", 1, null);

        try (MockedStatic<UserHolder> holder =
                mockStatic(UserHolder.class, Mockito.CALLS_REAL_METHODS)) {
            // 1. 匿名/未登录用户访问 catalog/preview/reload 均被 401 AccessException 拦截
            holder.when(() -> UserHolder.findUser(req, resp)).thenReturn(null);
            assertThrows(AccessException.class, () -> controller.catalog(null, true, req, resp));
            assertThrows(AccessException.class, () -> controller.reload(req, resp));
            assertThrows(AccessException.class,
                    () -> controller.preview(new PromptController.PromptPreviewReq(), req, resp));

            // 2. 普通登录用户可读只读 catalog（含 template 与变量元数据），但 preview/reload 保持 403
            holder.when(() -> UserHolder.findUser(req, resp)).thenReturn(normalUser);
            Map<String, Object> normalCatalog = controller.catalog("en-us", true, req, resp);
            assertEquals("en-us", normalCatalog.get("requestedProfile"));
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> normalPrompts =
                    (List<Map<String, Object>>) normalCatalog.get("prompts");
            assertTrue(normalPrompts.size() >= 9);
            assertNotNull(normalPrompts.get(0).get("template"));
            assertNotNull(normalPrompts.get(0).get("requiredVariables"));
            assertNotNull(normalPrompts.get(0).get("optionalVariables"));
            assertFalse(normalPrompts.get(0).containsKey("location"));

            ResponseStatusException reloadForbidden = assertThrows(ResponseStatusException.class,
                    () -> controller.reload(req, resp));
            assertEquals(HttpStatus.FORBIDDEN, reloadForbidden.getStatusCode());

            PromptController.PromptPreviewReq normalPreview =
                    new PromptController.PromptPreviewReq();
            normalPreview.setPromptId("INTENT_ANALYSIS");
            ResponseStatusException previewForbidden = assertThrows(ResponseStatusException.class,
                    () -> controller.preview(normalPreview, req, resp));
            assertEquals(HttpStatus.FORBIDDEN, previewForbidden.getStatusCode());

            // 3. 超级管理员全部端点可用
            holder.when(() -> UserHolder.findUser(req, resp)).thenReturn(adminUser);
            Map<String, Object> catalog = controller.catalog("en-us", false, req, resp);
            assertEquals("en-us", catalog.get("requestedProfile"));
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> prompts = (List<Map<String, Object>>) catalog.get("prompts");
            assertTrue(prompts.size() >= 9);
            assertNotNull(prompts.get(0).get("location"));

            PromptController.PromptPreviewReq previewReq = new PromptController.PromptPreviewReq();
            previewReq.setPromptId("INTENT_ANALYSIS");
            previewReq.setProfile("en-us");
            previewReq.setVariables(Map.of("question", "top 5 products by sales"));
            PromptController.PromptPreviewResp previewResp =
                    controller.preview(previewReq, req, resp);
            assertEquals("INTENT_ANALYSIS", previewResp.getPromptId());
            assertEquals("en-us", previewResp.getProfile());
            assertEquals(PromptSource.BUILTIN_PROFILE, previewResp.getSource());
            assertTrue(previewResp.getRenderedText().contains("top 5 products by sales"));
            assertTrue(previewResp.getValidationErrors().isEmpty());

            // Draft validation catches undeclared variables
            PromptController.PromptPreviewReq draftReq = new PromptController.PromptPreviewReq();
            draftReq.setPromptId("INTENT_ANALYSIS");
            draftReq.setDraftTemplate("Draft {{question}} with {{unknown_var}}");
            draftReq.setVariables(Map.of("question", "hi"));
            PromptController.PromptPreviewResp draftResp = controller.preview(draftReq, req, resp);
            assertFalse(draftResp.getValidationErrors().isEmpty());

            PromptReloadResult reloadResult = controller.reload(req, resp);
            assertTrue(reloadResult.isSuccess());
        }
    }
}
