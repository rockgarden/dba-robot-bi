package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.headless.api.pojo.response.DataSetResp;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.server.service.DataSetService;
import com.tencent.supersonic.headless.server.service.DomainService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** backend-fix-plan B3-3 S1：DataSet 写路径对象授权接线回归。 */
class DataSetControllerTest {

    private final DataSetService dataSetService = mock(DataSetService.class);
    private final DomainService domainService = mock(DomainService.class);
    private final SemanticObjectPermissionChecker checker =
            mock(SemanticObjectPermissionChecker.class);
    private DataSetController controller;

    @BeforeEach
    void setUp() {
        controller = new DataSetController();
        ReflectionTestUtils.setField(controller, "dataSetService", dataSetService);
        ReflectionTestUtils.setField(controller, "domainService", domainService);
        ReflectionTestUtils.setField(controller, "semanticObjectPermissionChecker", checker);
    }

    @Test
    void requireDataSetAdminPassesOwnAdminFields() {
        User user = User.get(2L, "alice");
        DataSetResp dataSet = new DataSetResp();
        dataSet.setCreatedBy("bob");
        dataSet.setAdmins(Arrays.asList("bob", "alice"));
        dataSet.setAdminOrgs(Arrays.asList("org-9"));

        controller.requireDataSetAdmin(user, dataSet);

        verify(checker).requireAdmin(eq(user), eq("bob"), eq(Arrays.asList("bob", "alice")),
                eq(Arrays.asList("org-9")), eq("DataSet"));
    }

    @Test
    void createGateResolvesParentDomainAdminFace() {
        User user = User.get(2L, "alice");
        DomainResp domain = new DomainResp();
        domain.setCreatedBy("carol");
        domain.setAdmins(Arrays.asList("bob"));
        domain.setAdminOrgs(Arrays.asList("org-3"));
        when(domainService.getDomain(5L)).thenReturn(domain);

        controller.requireDomainAdmin(user, 5L);

        // 父对象托管：domain.createdBy 产品既有语义等价管理员，须并入 admins
        verify(checker).requireAdmin(eq(user), isNull(), eq(Arrays.asList("bob", "carol")),
                eq(Arrays.asList("org-3")), eq("Domain"));
    }

    @Test
    void createGateSkipsMissingDomain() {
        when(domainService.getDomain(9L)).thenReturn(null);
        controller.requireDomainAdmin(User.get(2L, "alice"), 9L);
        verify(checker, never()).requireAdmin(any(User.class), anyString(), any(), any(),
                anyString());
    }

    @Test
    void domainCreatorDeduplicatedInAdmins() {
        User user = User.get(2L, "alice");
        DomainResp domain = new DomainResp();
        domain.setCreatedBy("bob");
        domain.setAdmins(Arrays.asList("bob"));
        when(domainService.getDomain(7L)).thenReturn(domain);

        controller.requireDomainAdmin(user, 7L);

        verify(checker).requireAdmin(eq(user), isNull(), eq(Arrays.asList("bob")),
                ArgumentMatchers.any(), eq("Domain"));
    }

    @Test
    void emptyAdminFaceStillChecked() {
        // admin 空的存量 domain：管理面仅 createdBy+superAdmin（checker 语义），接线不得绕过
        when(domainService.getDomain(3L)).thenReturn(new DomainResp());
        assertDoesNotThrow(() -> controller.requireDomainAdmin(User.get(2L, "alice"), 3L));
        verify(checker).requireAdmin(any(User.class), isNull(), eq(Collections.emptyList()),
                ArgumentMatchers.any(), eq("Domain"));
    }
}
