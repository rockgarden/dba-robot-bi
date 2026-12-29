package com.tencent.supersonic.headless.server.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.google.common.collect.Lists;
import com.google.common.collect.Sets;
import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.AuthType;
import com.tencent.supersonic.common.pojo.enums.StatusEnum;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.util.BeanMapper;
import com.tencent.supersonic.headless.api.pojo.request.DomainReq;
import com.tencent.supersonic.headless.api.pojo.request.DomainUpdateReq;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.server.persistence.dataobject.DataSetDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.DimensionDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.DomainDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.MetricDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.ModelDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.TermDO;
import com.tencent.supersonic.headless.server.persistence.mapper.DataSetDOMapper;
import com.tencent.supersonic.headless.server.persistence.mapper.DimensionDOMapper;
import com.tencent.supersonic.headless.server.persistence.mapper.MetricDOMapper;
import com.tencent.supersonic.headless.server.persistence.mapper.ModelDOMapper;
import com.tencent.supersonic.headless.server.persistence.mapper.TermMapper;
import com.tencent.supersonic.headless.server.persistence.repository.DomainRepository;
import com.tencent.supersonic.headless.server.service.DomainService;
import com.tencent.supersonic.headless.server.service.ModelService;
import com.tencent.supersonic.headless.server.utils.DomainConvert;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Queue;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@Slf4j
public class DomainServiceImpl implements DomainService {

    private static final int MAX_ICON_LENGTH = 64;
    private static final int MAX_DESCRIPTION_LENGTH = 500;

    private final DomainRepository domainRepository;
    private final ModelService modelService;
    private final UserService userService;
    private final DataSetDOMapper dataSetDOMapper;
    private final ModelDOMapper modelDOMapper;
    private final MetricDOMapper metricDOMapper;
    private final DimensionDOMapper dimensionDOMapper;
    private final TermMapper termMapper;

    @Autowired
    public DomainServiceImpl(DomainRepository domainRepository, @Lazy ModelService modelService,
            UserService userService, DataSetDOMapper dataSetDOMapper, ModelDOMapper modelDOMapper,
            MetricDOMapper metricDOMapper, DimensionDOMapper dimensionDOMapper,
            TermMapper termMapper) {
        this.domainRepository = domainRepository;
        this.modelService = modelService;
        this.userService = userService;
        this.dataSetDOMapper = dataSetDOMapper;
        this.modelDOMapper = modelDOMapper;
        this.metricDOMapper = metricDOMapper;
        this.dimensionDOMapper = dimensionDOMapper;
        this.termMapper = termMapper;
    }

    @Override
    public DomainResp createDomain(DomainReq domainReq, User user) {
        validateDescription(domainReq.getDescription());
        domainReq.setIcon(sanitizeAndValidateIcon(domainReq.getIcon()));
        DomainDO domainDO = DomainConvert.convert(domainReq, user);
        domainDO.setStatus(StatusEnum.ONLINE.getCode());
        domainRepository.createDomain(domainDO);
        return DomainConvert.convert(domainDO);
    }

    @Override
    public DomainResp updateDomain(DomainUpdateReq domainUpdateReq, User user) {
        domainUpdateReq.updatedBy(user.getName());
        validateDescription(domainUpdateReq.getDescription());
        String sanitizedIcon = sanitizeAndValidateIcon(domainUpdateReq.getIcon());
        domainUpdateReq.setIcon(sanitizedIcon);
        DomainDO domainDO = getDomainDO(domainUpdateReq.getId());
        BeanMapper.mapper(domainUpdateReq, domainDO);
        if (domainUpdateReq.getDescription() != null) {
            domainDO.setDescription(domainUpdateReq.getDescription());
        }
        if (sanitizedIcon != null) {
            domainDO.setIcon(sanitizedIcon);
        }
        if (domainUpdateReq.getAdmins() != null) {
            domainDO.setAdmin(String.join(",", domainUpdateReq.getAdmins()));
        }
        if (domainUpdateReq.getAdminOrgs() != null) {
            domainDO.setAdminOrg(String.join(",", domainUpdateReq.getAdminOrgs()));
        }
        if (domainUpdateReq.getViewers() != null) {
            domainDO.setViewer(String.join(",", domainUpdateReq.getViewers()));
        }
        if (domainUpdateReq.getViewOrgs() != null) {
            domainDO.setViewOrg(String.join(",", domainUpdateReq.getViewOrgs()));
        }
        domainRepository.updateDomain(domainDO);
        DomainResp updated = DomainConvert.convert(domainDO);
        if (updated != null) {
            populateDomainCounts(Collections.singletonList(updated));
        }
        return updated;
    }

