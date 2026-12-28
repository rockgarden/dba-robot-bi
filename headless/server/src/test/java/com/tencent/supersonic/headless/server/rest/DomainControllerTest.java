package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.server.service.DomainService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

/** backend-fix-plan B3-3 S1：Domain 写路径对象授权接线回归。 */
class DomainControllerTest {

    private final DomainService domainService = mock(DomainService.class);
    private final SemanticObjectPermissionChecker checker =
            mock(SemanticObjectPermissionChecker.class);
    private final DomainController controller =
            new DomainController(domainService, checker);

    @Test
    void requireDomainObjectAdminResolvesOwnAdminFields() {
        User user = User.get(2L, "alice");
        DomainResp domain = new DomainResp();
        domain.setCreatedBy("bob");
        domain.setAdmins(Arrays.asList("bob"));
        domain.setAdminOrgs(Arrays.asList("org-9"));

        controller.requireDomainObjectAdmin(user, domain);

        verify(checker).requireAdmin(eq(user), eq("bob"), eq(Arrays.asList("bob")),
                eq(Arrays.asList("org-9")), eq("Domain"));
    }

    @Test
    void missingDomainSkipsCheckKeepsLegacyNotFoundBehavior() {
        controller.requireDomainObjectAdmin(User.get(2L, "alice"), null);
        verify(checker, never()).requireAdmin(any(), anyString(), any(), any(), anyString());
    }

    @Test
    void rejectionBlocksUpdate() {
        User user = User.get(2L, "alice");
        DomainResp domain = new DomainResp();
        domain.setCreatedBy("bob");
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Domain admin permission required"))
                .when(checker).requireAdmin(eq(user), anyString(), any(), any(), anyString());

        assertThrows(ResponseStatusException.class,
                () -> controller.requireDomainObjectAdmin(user, domain));
    }

    @Test
    void adminPassesThrough() {
        assertDoesNotThrow(() -> controller.requireDomainObjectAdmin(User.get(2L, "alice"),
                new DomainResp()));
        verify(checker).requireAdmin(any(User.class), any(), any(), any(),
                eq("Domain"));
    }
}
