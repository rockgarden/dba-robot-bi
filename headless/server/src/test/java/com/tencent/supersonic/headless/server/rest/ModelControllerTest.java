package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.server.service.DomainService;
import com.tencent.supersonic.headless.server.service.ModelService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** backend-fix-plan B3-3 S2：Model 写路径对象授权接线回归。 */
class ModelControllerTest {

    private final ModelService modelService = mock(ModelService.class);
    private final DomainService domainService = mock(DomainService.class);
    private final SemanticObjectPermissionChecker checker =
            mock(SemanticObjectPermissionChecker.class);
    private final ModelController controller =
            new ModelController(modelService, domainService, checker);

    @Test
    void requireModelObjectAdminResolvesOwnAdminFields() {
        User user = User.get(2L, "alice");
        ModelResp model = new ModelResp();
        model.setCreatedBy("bob");
        model.setAdmins(Arrays.asList("bob"));
        model.setAdminOrgs(Arrays.asList("org-9"));

        controller.requireModelObjectAdmin(user, model);

        verify(checker).requireAdmin(eq(user), eq("bob"), eq(Arrays.asList("bob")),
                eq(Arrays.asList("org-9")), eq("Model"));
    }

    @Test
    void missingModelSkipsCheckKeepsLegacyNotFoundBehavior() {
        controller.requireModelObjectAdmin(User.get(2L, "alice"), null);
        verify(checker, never()).requireAdmin(any(), anyString(), any(), any(), anyString());
    }

    @Test
    void rejectionBlocksModelUpdate() {
        User user = User.get(2L, "alice");
        ModelResp model = new ModelResp();
        model.setCreatedBy("bob");
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Model admin permission required"))
                .when(checker).requireAdmin(eq(user), anyString(), any(), any(), anyString());

        assertThrows(ResponseStatusException.class,
                () -> controller.requireModelObjectAdmin(user, model));
    }

    @Test
    void createGateMergesDomainCreatorIntoAdminFace() {
        User user = User.get(2L, "alice");
        DomainResp domain = new DomainResp();
        domain.setCreatedBy("carol");
        domain.setAdmins(Arrays.asList("bob"));
        domain.setAdminOrgs(Arrays.asList("org-3"));
        when(domainService.getDomain(5L)).thenReturn(domain);

        controller.requireDomainAdminFace(user, 5L);

        verify(checker).requireAdmin(eq(user), isNull(), eq(Arrays.asList("bob", "carol")),
                eq(Arrays.asList("org-3")), eq("Domain"));
    }

    @Test
    void createGateSkipsMissingDomain() {
        when(domainService.getDomain(9L)).thenReturn(null);
        assertDoesNotThrow(() -> controller.requireDomainAdminFace(User.get(2L, "alice"), 9L));
        verify(checker, never()).requireAdmin(any(), anyString(), any(), any(), anyString());
    }
}