    @Override
    public void deleteDomain(Long id) {
        List<ModelResp> modelResps = modelService.getModelByDomainIds(Lists.newArrayList(id));
        if (!CollectionUtils.isEmpty(modelResps)) {
            throw new RuntimeException("该主题域下还存在模型, 暂不能删除, 请确认");
        }
        List<DomainResp> domainList = getDomainListRaw();
        for (DomainResp domainResp : domainList) {
            if (id.equals(domainResp.getParentId())) {
                throw new RuntimeException("该主题域下还存在子主题域, 暂不能删除, 请确认");
            }
        }
        domainRepository.deleteDomain(id);
    }

    @Override
    public List<DomainResp> getDomainList() {
        List<DomainResp> domainResps = getDomainListRaw();
        populateDomainCounts(domainResps);
        return domainResps;
    }

    @Override
    public List<DomainResp> getDomainList(List<Long> domainIds) {
        List<DomainResp> filtered = getDomainListRaw().stream()
                .filter(domainDO -> domainIds.contains(domainDO.getId()))
                .collect(Collectors.toList());
        populateDomainCounts(filtered);
        return filtered;
    }

    @Override
    public List<DomainResp> getDomainListWithAdminAuth(User user) {
        List<DomainResp> allDomains = getDomainListRaw();
        Map<Long, DomainResp> rawDomainMap = allDomains.stream()
                .collect(Collectors.toMap(DomainResp::getId, a -> a, (k1, k2) -> k1));
        Set<DomainResp> domainWithAuthAll = getDomainAuthSetRaw(allDomains, user, AuthType.ADMIN);
        if (!CollectionUtils.isEmpty(domainWithAuthAll)) {
            List<Long> domainIds =
                    domainWithAuthAll.stream().map(DomainResp::getId).collect(Collectors.toList());
            domainWithAuthAll.addAll(getParentDomain(domainIds, rawDomainMap));
        }
        List<ModelResp> modelResps = modelService.getModelAuthList(user, null, AuthType.ADMIN);
        List<Long> domainIdsFromModel =
                modelResps.stream().map(ModelResp::getDomainId).collect(Collectors.toList());
        if (!CollectionUtils.isEmpty(modelResps)) {
            domainWithAuthAll.addAll(getParentDomain(domainIdsFromModel, rawDomainMap));
        }
        for (DomainResp domainResp : domainWithAuthAll) {
            if (domainIdsFromModel.contains(domainResp.getId())) {
                domainResp.setHasModel(true);
            }
        }
        List<DomainResp> result = new ArrayList<>(domainWithAuthAll).stream()
                .sorted(Comparator.comparingLong(DomainResp::getId)).collect(Collectors.toList());
        populateDomainCounts(result);
        return result;
    }

    @Override
    public Set<DomainResp> getDomainAuthSet(User user, AuthType authTypeEnum) {
        Set<DomainResp> domainWithAuth = getDomainAuthSetRaw(getDomainListRaw(), user, authTypeEnum);
        populateDomainCounts(new ArrayList<>(domainWithAuth));
        return domainWithAuth;
    }

