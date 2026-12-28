package com.tencent.supersonic.auth.authorization.service;

import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.common.pojo.User;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** backend-fix-plan B3-3 最小授权矩阵回归：superAdmin ∨ createdBy ∨ admins ∋ user ∨ adminOrgs ∩ 用户组织。 */
class SemanticObjectPermissionCheckerImplTest {

    private final UserService userService = mock(UserService.class);
    private final SemanticObjectPermissionCheckerImpl checker =
            new SemanticObjectPermissionCheckerImpl(userService);

    @Test
    void superAdminPassesWithoutOtherConditions() {
        assertDoesNotThrow(() -> checker.requireAdmin(User.getDefaultUser(), "bob",
                Collections.emptyList(), Collections.emptyList(), "Domain"));
        verify(userService, never()).getUserAllOrgId("admin");
    }

    @Test
    void creatorPassesEvenWithEmptyAdmins() {
        // admin 字段为空的存量数据 = 仅 createdBy + superAdmin 可写（差异登记项）
        assertDoesNotThrow(() -> checker.requireAdmin(User.get(2L, "bob"), "bob",
                Collections.emptyList(), Collections.emptyList(), "Domain"));
    }

    @Test
    void adminsMemberPasses() {
        assertDoesNotThrow(() -> checker.requireAdmin(User.get(2L, "alice"), "bob",
                Arrays.asList("bob", "alice"), Collections.emptyList(), "Domain"));
    }

    @Test
    void adminOrgIntersectionPasses() {
        when(userService.getUserAllOrgId("alice"))
                .thenReturn(new HashSet<>(Collections.singletonList("org-1")));
        assertDoesNotThrow(() -> checker.requireAdmin(User.get(2L, "alice"), "bob",
                Collections.emptyList(), Arrays.asList("org-1", "org-2"), "Domain"));
    }

    @Test
    void orgNoIntersectionRejected() {
        when(userService.getUserAllOrgId("alice"))
                .thenReturn(new HashSet<>(Collections.singletonList("org-x")));
        ResponseStatusException e = assertThrows(ResponseStatusException.class,
                () -> checker.requireAdmin(User.get(2L, "alice"), "bob",
                        Collections.emptyList(), Arrays.asList("org-1", "org-2"), "Domain"));
        assertEquals(HttpStatus.FORBIDDEN, e.getStatusCode());
    }

    @Test
    void plainUserRejectedWith403AndObjectDesc() {
        ResponseStatusException e = assertThrows(ResponseStatusException.class,
                () -> checker.requireAdmin(User.get(2L, "alice"), "bob",
                        Arrays.asList("bob"), Collections.emptyList(), "Domain"));
        assertEquals(HttpStatus.FORBIDDEN, e.getStatusCode());
        assertEquals("Domain admin permission required", e.getReason());
    }

    @Test
    void nullUserRejected() {
        assertThrows(ResponseStatusException.class, () -> checker.requireAdmin(null, "bob",
                Arrays.asList("bob"), Collections.emptyList(), "Domain"));
    }

    @Test
    void visitUserNameStillSubjectToMatrix() {
        // UserHolder.findUser 无 token 时返回 visit 用户（非 null），不得误放行
        assertThrows(ResponseStatusException.class, () -> checker.requireAdmin(User.getVisitUser(),
                "bob", Arrays.asList("bob"), Collections.emptyList(), "DataSet"));
    }

    @Test
    void noAdminFieldsSkipsOrgLookup() {
        assertThrows(ResponseStatusException.class, () -> checker.requireAdmin(User.get(2L, "alice"),
                "bob", Collections.emptyList(), Collections.emptyList(), "Term"));
        verify(userService, never()).getUserAllOrgId("alice");
    }
}
