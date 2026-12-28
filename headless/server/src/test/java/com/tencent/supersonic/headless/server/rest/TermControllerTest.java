package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.headless.api.pojo.request.TermReq;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.server.persistence.dataobject.TermDO;
import com.tencent.supersonic.headless.server.service.DomainService;
import com.tencent.supersonic.headless.server.service.TermService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Arrays;
import java.util.Collections;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** backend-fix-plan B3-3 S1：Term 写路径对象授权接线回归（术语无自有 admin，挂所属 domain 管理面）。 */
class TermControllerTest {

    private final TermService termService = mock(TermService.class);
    private final DomainService domainService = mock(DomainService.class);
    private final SemanticObjectPermissionChecker checker =
            mock(SemanticObjectPermissionChecker.class);
    private TermController controller;

    @BeforeEach
    void setUp() {
        controller = new TermController();
        ReflectionTestUtils.setField(controller, "termService", termService);
        ReflectionTestUtils.setField(controller, "domainService", domainService);
        ReflectionTestUtils.setField(controller, "semanticObjectPermissionChecker", checker);
    }

    private DomainResp domain(String createdBy, String... admins) {
        DomainResp domain = new DomainResp();
        domain.setCreatedBy(createdBy);
        domain.setAdmins(Arrays.asList(admins));
        domain.setAdminOrgs(Collections.emptyList());
        return domain;
    }

    @Test
    void createChecksDomainAdminFaceOnly() {
        when(domainService.getDomain(5L)).thenReturn(domain("carol", "bob"));

        TermReq req = new TermReq();
        req.setDomainId(5L);
        controller.requireTermAdminForTermReq(User.get(2L, "alice"), req);

        // 新建术语：创建人=domain 管理面（domain.createdBy 并入 admins）
        verify(checker).requireAdmin(any(User.class), eq("carol"), eq(Arrays.asList("bob", "carol")),
                eq(Collections.emptyList()), eq("Term"));
    }

    @Test
    void updateKeepsTermCreatorOwnRight() {
        when(domainService.getDomain(5L)).thenReturn(domain("carol", "bob"));
        TermDO termDO = new TermDO();
        termDO.setId(11L);
        termDO.setDomainId(5L);
        termDO.setCreatedBy("dan");
        when(termService.getTerm(11L)).thenReturn(termDO);

        TermReq req = new TermReq();
        req.setId(11L);
        req.setDomainId(5L);
        controller.requireTermAdminForTermReq(User.get(2L, "alice"), req);

        // 更新：术语创建人 dan 自有权利 ∨ domain 管理面（bob ∪ carol）
        verify(checker).requireAdmin(any(User.class), eq("dan"), eq(Arrays.asList("bob", "carol")),
                eq(Collections.emptyList()), eq("Term"));
    }

    @Test
    void danglingDomainDegradesToCreatorOrSuperAdmin() {
        when(domainService.getDomain(8L)).thenReturn(null);

        TermReq req = new TermReq();
        req.setDomainId(8L);
        controller.requireTermAdminForTermReq(User.get(2L, "alice"), req);

        verify(checker).requireAdmin(any(User.class), eq((String) null),
                eq(Collections.emptyList()), eq(Collections.emptyList()), eq("Term"));
    }

    @Test
    void updateWithUnknownTermIdFallsBackToDomainFace() {
        when(domainService.getDomain(5L)).thenReturn(domain("carol", "bob"));
        when(termService.getTerm(99L)).thenReturn(null);

        TermReq req = new TermReq();
        req.setId(99L);
        req.setDomainId(5L);
        controller.requireTermAdminForTermReq(User.get(2L, "alice"), req);

        verify(checker).requireAdmin(any(User.class), eq("carol"), eq(Arrays.asList("bob", "carol")),
                eq(Collections.emptyList()), eq("Term"));
    }

    @Test
    void adminFaceAlwaysIncludesObjectDescTerm() {
        when(domainService.getDomain(5L)).thenReturn(domain("carol", "bob"));

        TermReq req = new TermReq();
        req.setDomainId(5L);
        controller.requireTermAdminForTermReq(User.getDefaultUser(), req);

        verify(checker).requireAdmin(any(User.class), anyString(), anyList(), anyList(),
                ArgumentMatchers.eq("Term"));
    }
}