    private Set<DomainResp> getDomainAuthSetRaw(List<DomainResp> domainResps, User user,
            AuthType authTypeEnum) {
        Set<String> orgIds = userService.getUserAllOrgId(user.getName());
        Set<DomainResp> domainWithAuth = Sets.newHashSet();
        if (authTypeEnum.equals(AuthType.ADMIN)) {
            domainWithAuth = domainResps.stream()
                    .filter(domainResp -> checkAdminPermission(orgIds, user, domainResp))
                    .collect(Collectors.toSet());
            return domainWithAuth.stream().peek(domainResp -> domainResp.setHasEditPermission(true))
                    .collect(Collectors.toSet());
        }
        if (authTypeEnum.equals(AuthType.VIEWER)) {
            domainWithAuth = domainResps.stream()
                    .filter(domainResp -> checkViewPermission(orgIds, user, domainResp))
                    .collect(Collectors.toSet());
        }

        return domainWithAuth;
    }

    private Set<DomainResp> getParentDomain(List<Long> ids, Map<Long, DomainResp> domainRespMap) {
        Set<DomainResp> domainSet = new HashSet<>();
        if (CollectionUtils.isEmpty(ids)) {
            return Sets.newHashSet(domainSet);
        }
        for (Long domainId : ids) {
            DomainResp domainResp = domainRespMap.get(domainId);
            while (domainResp != null) {
                domainSet.add(domainResp);
                domainResp = domainRespMap.get(domainResp.getParentId());
            }
        }
        return domainSet;
    }

    @Override
    public DomainResp getDomain(Long id) {
        Map<Long, String> fullDomainPathMap = getDomainFullPathMap();
        DomainResp domainResp = DomainConvert.convert(getDomainDO(id), fullDomainPathMap);
        if (domainResp != null) {
            populateDomainCounts(Collections.singletonList(domainResp));
        }
        return domainResp;
    }

    @Override
    public Map<Long, String> getDomainFullPath() {
        return getDomainFullPathMap();
    }

    private List<DomainResp> getDomainListRaw() {
        return convertList(domainRepository.getDomainList());
    }

    private List<DomainResp> convertList(List<DomainDO> domainDOS) {
        List<DomainResp> domainDescs = Lists.newArrayList();
        if (CollectionUtils.isEmpty(domainDOS)) {
            return domainDescs;
        }
        Map<Long, String> fullDomainPathMap = getDomainFullPath();
        return domainDOS.stream()
                .map(domainDO -> DomainConvert.convert(domainDO, fullDomainPathMap))
                .collect(Collectors.toList());
    }

    private void validateDescription(String description) {
        if (description != null && description.length() > MAX_DESCRIPTION_LENGTH) {
            throw new InvalidArgumentException(
                    "主题域描述长度不能超过 " + MAX_DESCRIPTION_LENGTH + " 个字符");
        }
    }

    private String sanitizeAndValidateIcon(String icon) {
        if (icon == null) {
            return null;
        }
        String trimmed = icon.trim();
        if (trimmed.isEmpty()) {
            return "";
        }
        if (trimmed.length() > MAX_ICON_LENGTH
                || trimmed.indexOf('<') >= 0
                || trimmed.indexOf('>') >= 0
                || trimmed.indexOf('"') >= 0
                || trimmed.indexOf('\'') >= 0
                || trimmed.chars().anyMatch(Character::isISOControl)) {
            throw new InvalidArgumentException("主题域图标格式非法");
        }
        return trimmed;
    }

