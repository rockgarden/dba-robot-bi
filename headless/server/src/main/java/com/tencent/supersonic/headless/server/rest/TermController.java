package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.headless.api.pojo.request.MetaBatchReq;
import com.tencent.supersonic.headless.api.pojo.request.TermReq;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.api.pojo.response.TermResp;
import com.tencent.supersonic.headless.server.persistence.dataobject.TermDO;
import com.tencent.supersonic.headless.server.service.DomainService;
import com.tencent.supersonic.headless.server.service.TermService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.util.CollectionUtils;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;

@RestController
@RequestMapping("/api/semantic/term")
public class TermController {

    @Autowired
    private TermService termService;

    @Autowired
    private DomainService domainService;

    @Autowired
    private SemanticObjectPermissionChecker semanticObjectPermissionChecker;

    @PostMapping("/saveOrUpdate")
    public boolean saveOrUpdate(@RequestBody TermReq termReq, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireTermAdminForTermReq(user, termReq);
        termService.saveOrUpdate(termReq, user);
        return true;
    }

    @GetMapping
    public List<TermResp> getTerms(@RequestParam("domainId") Long domainId,
            @RequestParam(name = "queryKey", required = false) String queryKey) {
        return termService.getTerms(domainId, queryKey);
    }

    @Deprecated
    @DeleteMapping("/{id}")
    public boolean delete(@PathVariable("id") Long id, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        TermDO termDO = termService.getTerm(id);
        if (termDO != null) {
            requireTermAdmin(user, termDO.getCreatedBy(), termDO.getDomainId());
        }
        termService.delete(id);
        return true;
    }

    @PostMapping("/deleteBatch")
    public boolean deleteBatch(@RequestBody MetaBatchReq metaBatchReq, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        if (!CollectionUtils.isEmpty(metaBatchReq.getIds())) {
            for (Long id : metaBatchReq.getIds()) {
                TermDO termDO = termService.getTerm(id);
                if (termDO != null) {
                    requireTermAdmin(user, termDO.getCreatedBy(), termDO.getDomainId());
                }
            }
        }
        termService.deleteBatch(metaBatchReq);
        return true;
    }

    private String termCreatedBy(Long termId) {
        TermDO termDO = termService.getTerm(termId);
        return termDO == null ? null : termDO.getCreatedBy();
    }

    /** backend-fix-plan B3-3：术语无自有 admin 字段，挂所属 domain 管理面，更新时保留术语创建人自有权限。 */
    void requireTermAdminForTermReq(User user, TermReq termReq) {
        requireTermAdmin(user, termReq.getId() == null ? null : termCreatedBy(termReq.getId()),
                termReq.getDomainId());
    }

    /**
     * backend-fix-plan B3-3：术语管理权 = superAdmin ∨ 术语 createdBy ∨ 所属 domain 管理面
     * （domain.admins ∪ domain.createdBy，产品既有语义见 DomainServiceImpl.checkAdminPermission；
     * adminOrgs 由 checker 与用户组织求交）。domain 不存在时退化仅 superAdmin ∨ createdBy。
     */
    private void requireTermAdmin(User user, String termCreatedBy, Long domainId) {
        List<String> admins = new ArrayList<>();
        List<String> adminOrgs = new ArrayList<>();
        String createdBy = termCreatedBy;
        DomainResp domain = domainService.getDomain(domainId);
        if (domain != null) {
            if (domain.getAdmins() != null) {
                admins.addAll(domain.getAdmins());
            }
            if (StringUtils.hasText(domain.getCreatedBy())
                    && !admins.contains(domain.getCreatedBy())) {
                admins.add(domain.getCreatedBy());
            }
            if (domain.getAdminOrgs() != null) {
                adminOrgs.addAll(domain.getAdminOrgs());
            }
            if (!StringUtils.hasText(createdBy)) {
                createdBy = domain.getCreatedBy();
            }
        }
        semanticObjectPermissionChecker.requireAdmin(user, createdBy, admins, adminOrgs, "Term");
    }
}
