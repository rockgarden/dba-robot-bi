package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.auth.api.authorization.service.SemanticObjectPermissionChecker;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.StatusEnum;
import com.tencent.supersonic.headless.api.pojo.MetaFilter;
import com.tencent.supersonic.headless.api.pojo.request.DataSetReq;
import com.tencent.supersonic.headless.api.pojo.response.DataSetAuthResp;
import com.tencent.supersonic.headless.api.pojo.response.DataSetResp;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.server.service.DataSetService;
import com.tencent.supersonic.headless.server.service.DomainService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

@RestController
@RequestMapping({"/api/semantic/dataSet","/openapi/semantic/dataSet"})
public class DataSetController {

    @Autowired
    private DataSetService dataSetService;

    @Autowired
    private DomainService domainService;

    @Autowired
    private SemanticObjectPermissionChecker semanticObjectPermissionChecker;

    @PostMapping("/mockDataSetDescription")
    public String mockDataSetDescription(
            @RequestBody com.tencent.supersonic.headless.api.pojo.request.DataSetDescMockReq req,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return dataSetService.mockDataSetDescription(req, user);
    }

    @PostMapping
    public DataSetResp save(@RequestBody DataSetReq dataSetReq, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        // backend-fix-plan B3-3 语义层对象授权：创建挂所属 domain 的管理权
        requireDomainAdmin(user, dataSetReq.getDomainId());
        return dataSetService.save(dataSetReq, user);
    }

    @PutMapping
    public DataSetResp update(@RequestBody DataSetReq dataSetReq, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireDataSetAdmin(user, dataSetService.getDataSet(dataSetReq.getId()));
        return dataSetService.update(dataSetReq, user);
    }

    @GetMapping("/{id}")
    public DataSetResp getDataSet(@PathVariable("id") Long id) {
        return dataSetService.getDataSet(id);
    }

    @GetMapping("/getDataSetList")
    public List<DataSetResp> getDataSetList(@RequestParam("domainId") Long domainId,
            @RequestParam(value = "name", required = false) String name) {
        List<Integer> statuCodeList =
                Arrays.asList(StatusEnum.ONLINE.getCode(), StatusEnum.OFFLINE.getCode());
        return dataSetService.getDataSetList(domainId, statuCodeList, name);
    }

    /**
     * 我的数据 - 全量数据集授权总览（按当前登录用户计算授权状态）。
     */
    @GetMapping("/myDataList")
    public List<DataSetAuthResp> getMyDataList(HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return dataSetService.getMyDataList(user);
    }

    @DeleteMapping("/{id}")
    public Boolean delete(@PathVariable("id") Long id, HttpServletRequest request,
            HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        requireDataSetAdmin(user, dataSetService.getDataSet(id));
        dataSetService.delete(id, user);
        return true;
    }

    /** backend-fix-plan B3-3 语义层对象授权（最小矩阵）：数据集自带 admins/adminOrg/createdBy。 */
    void requireDataSetAdmin(User user, DataSetResp dataSet) {
        semanticObjectPermissionChecker.requireAdmin(user, dataSet.getCreatedBy(),
                dataSet.getAdmins(), dataSet.getAdminOrgs(), "DataSet");
    }

    /**
     * 父对象托管校验：domain.admins 与 domain.createdBy（产品既有语义里创建人等价管理员，
     * 见 DomainServiceImpl.checkAdminPermission）共同构成 domain 管理面；adminOrgs 交给
     * checker 与用户组织求交。
     */
    void requireDomainAdmin(User user, Long domainId) {
        DomainResp domain = domainService.getDomain(domainId);
        if (domain == null) {
            return;
        }
        List<String> admins = domain.getAdmins() == null
                ? new ArrayList<>() : new ArrayList<>(domain.getAdmins());
        if (StringUtils.hasText(domain.getCreatedBy()) && !admins.contains(domain.getCreatedBy())) {
            admins.add(domain.getCreatedBy());
        }
        semanticObjectPermissionChecker.requireAdmin(user, null, admins,
                domain.getAdminOrgs(), "Domain");
    }
}