    private void populateDomainCounts(List<DomainResp> domainResps) {
        if (CollectionUtils.isEmpty(domainResps)) {
            return;
        }
        List<Long> domainIds = domainResps.stream()
                .map(DomainResp::getId)
                .filter(Objects::nonNull)
                .distinct()
                .collect(Collectors.toList());
        if (domainIds.isEmpty()) {
            return;
        }

        Map<Long, Integer> datasetCountMap = new HashMap<>();
        Map<Long, Integer> modelCountMap = new HashMap<>();
        Map<Long, Integer> metricCountMap = new HashMap<>();
        Map<Long, Integer> dimensionCountMap = new HashMap<>();
        Map<Long, Integer> termCountMap = new HashMap<>();

        if (dataSetDOMapper != null) {
            QueryWrapper<DataSetDO> dsQuery = new QueryWrapper<DataSetDO>()
                    .select("domain_id")
                    .in("domain_id", domainIds)
                    .ne("status", StatusEnum.DELETED.getCode());
            List<DataSetDO> dataSets = dataSetDOMapper.selectList(dsQuery);
            if (!CollectionUtils.isEmpty(dataSets)) {
                for (DataSetDO ds : dataSets) {
                    if (ds != null && ds.getDomainId() != null) {
                        datasetCountMap.merge(ds.getDomainId(), 1, Integer::sum);
                    }
                }
            }
        }

        Map<Long, Long> modelIdToDomainId = new HashMap<>();
        if (modelDOMapper != null) {
            QueryWrapper<ModelDO> modelQuery = new QueryWrapper<ModelDO>()
                    .select("id", "domain_id")
                    .in("domain_id", domainIds)
                    .ne("status", StatusEnum.DELETED.getCode());
            List<ModelDO> models = modelDOMapper.selectList(modelQuery);
            if (!CollectionUtils.isEmpty(models)) {
                for (ModelDO model : models) {
                    if (model != null && model.getDomainId() != null) {
                        modelCountMap.merge(model.getDomainId(), 1, Integer::sum);
                        if (model.getId() != null) {
                            modelIdToDomainId.put(model.getId(), model.getDomainId());
                        }
                    }
                }
            }
        }

        if (!modelIdToDomainId.isEmpty()) {
            Set<Long> modelIds = modelIdToDomainId.keySet();
            if (metricDOMapper != null) {
                QueryWrapper<MetricDO> metricQuery = new QueryWrapper<MetricDO>()
                        .select("model_id")
                        .in("model_id", modelIds)
                        .ne("status", StatusEnum.DELETED.getCode());
                List<MetricDO> metrics = metricDOMapper.selectList(metricQuery);
                if (!CollectionUtils.isEmpty(metrics)) {
                    for (MetricDO metric : metrics) {
                        if (metric != null && metric.getModelId() != null) {
                            Long domainId = modelIdToDomainId.get(metric.getModelId());
                            if (domainId != null) {
                                metricCountMap.merge(domainId, 1, Integer::sum);
                            }
                        }
                    }
                }
            }
            if (dimensionDOMapper != null) {
                QueryWrapper<DimensionDO> dimQuery = new QueryWrapper<DimensionDO>()
                        .select("model_id")
                        .in("model_id", modelIds)
                        .ne("status", StatusEnum.DELETED.getCode());
                List<DimensionDO> dimensions = dimensionDOMapper.selectList(dimQuery);
                if (!CollectionUtils.isEmpty(dimensions)) {
                    for (DimensionDO dimension : dimensions) {
                        if (dimension != null && dimension.getModelId() != null) {
                            Long domainId = modelIdToDomainId.get(dimension.getModelId());
                            if (domainId != null) {
                                dimensionCountMap.merge(domainId, 1, Integer::sum);
                            }
                        }
                    }
                }
            }
        }

        if (termMapper != null) {
            QueryWrapper<TermDO> termQuery = new QueryWrapper<TermDO>()
                    .select("domain_id")
                    .in("domain_id", domainIds);
            List<TermDO> terms = termMapper.selectList(termQuery);
            if (!CollectionUtils.isEmpty(terms)) {
                for (TermDO term : terms) {
                    if (term != null && term.getDomainId() != null) {
                        termCountMap.merge(term.getDomainId(), 1, Integer::sum);
                    }
                }
            }
        }

        for (DomainResp resp : domainResps) {
            Long did = resp.getId();
            resp.setDatasetCount(did == null ? 0 : datasetCountMap.getOrDefault(did, 0));
            resp.setModelCount(did == null ? 0 : modelCountMap.getOrDefault(did, 0));
            resp.setMetricCount(did == null ? 0 : metricCountMap.getOrDefault(did, 0));
            resp.setDimensionCount(did == null ? 0 : dimensionCountMap.getOrDefault(did, 0));
            resp.setTermCount(did == null ? 0 : termCountMap.getOrDefault(did, 0));
        }
    }

