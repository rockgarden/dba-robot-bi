package com.tencent.supersonic.auth.authorization.rest;

import com.tencent.supersonic.auth.api.authorization.pojo.AuthGroup;
import com.tencent.supersonic.auth.api.authorization.pojo.ModelAdminInfo;
import com.tencent.supersonic.auth.api.authorization.service.AuthService;
import com.tencent.supersonic.auth.api.authorization.service.ModelAdminInfoResolver;
import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** backend-fix-plan B3-3 S3：AuthGroup 写路径对象授权接线回归（挂所属 model 管理面）。 */
class AuthControllerTest {

    private final AuthService authService = mock(AuthService.class);
    private final ModelAdminInfoResolver resolver = mock(ModelAdminInfoResolver.class);
    private final SemanticObjectPermissionChecker checker =
            mock(SemanticObjectPermissionChecker.class);
    private final AuthController controller =
            new AuthController(authService, resolver, checker);

    private AuthGroup group(Long modelId) {
        AuthGroup group = new AuthGroup();
        group.setModelId(modelId);
        group.setName("b33group");
        return group;
    }

    @Test
    void groupAdminFaceResolvesModelAdminsMergingModelCreator() {
        ModelAdminInfo info = new ModelAdminInfo();
        info.setCreatedBy("carol");
        info.setAdmins(Arrays.asList("bob"));
        info.setAdminOrgs(Arrays.asList("org-3"));
        when(resolver.getModelAdminInfo(5L)).thenReturn(info);

        controller.requireAuthGroupAdmin(User.get(2L, "alice"), group(5L));

        verify(checker).requireAdmin(any(User.class), isNull(), eq(Arrays.asList("bob", "carol")),
                eq(Arrays.asList("org-3")), eq("AuthGroup"));
    }

    @Test
    void danglingModelDegradesToSuperAdminOnly() {
        when(resolver.getModelAdminInfo(9L)).thenReturn(null);

        controller.requireAuthGroupAdmin(User.get(2L, "alice"), group(9L));

        verify(checker).requireAdmin(any(User.class), isNull(), eq(Collections.emptyList()),
                eq(Collections.emptyList()), eq("AuthGroup"));
    }

    @Test
    void nullModelIdDegradesToSuperAdminOnly() {
        controller.requireAuthGroupAdmin(User.get(2L, "alice"), group(null));
        verify(checker).requireAdmin(any(User.class), isNull(), eq(Collections.emptyList()),
                eq(Collections.emptyList()), eq("AuthGroup"));
    }

    @Test
    void rejectionBlocksGroupWrite() {
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN,
                "AuthGroup admin permission required")).when(checker)
                .requireAdmin(any(User.class), isNull(), anyList(), anyList(), anyString());

        assertThrows(ResponseStatusException.class,
                () -> controller.requireAuthGroupAdmin(User.get(2L, "alice"), group(5L)));
    }
}