    @Override
    public Map<Long, DomainResp> getDomainMap() {
        return getDomainList().stream()
                .collect(Collectors.toMap(DomainResp::getId, a -> a, (k1, k2) -> k1));
    }

    @Override
    public List<DomainDO> getDomainByBizName(String bizName) {
        return domainRepository.getDomainByBizName(bizName);
    }

    @Override
    public Set<DomainResp> getDomainChildren(List<Long> domainIds) {
        Set<DomainResp> childDomains = new HashSet<>();
        if (CollectionUtils.isEmpty(domainIds)) {
            return childDomains;
        }
        Map<Long, DomainResp> allDomainMap = getDomainMap();
        for (Long domainId : domainIds) {
            DomainResp domain = allDomainMap.get(domainId);
            if (domain != null) {
                childDomains.add(domain);
                Queue<DomainResp> queue = new LinkedList<>();
                queue.add(domain);
                while (!queue.isEmpty()) {
                    DomainResp currentDomain = queue.poll();
                    for (DomainResp child : allDomainMap.values()) {
                        if (Objects.equals(child.getParentId(), currentDomain.getId())) {
                            childDomains.add(child);
                            queue.add(child);
                        }
                    }
                }
            }
        }
        return childDomains;
    }

    public Map<Long, String> getDomainFullPathMap() {
        Map<Long, String> domainFullPathMap = new HashMap<>();
        List<DomainDO> domainDOList = domainRepository.getDomainList();
        Map<Long, DomainDO> domainDOMap = domainDOList.stream()
                .collect(Collectors.toMap(DomainDO::getId, a -> a, (k1, k2) -> k1));
        for (DomainDO domainDO : domainDOList) {
            final Long domainId = domainDO.getId();
            StringBuilder fullPath = new StringBuilder(domainDO.getBizName() + "/");
            Long parentId = domainDO.getParentId();
            while (parentId != null && parentId > 0) {
                domainDO = domainDOMap.get(parentId);
                if (domainDO == null) {
                    String message = String.format("get domain : %s failed", parentId);
                    throw new RuntimeException(message);
                }
                fullPath.insert(0, domainDO.getBizName() + "/");
                parentId = domainDO.getParentId();
            }
            domainFullPathMap.put(domainId, fullPath.toString());
        }
        return domainFullPathMap;
    }

    protected DomainDO getDomainDO(Long id) {
        return domainRepository.getDomainById(id);
    }

    private boolean checkAdminPermission(Set<String> orgIds, User user, DomainResp domainResp) {
        List<String> admins = domainResp.getAdmins();
        List<String> adminOrgs = domainResp.getAdminOrgs();
        if (user.isSuperAdmin()) {
            return true;
        }
        if (admins.contains(user.getName()) || domainResp.getCreatedBy().equals(user.getName())) {
            return true;
        }
        if (CollectionUtils.isEmpty(adminOrgs)) {
            return false;
        }
        for (String orgId : orgIds) {
            if (adminOrgs.contains(orgId)) {
                return true;
            }
        }
        return false;
    }

    private boolean checkViewPermission(Set<String> orgIds, User user, DomainResp domainResp) {
        if (checkAdminPermission(orgIds, user, domainResp)) {
            return true;
        }
        List<String> viewers = domainResp.getViewers();
        List<String> viewOrgs = domainResp.getViewOrgs();
        if (domainResp.openToAll()) {
            return true;
        }
        if (viewers.contains(user.getName())) {
            return true;
        }
        if (CollectionUtils.isEmpty(viewOrgs)) {
            return false;
        }
        for (String orgId : orgIds) {
            if (viewOrgs.contains(orgId)) {
                return true;
            }
        }
        return false;
    }
}
