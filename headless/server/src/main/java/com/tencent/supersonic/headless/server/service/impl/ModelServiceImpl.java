package com.tencent.supersonic.headless.server.service.impl;

import com.google.common.collect.Lists;
import com.tencent.supersonic.auth.api.authentication.service.UserService;
import com.tencent.supersonic.common.pojo.*;
import com.tencent.supersonic.common.pojo.enums.AuthType;
import com.tencent.supersonic.common.pojo.enums.EventType;
import com.tencent.supersonic.common.pojo.enums.ReturnCode;
import com.tencent.supersonic.common.pojo.enums.StatusEnum;
import com.tencent.supersonic.common.pojo.enums.TypeEnums;
import com.tencent.supersonic.common.pojo.exception.CommonException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.prompt.PromptScopeContext;
import com.tencent.supersonic.common.util.JsonUtil;
import com.tencent.supersonic.headless.api.pojo.*;
import com.tencent.supersonic.headless.api.pojo.enums.DimensionType;
import com.tencent.supersonic.headless.api.pojo.enums.MetricDefineType;
import com.tencent.supersonic.headless.api.pojo.request.*;
import com.tencent.supersonic.headless.api.pojo.response.*;
import com.tencent.supersonic.headless.core.utils.SqlVariableParseUtils;
import com.tencent.supersonic.headless.server.modeller.SemanticModeller;
import com.tencent.supersonic.headless.server.persistence.dataobject.DateInfoDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.DimensionDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.MetricDO;
import com.tencent.supersonic.headless.server.persistence.dataobject.ModelDO;
import com.tencent.supersonic.headless.server.persistence.repository.DateInfoRepository;
import com.tencent.supersonic.headless.server.persistence.repository.ModelRepository;
import com.tencent.supersonic.headless.server.pojo.ModelFilter;
import com.tencent.supersonic.headless.server.service.*;
import com.tencent.supersonic.headless.server.utils.AliasGenerateHelper;
import com.tencent.supersonic.headless.server.utils.CoreComponentFactory;
import com.tencent.supersonic.headless.server.utils.ManualCorrectionKeys;
import com.tencent.supersonic.headless.server.utils.ModelConverter;
import com.tencent.supersonic.headless.server.utils.NameCheckUtils;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.slf4j.MDC;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.CollectionUtils;

import java.sql.SQLException;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static com.tencent.supersonic.common.pojo.DimensionConstants.DIMENSION_TIME_FORMAT;

@Service
@Slf4j
public class ModelServiceImpl implements ModelService {

    private final ModelRepository modelRepository;

    private final DatabaseService databaseService;

    private final DimensionService dimensionService;

    private final MetricService metricService;

    private final DomainService domainService;

    private final UserService userService;

    private final DataSetService dataSetService;

    private final DateInfoRepository dateInfoRepository;

    private final ModelRelaService modelRelaService;

    private final ApplicationEventPublisher eventPublisher;

    private static final int SMART_FILL_SAMPLE_ROWS = 5;
    private static final int SMART_FILL_CONCURRENCY = 4;
    private static final Pattern SAFE_TABLE_IDENT_PATTERN =
            Pattern.compile("^[a-zA-Z0-9_`\"\\-\\.]+$");
    private static final Pattern SIMPLE_FROM_TABLE_PATTERN =
            Pattern.compile("(?is)\\bfrom\\s+([a-zA-Z0-9_`\"\\.]+)\\b");
    private static final Pattern JOIN_KEYWORD_PATTERN =
            Pattern.compile("(?is)\\bjoin\\b");

    @Autowired
    private AliasGenerateHelper aliasGenerateHelper;

    ExecutorService executor =
            new ThreadPoolExecutor(0, 5, 5L, TimeUnit.SECONDS, new LinkedBlockingQueue<>());

    private final ThreadPoolExecutor smartFillExecutor = createSmartFillExecutor();

    private static ThreadPoolExecutor createSmartFillExecutor() {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                SMART_FILL_CONCURRENCY, SMART_FILL_CONCURRENCY, 30L, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>(), r -> {
                    Thread t = new Thread(r, "model-smart-fill");
                    t.setDaemon(true);
                    return t;
                });
        pool.allowCoreThreadTimeOut(true);
        return pool;
    }

    public ModelServiceImpl(ModelRepository modelRepository, DatabaseService databaseService,
            @Lazy DimensionService dimensionService, @Lazy MetricService metricService,
            DomainService domainService, UserService userService, DataSetService dataSetService,
            DateInfoRepository dateInfoRepository, ModelRelaService modelRelaService,
            ApplicationEventPublisher eventPublisher) {
        this.modelRepository = modelRepository;
        this.databaseService = databaseService;
        this.dimensionService = dimensionService;
        this.metricService = metricService;
        this.domainService = domainService;
        this.userService = userService;
        this.dataSetService = dataSetService;
        this.dateInfoRepository = dateInfoRepository;
        this.modelRelaService = modelRelaService;
        this.eventPublisher = eventPublisher;
    }

    @Override
    public String mockModelDescription(ModelDescReq req, User user) {
        if (req == null) {
            throw new InvalidArgumentException("模型信息不能为空");
        }

        boolean hasDraftFields = !CollectionUtils.isEmpty(req.getDimensions())
                || !CollectionUtils.isEmpty(req.getMetrics())
                || !CollectionUtils.isEmpty(req.getIdentifiers())
                || !CollectionUtils.isEmpty(req.getMeasures());

        // 1) 若传入 modelId，从 ModelDO 补充模型基本信息与 ModelDetail（物理表名、主外键标识、原始度量）
        if (req.getModelId() != null && modelRepository != null) {
            try {
                ModelDO modelDO = modelRepository.getModelById(req.getModelId());
                if (modelDO != null) {
                    if (StringUtils.isBlank(req.getName())) {
                        req.setName(modelDO.getName());
                    }
                    if (StringUtils.isBlank(req.getBizName())) {
                        req.setBizName(modelDO.getBizName());
                    }
                    if (StringUtils.isNotBlank(modelDO.getModelDetail())) {
                        ModelDetail detail = JsonUtil.toObject(modelDO.getModelDetail(), ModelDetail.class);
                        if (detail != null) {
                            if (StringUtils.isBlank(req.getTableName())
                                    && StringUtils.isNotBlank(detail.getTableQuery())) {
                                req.setTableName(detail.getTableQuery().trim());
                            }
                            if (CollectionUtils.isEmpty(req.getIdentifiers())
                                    && !CollectionUtils.isEmpty(detail.getIdentifiers())) {
                                req.setIdentifiers(new ArrayList<>(detail.getIdentifiers()));
                            }
                            if (CollectionUtils.isEmpty(req.getMeasures())
                                    && !CollectionUtils.isEmpty(detail.getMeasures())) {
                                req.setMeasures(new ArrayList<>(detail.getMeasures()));
                            }
                        }
                    }
                }
            } catch (Exception e) {
                log.warn("Failed to load model detail for modelId={} in mockModelDescription",
                        req.getModelId(), e);
            }
        }

        if (StringUtils.isBlank(req.getName())) {
            throw new InvalidArgumentException("请先输入模型名称");
        }

        // 2) 若有 modelId 且未携带向导实时草稿维指，则查询模型下在线维度与在线指标（排除已下线字段）
        if (req.getModelId() != null && !hasDraftFields) {
            MetaFilter metaFilter = new MetaFilter();
            metaFilter.setModelIds(Lists.newArrayList(req.getModelId()));
            metaFilter.setStatus(StatusEnum.ONLINE.getCode());

            List<DimensionResp> dimensions = dimensionService.getDimensions(metaFilter);
            List<MetricResp> metrics = metricService.getMetrics(metaFilter);
            req.setDimensions(dimensions != null ? new ArrayList<>(dimensions) : new ArrayList<>());
            req.setMetrics(metrics != null ? new ArrayList<>(metrics) : new ArrayList<>());
        } else {
            if (req.getDimensions() == null) {
                req.setDimensions(new ArrayList<>());
            }
            if (req.getMetrics() == null) {
                req.setMetrics(new ArrayList<>());
            }
        }

        boolean hasUnpublishedMeasures = !CollectionUtils.isEmpty(req.getMeasures())
                && req.getMeasures().stream()
                .anyMatch(m -> m != null && !Integer.valueOf(1).equals(m.getIsCreateMetric()));
        boolean hasAnyField = !req.getDimensions().isEmpty()
                || !req.getMetrics().isEmpty()
                || !CollectionUtils.isEmpty(req.getIdentifiers())
                || hasUnpublishedMeasures;
        if (!hasAnyField) {
            throw new InvalidArgumentException(
                    "当前模型暂无可用的在线维度、指标、标识或度量，请先配置模型字段后再使用智能填充");
        }

        log.info("mockModelDescription: modelId={}, draftMode={}, name={}, bizName={}, dimCount={}, metricCount={}, idCount={}, measureCount={}",
                req.getModelId(), hasDraftFields, req.getName(), req.getBizName(),
                req.getDimensions().size(), req.getMetrics().size(),
                req.getIdentifiers() != null ? req.getIdentifiers().size() : 0,
                req.getMeasures() != null ? req.getMeasures().size() : 0);

        // 3) 调用 LLM 生成描述并透出明确异常
        try {
            String generated = aliasGenerateHelper.generateModelDescription(req);
            if (StringUtils.isBlank(generated)) {
                throw new CommonException(ReturnCode.SYSTEM_ERROR.getCode(),
                        "智能生成模型描述失败：大模型返回空内容，请检查系统默认大模型配置");
            }
            return generated;
        } catch (InvalidArgumentException | CommonException e) {
            throw e;
        } catch (Exception e) {
            log.error("mockModelDescription failed, modelId={}", req.getModelId(), e);
            throw new CommonException(ReturnCode.SYSTEM_ERROR.getCode(),
                    "智能生成模型描述失败：" + StringUtils.defaultIfBlank(e.getMessage(),
                            e.getClass().getSimpleName()));
        }
    }

    @Override
    @Transactional
    public ModelResp createModel(ModelReq modelReq, User user) throws Exception {
        // checkParams(modelReq);
        ModelDO modelDO = ModelConverter.convert(modelReq, user);
        modelRepository.createModel(modelDO);
        // create or update dimension
        List<DimensionReq> dimensionReqs = ModelConverter.convertDimensionList(modelDO);
        dimensionService.alterDimensionBatch(dimensionReqs, modelDO.getId(), user);
        // create or update metric
        List<MetricReq> metricReqs = ModelConverter.convertMetricList(modelDO);
        metricService.alterMetricBatch(metricReqs, modelDO.getId(), user);
        sendEvent(modelDO, EventType.ADD, user);
        return ModelConverter.convert(modelDO);
    }

    @Override
    public List<ModelResp> createModel(ModelBuildReq modelBuildReq, User user) throws Exception {
        List<ModelResp> modelResps = Lists.newArrayList();
        Map<String, ModelSchema> modelSchemaMap = buildModelSchema(modelBuildReq);
        for (Map.Entry<String, ModelSchema> entry : modelSchemaMap.entrySet()) {
            ModelReq modelReq =
                    ModelConverter.convert(entry.getValue(), modelBuildReq, entry.getKey());
            ModelResp modelResp = createModel(modelReq, user);
            modelResps.add(modelResp);
        }
        return modelResps;
    }

    @Override
    @Transactional
    public ModelResp updateModel(ModelReq modelReq, User user) throws Exception {
        // Comment out below checks for now, they seem unnecessary and
        // lead to unexpected exception in updating model
        /*
         * checkParams(modelReq); checkRelations(modelReq);
         */
        ModelDO modelDO = modelRepository.getModelById(modelReq.getId());
        ModelDetail oldModelDetail = StringUtils.isNotBlank(modelDO.getModelDetail())
                ? JsonUtil.toObject(modelDO.getModelDetail(), ModelDetail.class)
                : null;
        ModelConverter.convert(modelDO, modelReq, user);
        modelRepository.updateModel(modelDO);
        // create or update dimension
        List<DimensionReq> dimensionReqs = ModelConverter.convertDimensionList(modelDO);
        dimensionService.alterDimensionBatch(dimensionReqs, modelDO.getId(), user);
        // create or update metric
        List<MetricReq> metricReqs = ModelConverter.convertMetricList(modelDO);
        metricService.alterMetricBatch(metricReqs, modelDO.getId(), user);
        // 同步向导/编辑态中显式更新且未锁定的已有维指描述与别名到 s2_dimension / s2_metric
        syncChangedMetadataToExistingDimsAndMetrics(modelDO, oldModelDetail, user);
        sendEvent(modelDO, EventType.UPDATE, user);
        return ModelConverter.convert(modelDO);
    }

    private void syncChangedMetadataToExistingDimsAndMetrics(ModelDO modelDO,
            ModelDetail oldModelDetail, User user) {
        if (modelDO == null || modelDO.getId() == null
                || StringUtils.isBlank(modelDO.getModelDetail())
                || dimensionService == null || metricService == null) {
            return;
        }
        ModelDetail newModelDetail = JsonUtil.toObject(modelDO.getModelDetail(), ModelDetail.class);
        if (newModelDetail == null) {
            return;
        }
        Map<String, Dimension> oldDimMap = new HashMap<>();
        if (oldModelDetail != null && !CollectionUtils.isEmpty(oldModelDetail.getDimensions())) {
            for (Dimension d : oldModelDetail.getDimensions()) {
                if (d != null && StringUtils.isNotBlank(d.getBizName())) {
                    oldDimMap.put(d.getBizName().trim().toLowerCase(), d);
                }
            }
        }
        Map<String, Identify> oldIdMap = new HashMap<>();
        if (oldModelDetail != null && !CollectionUtils.isEmpty(oldModelDetail.getIdentifiers())) {
            for (Identify id : oldModelDetail.getIdentifiers()) {
                if (id != null && StringUtils.isNotBlank(id.getBizName())) {
                    oldIdMap.put(id.getBizName().trim().toLowerCase(), id);
                }
            }
        }
        Map<String, Measure> oldMeasureMap = new HashMap<>();
        if (oldModelDetail != null && !CollectionUtils.isEmpty(oldModelDetail.getMeasures())) {
            for (Measure m : oldModelDetail.getMeasures()) {
                if (m != null && StringUtils.isNotBlank(m.getBizName())) {
                    oldMeasureMap.put(m.getBizName().trim().toLowerCase(), m);
                }
            }
        }

        // 收集本次显式变更了 description 或 alias 的维度/标识
        Map<String, String[]> changedDimMeta = new LinkedHashMap<>();
        if (!CollectionUtils.isEmpty(newModelDetail.getDimensions())) {
            for (Dimension d : newModelDetail.getDimensions()) {
                if (d == null || StringUtils.isBlank(d.getBizName())) {
                    continue;
                }
                String key = d.getBizName().trim().toLowerCase();
                Dimension old = oldDimMap.get(key);
                String nextDesc = StringUtils.trimToNull(d.getDescription());
                String nextAlias = StringUtils.trimToNull(d.getAlias());
                String oldDesc = old != null ? StringUtils.trimToNull(old.getDescription()) : null;
                String oldAlias = old != null ? StringUtils.trimToNull(old.getAlias()) : null;
                boolean descChanged = nextDesc != null && !StringUtils.equals(nextDesc, oldDesc);
                boolean aliasChanged = nextAlias != null && !StringUtils.equals(nextAlias, oldAlias);
                if (descChanged || aliasChanged) {
                    changedDimMeta.put(key,
                            new String[] {descChanged ? nextDesc : null,
                                    aliasChanged ? nextAlias : null});
                }
            }
        }
        if (!CollectionUtils.isEmpty(newModelDetail.getIdentifiers())) {
            for (Identify id : newModelDetail.getIdentifiers()) {
                if (id == null || StringUtils.isBlank(id.getBizName())) {
                    continue;
                }
                String key = id.getBizName().trim().toLowerCase();
                Identify old = oldIdMap.get(key);
                String nextDesc = StringUtils.trimToNull(id.getDescription());
                String nextAlias = StringUtils.trimToNull(id.getAlias());
                String oldDesc = old != null ? StringUtils.trimToNull(old.getDescription()) : null;
                String oldAlias = old != null ? StringUtils.trimToNull(old.getAlias()) : null;
                boolean descChanged = nextDesc != null && !StringUtils.equals(nextDesc, oldDesc);
                boolean aliasChanged = nextAlias != null && !StringUtils.equals(nextAlias, oldAlias);
                if (descChanged || aliasChanged) {
                    changedDimMeta.put(key,
                            new String[] {descChanged ? nextDesc : null,
                                    aliasChanged ? nextAlias : null});
                }
            }
        }

        // 收集本次显式变更了 description 或 alias 的度量/指标
        Map<String, String[]> changedMetricMeta = new LinkedHashMap<>();
        if (!CollectionUtils.isEmpty(newModelDetail.getMeasures())) {
            for (Measure m : newModelDetail.getMeasures()) {
                if (m == null || StringUtils.isBlank(m.getBizName())) {
                    continue;
                }
                String key = m.getBizName().trim().toLowerCase();
                Measure old = oldMeasureMap.get(key);
                String nextDesc = StringUtils.trimToNull(m.getDescription());
                String nextAlias = StringUtils.trimToNull(m.getAlias());
                String oldDesc = old != null ? StringUtils.trimToNull(old.getDescription()) : null;
                String oldAlias = old != null ? StringUtils.trimToNull(old.getAlias()) : null;
                boolean descChanged = nextDesc != null && !StringUtils.equals(nextDesc, oldDesc);
                boolean aliasChanged = nextAlias != null && !StringUtils.equals(nextAlias, oldAlias);
                if (descChanged || aliasChanged) {
                    changedMetricMeta.put(key,
                            new String[] {descChanged ? nextDesc : null,
                                    aliasChanged ? nextAlias : null});
                }
            }
        }

        if (changedDimMeta.isEmpty() && changedMetricMeta.isEmpty()) {
            return;
        }

        MetaFilter filter = new MetaFilter();
        filter.setModelIds(Lists.newArrayList(modelDO.getId()));

        if (!changedDimMeta.isEmpty()) {
            List<DimensionResp> savedDims = dimensionService.getDimensions(filter);
            if (!CollectionUtils.isEmpty(savedDims)) {
                for (DimensionResp saved : savedDims) {
                    if (saved == null || saved.getId() == null
                            || StringUtils.isBlank(saved.getBizName())) {
                        continue;
                    }
                    String[] patch = changedDimMeta.get(saved.getBizName().trim().toLowerCase());
                    if (patch == null) {
                        continue;
                    }
                    String targetDesc = patch[0];
                    String targetAlias = patch[1];
                    boolean applyDesc = targetDesc != null
                            && !isManuallyCorrected(saved.getExt(), ManualCorrectionKeys.DESCRIPTION)
                            && !StringUtils.equals(targetDesc, StringUtils.trimToNull(saved.getDescription()));
                    boolean applyAlias = targetAlias != null
                            && !isManuallyCorrected(saved.getExt(), ManualCorrectionKeys.ALIAS)
                            && !StringUtils.equals(targetAlias, StringUtils.trimToNull(saved.getAlias()));
                    if (!applyDesc && !applyAlias) {
                        continue;
                    }
                    try {
                        DimensionReq updateReq = new DimensionReq();
                        BeanUtils.copyProperties(saved, updateReq);
                        if (saved.getType() != null) {
                            updateReq.setType(saved.getType().name());
                        }
                        if (applyDesc) {
                            updateReq.setDescription(targetDesc);
                        }
                        if (applyAlias) {
                            updateReq.setAlias(targetAlias);
                        }
                        dimensionService.updateDimension(updateReq, user);
                    } catch (Exception e) {
                        log.warn("Failed to sync updated metadata to existing dimension id={}, bizName={}",
                                saved.getId(), saved.getBizName(), e);
                    }
                }
            }
        }

        if (!changedMetricMeta.isEmpty()) {
            List<MetricResp> savedMetrics = metricService.getMetrics(filter);
            if (!CollectionUtils.isEmpty(savedMetrics)) {
                for (MetricResp saved : savedMetrics) {
                    if (saved == null || saved.getId() == null) {
                        continue;
                    }
                    String[] patch = null;
                    if (StringUtils.isNotBlank(saved.getBizName())) {
                        patch = changedMetricMeta.get(saved.getBizName().trim().toLowerCase());
                    }
                    if (patch == null
                            && saved.getMetricDefineByMeasureParams() != null
                            && StringUtils.isNotBlank(saved.getMetricDefineByMeasureParams().getExpr())) {
                        patch = changedMetricMeta.get(
                                saved.getMetricDefineByMeasureParams().getExpr().trim().toLowerCase());
                    }
                    if (patch == null) {
                        continue;
                    }
                    String targetDesc = patch[0];
                    String targetAlias = patch[1];
                    boolean applyDesc = targetDesc != null
                            && !isManuallyCorrected(saved.getExt(), ManualCorrectionKeys.DESCRIPTION)
                            && !StringUtils.equals(targetDesc, StringUtils.trimToNull(saved.getDescription()));
                    boolean applyAlias = targetAlias != null
                            && !isManuallyCorrected(saved.getExt(), ManualCorrectionKeys.ALIAS)
                            && !StringUtils.equals(targetAlias, StringUtils.trimToNull(saved.getAlias()));
                    if (!applyDesc && !applyAlias) {
                        continue;
                    }
                    try {
                        MetricReq updateReq = new MetricReq();
                        BeanUtils.copyProperties(saved, updateReq);
                        if (applyDesc) {
                            updateReq.setDescription(targetDesc);
                        }
                        if (applyAlias) {
                            updateReq.setAlias(targetAlias);
                        }
                        metricService.updateMetric(updateReq, user);
                    } catch (Exception e) {
                        log.warn("Failed to sync updated metadata to existing metric id={}, bizName={}",
                                saved.getId(), saved.getBizName(), e);
                    }
                }
            }
        }
    }

    @Override
    public ModelSmartFillResp smartFillFields(ModelSmartFillReq req, User user) {
        if (req == null || CollectionUtils.isEmpty(req.getFields())) {
            throw new InvalidArgumentException("请先配置模型字段后再使用智能补全");
        }
        boolean fillNames = !Boolean.FALSE.equals(req.getFillNames());
        boolean fillDescriptions = !Boolean.FALSE.equals(req.getFillDescriptions());
        boolean fillAliases = !Boolean.FALSE.equals(req.getFillAliases());
        boolean includeSampleData = !Boolean.FALSE.equals(req.getIncludeSampleData());
        boolean overwriteExisting = Boolean.TRUE.equals(req.getOverwriteExisting());
        Set<String> targetSet = CollectionUtils.isEmpty(req.getTargetBizNames())
                ? null
                : req.getTargetBizNames().stream()
                        .filter(StringUtils::isNotBlank)
                        .map(s -> s.trim().toLowerCase())
                        .collect(Collectors.toSet());

        // 1) 从数据库 Schema 补齐缺失的列注释（table_query 直接读表，sql_query 尝试单表反查）
        Map<String, String> dbCommentMap = loadSchemaColumnComments(req);

        // 2) 安全只读抽样前 5 行数据（校验用户库权限 + ReadOnlySqlValidator + PII 脱敏）
        Map<String, List<String>> sampleValueMap = new HashMap<>();
        int sampledRowCount = 0;
        String samplingWarning = null;
        if (includeSampleData && req.getDatabaseId() != null && databaseService != null) {
            SampleOutcome outcome = sampleSourceRows(req, user);
            sampleValueMap = outcome.samplesByColumn;
            sampledRowCount = outcome.rowCount;
            samplingWarning = outcome.warning;
        }

        // 3) 编辑态读取已有维度/指标的人工修正锁与历史描述/别名
        Map<String, DimensionResp> savedDimMap = new HashMap<>();
        Map<String, MetricResp> savedMetricMap = new HashMap<>();
        if (req.getModelId() != null && dimensionService != null && metricService != null) {
            try {
                MetaFilter filter = new MetaFilter();
                filter.setModelIds(Lists.newArrayList(req.getModelId()));
                List<DimensionResp> dims = dimensionService.getDimensions(filter);
                if (!CollectionUtils.isEmpty(dims)) {
                    for (DimensionResp d : dims) {
                        if (StringUtils.isNotBlank(d.getBizName())) {
                            savedDimMap.put(d.getBizName().trim().toLowerCase(), d);
                        }
                    }
                }
                List<MetricResp> metrics = metricService.getMetrics(filter);
                if (!CollectionUtils.isEmpty(metrics)) {
                    for (MetricResp m : metrics) {
                        if (StringUtils.isNotBlank(m.getBizName())) {
                            savedMetricMap.put(m.getBizName().trim().toLowerCase(), m);
                        }
                        if (m.getMetricDefineByMeasureParams() != null
                                && StringUtils.isNotBlank(
                                        m.getMetricDefineByMeasureParams().getExpr())) {
                            savedMetricMap.putIfAbsent(
                                    m.getMetricDefineByMeasureParams().getExpr().trim()
                                            .toLowerCase(),
                                    m);
                        }
                    }
                }
            } catch (Exception e) {
                log.warn("Failed to load saved dimensions/metrics for modelId={} in smartFillFields",
                        req.getModelId(), e);
            }
        }

        // 4) 阶段 1：组装各字段初始态并执行 L1 表注释名称提取，收集需 L2 推测的空名字段
        List<ModelSmartFillResp.FieldFillResult> results = new ArrayList<>(req.getFields().size());
        List<AliasGenerateHelper.FieldNameCandidate> nameCandidates = new ArrayList<>();
        Map<String, ModelSmartFillReq.FieldItem> itemByKey = new LinkedHashMap<>();

        for (ModelSmartFillReq.FieldItem item : req.getFields()) {
            if (item == null || StringUtils.isBlank(item.getBizName())) {
                continue;
            }
            String bizName = item.getBizName().trim();
            String key = bizName.toLowerCase();
            itemByKey.put(key, item);

            String rawComment = StringUtils.isNotBlank(item.getComment())
                    ? item.getComment().trim()
                    : dbCommentMap.get(key);
            List<String> samples = sampleValueMap.getOrDefault(key, List.of());

            boolean isMeasure = "measures".equalsIgnoreCase(StringUtils.trim(item.getType()));
            Map<String, Object> savedExt = null;
            String savedDesc = null;
            String savedAlias = null;
            if (isMeasure) {
                MetricResp saved = savedMetricMap.get(key);
                if (saved != null) {
                    savedExt = saved.getExt();
                    savedDesc = saved.getDescription();
                    savedAlias = saved.getAlias();
                }
            } else {
                DimensionResp saved = savedDimMap.get(key);
                if (saved != null) {
                    savedExt = saved.getExt();
                    savedDesc = saved.getDescription();
                    savedAlias = saved.getAlias();
                }
            }
            boolean descLocked = isManuallyCorrected(savedExt, ManualCorrectionKeys.DESCRIPTION);
            boolean aliasLocked = isManuallyCorrected(savedExt, ManualCorrectionKeys.ALIAS);
            String currentDesc = StringUtils.isNotBlank(item.getDescription())
                    ? item.getDescription().trim()
                    : StringUtils.trimToEmpty(savedDesc);
            String currentAlias = StringUtils.isNotBlank(item.getAlias())
                    ? item.getAlias().trim()
                    : StringUtils.trimToEmpty(savedAlias);

            ModelSmartFillResp.FieldFillResult fieldResult = ModelSmartFillResp.FieldFillResult
                    .builder()
                    .bizName(bizName)
                    .name(StringUtils.trimToEmpty(item.getName()))
                    .nameSource(StringUtils.isNotBlank(item.getName()) ? "EXISTING" : "UNRESOLVED")
                    .rawComment(rawComment)
                    .sampleValues(samples)
                    .description(currentDesc)
                    .descriptionLocked(descLocked)
                    .alias(currentAlias)
                    .aliasLocked(aliasLocked)
                    .status("SKIPPED")
                    .build();

            boolean inTarget = targetSet == null || targetSet.contains(key);
            if (inTarget && fillNames && (overwriteExisting || StringUtils.isBlank(fieldResult.getName()))) {
                String fromComment = AliasGenerateHelper.extractShortNameFromComment(rawComment);
                if (StringUtils.isNotBlank(fromComment)) {
                    fieldResult.setName(fromComment);
                    fieldResult.setNameSource("DB_COMMENT");
                    fieldResult.setStatus("SUCCESS");
                } else {
                    nameCandidates.add(AliasGenerateHelper.FieldNameCandidate.builder()
                            .bizName(bizName)
                            .dataType(item.getDataType())
                            .semanticRole(item.getType())
                            .agg(item.getAgg())
                            .sampleValues(samples)
                            .build());
                }
            }
            results.add(fieldResult);
        }

        // L2：对无注释的空名字段批量调用 MODEL_FIELD_NAME 结合样例数据推测中文名
        if (!nameCandidates.isEmpty() && aliasGenerateHelper != null) {
            try {
                Map<String, String> inferred = aliasGenerateHelper.inferFieldNames(
                        req.getName(), req.getTableQuery(), nameCandidates);
                Map<String, String> inferredLower = new HashMap<>();
                inferred.forEach((k, v) -> {
                    if (StringUtils.isNotBlank(k) && StringUtils.isNotBlank(v)) {
                        inferredLower.put(k.trim().toLowerCase(), v.trim());
                    }
                });
                for (ModelSmartFillResp.FieldFillResult r : results) {
                    if ("UNRESOLVED".equals(r.getNameSource())
                            || (overwriteExisting && !"DB_COMMENT".equals(r.getNameSource())
                                    && (targetSet == null
                                            || targetSet.contains(r.getBizName().toLowerCase())))) {
                        String guessed = inferredLower.get(r.getBizName().toLowerCase());
                        if (StringUtils.isNotBlank(guessed)) {
                            r.setName(guessed);
                            r.setNameSource(CollectionUtils.isEmpty(r.getSampleValues())
                                    ? "NAME_INFERRED" : "DATA_INFERRED");
                            r.setStatus("SUCCESS");
                        }
                    }
                }
            } catch (Exception e) {
                log.warn("Batch field name inference failed for model={}", req.getName(), e);
                for (ModelSmartFillResp.FieldFillResult r : results) {
                    if ("UNRESOLVED".equals(r.getNameSource())) {
                        r.setStatus("FAILED");
                        r.setErrorMsg("字段名称推测失败："
                                + StringUtils.defaultIfBlank(e.getMessage(),
                                        e.getClass().getSimpleName()));
                    }
                }
            }
        }

        // 5) 阶段 2：有界并发批量生成空白维指描述（复用 v2 引擎）与别名（NAME_ALIAS）
        if ((fillDescriptions || fillAliases) && aliasGenerateHelper != null) {
            List<String> modelFieldNames = results.stream()
                    .map(r -> StringUtils.defaultIfBlank(r.getName(), r.getBizName()))
                    .filter(StringUtils::isNotBlank)
                    .distinct()
                    .collect(Collectors.toList());
            Map<String, String> mdcSnapshot = MDC.getCopyOfContextMap();
            List<CompletableFuture<Void>> futures = new ArrayList<>();
            for (ModelSmartFillResp.FieldFillResult fieldResult : results) {
                String key = fieldResult.getBizName().toLowerCase();
                if (targetSet != null && !targetSet.contains(key)) {
                    continue;
                }
                ModelSmartFillReq.FieldItem item = itemByKey.get(key);
                if (item == null || !isFastCreateField(item)) {
                    continue;
                }
                boolean needDesc = fillDescriptions && !fieldResult.isDescriptionLocked()
                        && (overwriteExisting || StringUtils.isBlank(fieldResult.getDescription()));
                boolean needAlias = fillAliases && !fieldResult.isAliasLocked()
                        && (overwriteExisting || StringUtils.isBlank(fieldResult.getAlias()));
                if (!needDesc && !needAlias) {
                    continue;
                }
                Runnable task = PromptScopeContext.wrap(() -> {
                    if (mdcSnapshot != null) {
                        MDC.setContextMap(mdcSnapshot);
                    }
                    try {
                        fillSingleFieldSemantics(req, item, fieldResult, needDesc, needAlias,
                                modelFieldNames);
                    } finally {
                        MDC.clear();
                    }
                });
                futures.add(CompletableFuture.runAsync(task, smartFillExecutor));
            }
            CompletableFuture.allOf(futures.toArray(new CompletableFuture[0])).join();
            if (fillAliases) {
                resolveCrossFieldAliasConflicts(req.getName(), results);
            }
        }

        log.info("smartFillFields: modelId={}, name={}, totalFields={}, sampledRows={}, fillNames={}, fillDescriptions={}, fillAliases={}",
                req.getModelId(), req.getName(), results.size(), sampledRowCount, fillNames,
                fillDescriptions, fillAliases);

        return ModelSmartFillResp.builder()
                .sampledRowCount(sampledRowCount)
                .samplingWarning(samplingWarning)
                .fields(results)
                .build();
    }

    private void resolveCrossFieldAliasConflicts(String modelName,
            List<ModelSmartFillResp.FieldFillResult> results) {
        if (CollectionUtils.isEmpty(results)) {
            return;
        }
        // 1) 收集所有字段的保留名（name/bizName）以及非本次新生成字段（锁定/既有）的受保护别名
        Map<String, String> nameOwner = new HashMap<>();
        Map<String, String> protectedAliasOwner = new HashMap<>();
        for (ModelSmartFillResp.FieldFillResult r : results) {
            if (r == null || StringUtils.isBlank(r.getBizName())) {
                continue;
            }
            String fieldKey = r.getBizName().trim().toLowerCase();
            nameOwner.putIfAbsent(fieldKey, fieldKey);
            if (StringUtils.isNotBlank(r.getName())) {
                nameOwner.putIfAbsent(r.getName().trim().toLowerCase(), fieldKey);
            }
            if (!r.isAliasGenerated() && StringUtils.isNotBlank(r.getAlias())) {
                for (String token : splitAliasTokens(r.getAlias())) {
                    protectedAliasOwner.putIfAbsent(token.toLowerCase(), fieldKey);
                }
            }
        }

        // 2) 对本次新生成别名的字段，先剔除与其他字段名/受保护别名冲突的项，并统计碰撞竞争者
        Map<ModelSmartFillResp.FieldFillResult, List<String>> candidateMap = new LinkedHashMap<>();
        Map<String, List<ModelSmartFillResp.FieldFillResult>> aliasClaimants = new HashMap<>();
        int removedCount = 0;

        for (ModelSmartFillResp.FieldFillResult r : results) {
            if (r == null || !r.isAliasGenerated() || StringUtils.isBlank(r.getAlias())) {
                continue;
            }
            String fieldKey = r.getBizName().trim().toLowerCase();
            List<String> kept = new ArrayList<>();
            Set<String> seen = new HashSet<>();
            for (String token : splitAliasTokens(r.getAlias())) {
                String lower = token.toLowerCase();
                if (!seen.add(lower)) {
                    continue;
                }
                String ownerByName = nameOwner.get(lower);
                if (ownerByName != null && !ownerByName.equals(fieldKey)) {
                    removedCount++;
                    continue;
                }
                String ownerByProtected = protectedAliasOwner.get(lower);
                if (ownerByProtected != null && !ownerByProtected.equals(fieldKey)) {
                    removedCount++;
                    continue;
                }
                kept.add(token);
                aliasClaimants.computeIfAbsent(lower, k -> new ArrayList<>()).add(r);
            }
            candidateMap.put(r, kept);
        }

        // 3) 消解多个新生成字段之间的别名碰撞：若仅单一字段中文名直接包含该别名则保留给它，否则全部剔除以避免路由歧义
        Map<String, String> resolvedWinner = new HashMap<>();
        for (Map.Entry<String, List<ModelSmartFillResp.FieldFillResult>> entry : aliasClaimants
                .entrySet()) {
            List<ModelSmartFillResp.FieldFillResult> claimants = entry.getValue();
            if (claimants.size() <= 1) {
                continue;
            }
            String lowerAlias = entry.getKey();
            List<ModelSmartFillResp.FieldFillResult> strictMatches = new ArrayList<>();
            for (ModelSmartFillResp.FieldFillResult c : claimants) {
                String cName = StringUtils.trimToEmpty(c.getName()).toLowerCase();
                if (StringUtils.isNotBlank(cName) && cName.contains(lowerAlias)) {
                    strictMatches.add(c);
                }
            }
            if (strictMatches.size() == 1) {
                resolvedWinner.put(lowerAlias,
                        strictMatches.get(0).getBizName().trim().toLowerCase());
            } else {
                resolvedWinner.put(lowerAlias, "");
            }
        }

        for (Map.Entry<ModelSmartFillResp.FieldFillResult, List<String>> entry : candidateMap
                .entrySet()) {
            ModelSmartFillResp.FieldFillResult r = entry.getKey();
            String fieldKey = r.getBizName().trim().toLowerCase();
            List<String> finalAliases = new ArrayList<>();
            for (String token : entry.getValue()) {
                String lower = token.toLowerCase();
                if (resolvedWinner.containsKey(lower)
                        && !fieldKey.equals(resolvedWinner.get(lower))) {
                    removedCount++;
                    continue;
                }
                finalAliases.add(token);
            }
            r.setAlias(String.join(",", finalAliases));
        }

        if (removedCount > 0) {
            log.info("smartFillFields resolved {} cross-field alias conflict(s) for model={}",
                    removedCount, modelName);
        }
    }

    private List<String> splitAliasTokens(String aliasStr) {
        if (StringUtils.isBlank(aliasStr)) {
            return Collections.emptyList();
        }
        String[] parts = aliasStr.split("[,，;；、]");
        List<String> tokens = new ArrayList<>();
        for (String part : parts) {
            String trimmed = StringUtils.trimToNull(part);
            if (trimmed != null) {
                tokens.add(trimmed);
            }
        }
        return tokens;
    }

    private void fillSingleFieldSemantics(ModelSmartFillReq req, ModelSmartFillReq.FieldItem item,
            ModelSmartFillResp.FieldFillResult result, boolean needDesc, boolean needAlias,
            List<String> modelFieldNames) {
        String effectiveName = StringUtils.defaultIfBlank(result.getName(), result.getBizName());
        boolean isMeasure = "measures".equalsIgnoreCase(StringUtils.trim(item.getType()));
        List<String> errors = new ArrayList<>();
        boolean anyGenerated = false;

        if (needDesc) {
            try {
                String generatedDesc;
                if (isMeasure) {
                    Measure measure = new Measure();
                    measure.setName(effectiveName);
                    measure.setBizName(result.getBizName());
                    measure.setAgg(item.getAgg());
                    measure.setExpr(result.getBizName());
                    AliasGenerateHelper.MetricDescContext ctx = AliasGenerateHelper.MetricDescContext
                            .builder()
                            .name(effectiveName)
                            .bizName(result.getBizName())
                            .alias(result.getAlias())
                            .description(result.getDescription())
                            .modelName(req.getName())
                            .modelBizName(req.getBizName())
                            .modelDescription(req.getDescription())
                            .tableName(req.getTableQuery())
                            .metricType("ATOMIC")
                            .defineType(MetricDefineType.MEASURE.name())
                            .expr(result.getBizName())
                            .measures(List.of(measure))
                            .rawComment(result.getRawComment())
                            .sampleValues(result.getSampleValues())
                            .build();
                    generatedDesc = aliasGenerateHelper.generateMetricDescription(ctx);
                } else {
                    String dimType = normalizeSmartFillDimensionType(item.getType());
                    boolean isTimeDim = "time".equalsIgnoreCase(dimType)
                            || "partition_time".equalsIgnoreCase(dimType);
                    String effectiveTimeFormat = item.getDateFormat();
                    String effectiveTimeGranularity =
                            StringUtils.defaultIfBlank(item.getTimeGranularity(), "day");
                    if (isTimeDim) {
                        String[] inferred = inferTimeFormatAndGranularity(result.getSampleValues());
                        if (inferred != null) {
                            effectiveTimeFormat = inferred[0];
                            effectiveTimeGranularity = inferred[1];
                        }
                    }
                    DimensionTimeTypeParams timeParams = isTimeDim
                            ? new DimensionTimeTypeParams("true", effectiveTimeGranularity)
                            : null;
                    AliasGenerateHelper.DimensionDescContext ctx =
                            AliasGenerateHelper.DimensionDescContext.builder()
                                    .name(effectiveName)
                                    .bizName(result.getBizName())
                                    .alias(result.getAlias())
                                    .description(result.getDescription())
                                    .modelName(req.getName())
                                    .modelBizName(req.getBizName())
                                    .modelDescription(req.getDescription())
                                    .tableName(req.getTableQuery())
                                    .type(dimType)
                                    .semanticType(
                                            "primary".equalsIgnoreCase(item.getType())
                                                    || "foreign".equalsIgnoreCase(item.getType())
                                                            ? "ID" : null)
                                    .expr(result.getBizName())
                                    .dataType(item.getDataType())
                                    .timeFormat(effectiveTimeFormat)
                                    .typeParams(timeParams)
                                    .rawComment(result.getRawComment())
                                    .sampleValues(result.getSampleValues())
                                    .build();
                    generatedDesc = aliasGenerateHelper.generateDimensionDescription(ctx);
                }
                if (StringUtils.isNotBlank(generatedDesc)) {
                    result.setDescription(generatedDesc);
                    result.setDescriptionGenerated(true);
                    anyGenerated = true;
                } else {
                    errors.add("描述生成返回空");
                }
            } catch (Exception e) {
                log.warn("smartFillFields description failed for bizName={}", result.getBizName(),
                        e);
                errors.add("描述生成失败：" + StringUtils.defaultIfBlank(e.getMessage(),
                        e.getClass().getSimpleName()));
            }
        }

        if (needAlias) {
            try {
                String mockType = isMeasure ? "indicator" : "dimension";
                String tableContext = StringUtils.defaultIfBlank(req.getName(),
                        StringUtils.defaultString(req.getTableQuery()));
                String generatedAlias = aliasGenerateHelper.generateCleanAliases(
                        mockType, effectiveName, result.getBizName(), tableContext,
                        result.getDescription(), modelFieldNames);
                if (StringUtils.isNotBlank(generatedAlias)) {
                    result.setAlias(generatedAlias);
                    result.setAliasGenerated(true);
                    anyGenerated = true;
                } else {
                    errors.add("别名生成返回空");
                }
            } catch (Exception e) {
                log.warn("smartFillFields alias failed for bizName={}", result.getBizName(), e);
                errors.add("别名生成失败：" + StringUtils.defaultIfBlank(e.getMessage(),
                        e.getClass().getSimpleName()));
            }
        }

        if (errors.isEmpty()) {
            result.setStatus("SUCCESS");
        } else if (anyGenerated || "DB_COMMENT".equals(result.getNameSource())
                || "DATA_INFERRED".equals(result.getNameSource())
                || "NAME_INFERRED".equals(result.getNameSource())) {
            result.setStatus("PARTIAL");
            result.setErrorMsg(String.join("；", errors));
        } else {
            result.setStatus("FAILED");
            result.setErrorMsg(String.join("；", errors));
        }
    }

    private boolean isFastCreateField(ModelSmartFillReq.FieldItem item) {
        if (item == null || StringUtils.isBlank(item.getType())) {
            return false;
        }
        String type = item.getType().trim().toLowerCase();
        if ("measures".equals(type)) {
            return Integer.valueOf(1).equals(item.getIsCreateMetric());
        }
        if ("primary".equals(type) || "foreign".equals(type)) {
            return item.getIsCreateDimension() == null
                    || Integer.valueOf(1).equals(item.getIsCreateDimension());
        }
        if ("categorical".equals(type) || "time".equals(type) || "partition_time".equals(type)) {
            return Integer.valueOf(1).equals(item.getIsCreateDimension());
        }
        return false;
    }

    private String normalizeSmartFillDimensionType(String type) {
        if ("time".equalsIgnoreCase(type)) {
            return DimensionType.time.name();
        }
        if ("partition_time".equalsIgnoreCase(type)) {
            return DimensionType.partition_time.name();
        }
        return DimensionType.categorical.name();
    }

    static String[] inferTimeFormatAndGranularity(List<String> sampleValues) {
        if (CollectionUtils.isEmpty(sampleValues)) {
            return null;
        }
        List<String> samples = sampleValues.stream()
                .map(StringUtils::trimToNull)
                .filter(Objects::nonNull)
                .collect(Collectors.toList());
        if (samples.isEmpty()) {
            return null;
        }
        if (samples.stream().allMatch(s -> s.matches("^\\d{4}$"))) {
            return new String[] {"yyyy", "year"};
        }
        if (samples.stream().allMatch(s -> s.matches("^\\d{4}-\\d{2}$"))) {
            return new String[] {"yyyy-MM", "month"};
        }
        if (samples.stream().allMatch(s -> s.matches("^\\d{4}/\\d{2}$"))) {
            return new String[] {"yyyy/MM", "month"};
        }
        if (samples.stream().allMatch(s -> s.matches("^\\d{6}$"))) {
            return new String[] {"yyyyMM", "month"};
        }
        if (samples.stream().allMatch(s -> s.matches("^\\d{4}-\\d{2}-\\d{2}$"))) {
            return new String[] {"yyyy-MM-dd", "day"};
        }
        if (samples.stream().allMatch(s -> s.matches("^\\d{4}/\\d{2}/\\d{2}$"))) {
            return new String[] {"yyyy/MM/dd", "day"};
        }
        if (samples.stream().allMatch(s -> s.matches("^\\d{8}$"))) {
            return new String[] {"yyyyMMdd", "day"};
        }
        if (samples.stream()
                .allMatch(s -> s.matches("^\\d{4}-\\d{2}-\\d{2}[ T]\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?$"))) {
            return new String[] {"yyyy-MM-dd HH:mm:ss", "day"};
        }
        return null;
    }

    private Map<String, String> loadSchemaColumnComments(ModelSmartFillReq req) {
        Map<String, String> commentMap = new HashMap<>();
        if (req.getDatabaseId() == null || databaseService == null) {
            return commentMap;
        }
        boolean anyMissingComment = req.getFields().stream()
                .anyMatch(f -> f != null && StringUtils.isBlank(f.getComment()));
        if (!anyMissingComment) {
            return commentMap;
        }
        String tableTarget = resolveTableTargetForComments(req);
        if (StringUtils.isBlank(tableTarget)) {
            return commentMap;
        }
        try {
            String cleaned = tableTarget.replace("`", "").replace("\"", "").trim();
            String[] parts = cleaned.split("\\.");
            String catalog = "";
            String db = "";
            String table;
            if (parts.length == 3) {
                catalog = parts[0];
                db = parts[1];
                table = parts[2];
            } else if (parts.length == 2) {
                db = parts[0];
                table = parts[1];
            } else {
                table = parts[0];
            }
            List<DBColumn> columns =
                    databaseService.getColumns(req.getDatabaseId(), catalog, db, table);
            if (!CollectionUtils.isEmpty(columns)) {
                for (DBColumn col : columns) {
                    if (col != null && StringUtils.isNotBlank(col.getColumnName())
                            && StringUtils.isNotBlank(col.getComment())) {
                        commentMap.put(col.getColumnName().trim().toLowerCase(),
                                col.getComment().trim());
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Failed to fetch DB column comments for databaseId={}, table={}",
                    req.getDatabaseId(), tableTarget, e);
        }
        return commentMap;
    }

    private String resolveTableTargetForComments(ModelSmartFillReq req) {
        if (StringUtils.isNotBlank(req.getTableQuery())) {
            return req.getTableQuery().trim();
        }
        if (StringUtils.isNotBlank(req.getSqlQuery())) {
            if (JOIN_KEYWORD_PATTERN.matcher(req.getSqlQuery()).find()) {
                return null;
            }
            Matcher matcher = SIMPLE_FROM_TABLE_PATTERN.matcher(req.getSqlQuery());
            if (matcher.find()) {
                String candidate = matcher.group(1);
                if (!matcher.find()) {
                    return candidate;
                }
            }
        }
        return null;
    }

    private static class SampleOutcome {
        Map<String, List<String>> samplesByColumn = new HashMap<>();
        int rowCount = 0;
        String warning;
    }

    private SampleOutcome sampleSourceRows(ModelSmartFillReq req, User user) {
        SampleOutcome outcome = new SampleOutcome();
        try {
            DatabaseResp databaseResp = user != null
                    ? databaseService.getDatabase(req.getDatabaseId(), user)
                    : databaseService.getDatabase(req.getDatabaseId());
            if (databaseResp == null) {
                outcome.warning = "未找到对应数据源，已跳过样例数据采样";
                return outcome;
            }
            String sampleSql = buildSampleSql(req, databaseResp.getType());
            if (StringUtils.isBlank(sampleSql)) {
                return outcome;
            }
            SemanticQueryResp queryResp;
            try {
                queryResp = databaseService.executeSql(sampleSql, databaseResp);
            } catch (Exception firstEx) {
                String fallbackSql = buildUnqualifiedTableSampleSql(req, databaseResp.getType());
                if (StringUtils.isNotBlank(fallbackSql) && !fallbackSql.equals(sampleSql)) {
                    log.info("Sample query failed with qualified table (databaseId={}, sql={}), "
                                    + "retrying with unqualified table: {}",
                            req.getDatabaseId(), sampleSql, fallbackSql);
                    try {
                        queryResp = databaseService.executeSql(fallbackSql, databaseResp);
                    } catch (Exception fallbackEx) {
                        log.warn("Unqualified fallback sample query also failed "
                                        + "(databaseId={}, fallbackSql={}): {}",
                                req.getDatabaseId(), fallbackSql,
                                extractRootCauseMessage(fallbackEx));
                        throw firstEx;
                    }
                } else {
                    throw firstEx;
                }
            }
            if (queryResp == null || CollectionUtils.isEmpty(queryResp.getResultList())) {
                return outcome;
            }
            List<Map<String, Object>> rows = queryResp.getResultList();
            outcome.rowCount = Math.min(rows.size(), SMART_FILL_SAMPLE_ROWS);
            Map<String, LinkedHashSet<String>> colSets = new HashMap<>();
            for (int i = 0; i < outcome.rowCount; i++) {
                Map<String, Object> row = rows.get(i);
                if (row == null) {
                    continue;
                }
                for (Map.Entry<String, Object> entry : row.entrySet()) {
                    if (StringUtils.isBlank(entry.getKey())) {
                        continue;
                    }
                    String sanitized = AliasGenerateHelper.sanitizeSampleValue(entry.getValue());
                    if (StringUtils.isBlank(sanitized)) {
                        continue;
                    }
                    LinkedHashSet<String> vals = colSets.computeIfAbsent(
                            entry.getKey().trim().toLowerCase(), k -> new LinkedHashSet<>());
                    if (vals.size() < AliasGenerateHelper.MAX_SAMPLE_VALUES) {
                        vals.add(sanitized);
                    }
                }
            }
            colSets.forEach((k, v) -> outcome.samplesByColumn.put(k, new ArrayList<>(v)));
        } catch (Exception e) {
            log.warn("Sample data query failed in smartFillFields (databaseId={}): {}",
                    req.getDatabaseId(), extractRootCauseMessage(e));
            outcome.warning = "样例数据采样失败，已自动降级为仅基于字段元信息推测";
        }
        return outcome;
    }

    private String buildUnqualifiedTableSampleSql(ModelSmartFillReq req, String dbType) {
        if (!isUnqualifiedTableFallbackSupported(dbType)
                || StringUtils.isBlank(req.getTableQuery())
                || "sql_query".equalsIgnoreCase(req.getQueryType())) {
            return null;
        }
        String table = req.getTableQuery().trim();
        int lastDot = table.lastIndexOf('.');
        if (lastDot < 0 || lastDot >= table.length() - 1) {
            return null;
        }
        String bareTable = table.substring(lastDot + 1).trim();
        if (!SAFE_TABLE_IDENT_PATTERN.matcher(bareTable).matches()) {
            return null;
        }
        return "SELECT * FROM " + bareTable + " LIMIT " + SMART_FILL_SAMPLE_ROWS;
    }

    private boolean isUnqualifiedTableFallbackSupported(String dbType) {
        if (StringUtils.isBlank(dbType)) {
            return false;
        }
        String normalized = dbType.trim().toLowerCase();
        return "h2".equals(normalized) || "duckdb".equals(normalized);
    }

    private String extractRootCauseMessage(Throwable throwable) {
        if (throwable == null) {
            return "";
        }
        Throwable root = throwable;
        while (root.getCause() != null && root.getCause() != root) {
            root = root.getCause();
        }
        String topMsg = StringUtils.defaultString(throwable.getMessage());
        String rootMsg = StringUtils.defaultString(root.getMessage());
        if (root != throwable && StringUtils.isNotBlank(rootMsg) && !topMsg.contains(rootMsg)) {
            return topMsg + " | rootCause: " + rootMsg;
        }
        return StringUtils.isNotBlank(topMsg) ? topMsg : throwable.getClass().getSimpleName();
    }

    private String buildSampleSql(ModelSmartFillReq req, String dbType) {
        boolean isOracle = dbType != null && dbType.toLowerCase().contains("oracle");
        if (StringUtils.isNotBlank(req.getTableQuery())
                && !"sql_query".equalsIgnoreCase(req.getQueryType())) {
            String table = req.getTableQuery().trim();
            if (!SAFE_TABLE_IDENT_PATTERN.matcher(table).matches()) {
                return null;
            }
            return isOracle
                    ? "SELECT * FROM " + table + " WHERE ROWNUM <= " + SMART_FILL_SAMPLE_ROWS
                    : "SELECT * FROM " + table + " LIMIT " + SMART_FILL_SAMPLE_ROWS;
        }
        if (StringUtils.isNotBlank(req.getSqlQuery())) {
            String sql = SqlVariableParseUtils.parse(req.getSqlQuery(),
                    req.getSqlVariables() != null ? req.getSqlVariables() : Lists.newArrayList(),
                    Lists.newArrayList()).trim();
            if (sql.endsWith(";")) {
                sql = sql.substring(0, sql.length() - 1).trim();
            }
            if (StringUtils.isBlank(sql)) {
                return null;
            }
            return isOracle
                    ? "SELECT * FROM (" + sql + ") s2_sample WHERE ROWNUM <= "
                            + SMART_FILL_SAMPLE_ROWS
                    : "SELECT * FROM (" + sql + ") s2_sample LIMIT " + SMART_FILL_SAMPLE_ROWS;
        }
        return null;
    }

    private boolean isManuallyCorrected(Map<String, Object> ext, String field) {
        return ext != null && Boolean.parseBoolean(String.valueOf(ext.get(field)));
    }

    @Override
    public List<ModelResp> getModelList(MetaFilter metaFilter) {
        ModelFilter modelFilter = new ModelFilter();
        BeanUtils.copyProperties(metaFilter, modelFilter);
        List<ModelResp> modelResps =
                ModelConverter.convertList(modelRepository.getModelList(modelFilter));
        enrichDatabaseNameAndPrimaryKey(modelResps);
        if (modelFilter.getDataSetId() != null) {
            DataSetResp dataSetResp = dataSetService.getDataSet(modelFilter.getDataSetId());
            return modelResps.stream()
                    .filter(modelResp -> dataSetResp.getAllModels().contains(modelResp.getId()))
                    .collect(Collectors.toList());
        }
        return modelResps;
    }

    /** 填充只读派生字段:数据源名称(按 databaseId 去重查询)与主键字段。 */
    private void enrichDatabaseNameAndPrimaryKey(List<ModelResp> modelResps) {
        Map<Long, String> databaseNames = new HashMap<>();
        for (ModelResp modelResp : modelResps) {
            if (modelResp.getDatabaseId() != null) {
                String databaseName = databaseNames.computeIfAbsent(modelResp.getDatabaseId(),
                        id -> {
                            try {
                                DatabaseResp database = databaseService.getDatabase(id);
                                return database != null ? database.getName() : null;
                            } catch (Exception e) {
                                return null;
                            }
                        });
                modelResp.setDatabaseName(databaseName);
            }
            if (modelResp.getModelDetail() != null
                    && modelResp.getModelDetail().getIdentifiers() != null) {
                modelResp.getModelDetail().getIdentifiers().stream()
                        .filter(identifier -> "primary".equals(identifier.getType()))
                        .findFirst()
                        .ifPresent(identifier -> modelResp.setPrimaryKey(identifier.getBizName()));
            }
        }
    }

    @Override
    public Map<Long, ModelResp> getModelMap(ModelFilter modelFilter) {
        Map<Long, ModelResp> map = new HashMap<>();
        List<ModelResp> modelResps = getModelList(modelFilter);
        if (CollectionUtils.isEmpty(modelResps)) {
            return map;
        }
        return modelResps.stream()
                .collect(Collectors.toMap(ModelResp::getId, a -> a, (k1, k2) -> k1));
    }

    @Override
    public void deleteModel(Long id, User user) {
        ModelDO datasourceDO = modelRepository.getModelById(id);
        if (datasourceDO == null) {
            return;
        }
        // cascade delete metrics and dimensions under the model
        deleteModelItems(id, user);
        datasourceDO.setStatus(StatusEnum.DELETED.getCode());
        datasourceDO.setUpdatedAt(new Date());
        datasourceDO.setUpdatedBy(user.getName());
        modelRepository.updateModel(datasourceDO);
    }

    private void deleteModelItems(Long modelId, User user) {
        MetaFilter metaFilter = new MetaFilter();
        metaFilter.setModelIds(Lists.newArrayList(modelId));
        List<MetricResp> metricResps = metricService.getMetrics(metaFilter);
        List<DimensionResp> dimensionResps = dimensionService.getDimensions(metaFilter);
        List<Long> metricIds =
                metricResps.stream().map(MetricResp::getId).collect(Collectors.toList());
        List<Long> dimensionIds =
                dimensionResps.stream().map(DimensionResp::getId).collect(Collectors.toList());
        if (!CollectionUtils.isEmpty(metricIds)) {
            metricService.deleteMetricBatch(metricIds, user);
        }
        if (!CollectionUtils.isEmpty(dimensionIds)) {
            dimensionService.deleteDimensionBatch(dimensionIds, user);
        }
    }

    @Override
    public ItemDateResp getItemDate(ItemDateFilter dimension, ItemDateFilter metric) {
        List<DateInfoReq> itemDates = new ArrayList<>();
        List<DateInfoDO> dimensions = dateInfoRepository.getDateInfos(dimension);
        List<DateInfoDO> metrics = dateInfoRepository.getDateInfos(metric);

        log.info("getDateDate, dimension:{}, dimensions dateInfo:{}", dimension, dimensions);
        log.info("getDateDate, metric:{}, metrics dateInfo:{}", metric, metrics);
        itemDates.addAll(convert(dimensions));
        itemDates.addAll(convert(metrics));

        ItemDateResp itemDateDescriptor = calculateDateInternal(itemDates);
        log.info("itemDateDescriptor:{}", itemDateDescriptor);

        return itemDateDescriptor;
    }

    @Override
    public UnAvailableItemResp getUnAvailableItem(FieldRemovedReq fieldRemovedReq) {
        if (CollectionUtils.isEmpty(fieldRemovedReq.getFields())) {
            return UnAvailableItemResp.builder().build();
        }
        MetaFilter metaFilter = new MetaFilter(Lists.newArrayList(fieldRemovedReq.getModelId()));
        metaFilter.setFieldsDepend(fieldRemovedReq.getFields());
        List<MetricResp> metricResps = metricService.getMetrics(metaFilter);
        List<DimensionResp> dimensionResps = dimensionService.getDimensions(metaFilter);
        return UnAvailableItemResp.builder().dimensionResps(dimensionResps).metricResps(metricResps)
                .build();
    }

    @Override
    public Map<String, ModelSchema> buildModelSchema(ModelBuildReq modelBuildReq)
            throws SQLException {
        List<DbSchema> dbSchemas = getDbSchemes(modelBuildReq);
        Map<String, ModelSchema> modelSchemaMap = new ConcurrentHashMap<>();
        CompletableFuture.allOf(dbSchemas.stream()
                .map(dbSchema -> CompletableFuture.runAsync(
                        () -> doBuild(modelBuildReq, dbSchema, dbSchemas, modelSchemaMap),
                        executor))
                .toArray(CompletableFuture[]::new)).join();
        return modelSchemaMap;
    }

    private void doBuild(ModelBuildReq modelBuildReq, DbSchema curSchema, List<DbSchema> dbSchemas,
            Map<String, ModelSchema> modelSchemaMap) {
        ModelSchema modelSchema = new ModelSchema();
        List<SemanticModeller> semanticModellers = CoreComponentFactory.getSemanticModellers();
        for (SemanticModeller semanticModeller : semanticModellers) {
            semanticModeller.build(curSchema, dbSchemas, modelSchema, modelBuildReq);
        }
        modelSchemaMap.put(curSchema.getTable(), modelSchema);
    }

    private List<DbSchema> getDbSchemes(ModelBuildReq modelBuildReq) throws SQLException {
        if (!CollectionUtils.isEmpty(modelBuildReq.getDbSchemas())) {
            return modelBuildReq.getDbSchemas();
        }
        Map<String, List<DBColumn>> dbColumnMap = databaseService.getDbColumns(modelBuildReq);
        return convert(dbColumnMap, modelBuildReq);
    }

    private List<DbSchema> convert(Map<String, List<DBColumn>> dbColumnMap,
            ModelBuildReq modelBuildReq) {
        return dbColumnMap.keySet().stream()
                .map(key -> convert(modelBuildReq, key, dbColumnMap.get(key)))
                .collect(Collectors.toList());
    }

    private DbSchema convert(ModelBuildReq modelSchemaReq, String key, List<DBColumn> dbColumns) {
        DbSchema dbSchema = new DbSchema();
        dbSchema.setDb(modelSchemaReq.getDb());
        dbSchema.setTable(key);
        dbSchema.setSql(modelSchemaReq.getSql());
        dbSchema.setDbColumns(dbColumns);
        return dbSchema;
    }

    private void checkParams(ModelReq modelReq) {
        String forbiddenCharacters = NameCheckUtils.findForbiddenCharacters(modelReq.getName());
        if (StringUtils.isNotBlank(forbiddenCharacters)) {
            String message = String.format("模型名称[%s]包含特殊字符(%s), 请修改", modelReq.getName(),
                    forbiddenCharacters);
            throw new InvalidArgumentException(message);
        }

        if (!NameCheckUtils.isValidIdentifier(modelReq.getBizName())) {
            String message = String.format("模型英文名[%s]需要为下划线字母数字组合, 请修改", modelReq.getBizName());
            throw new InvalidArgumentException(message);
        }
        if (modelReq.getModelDetail() == null) {
            return;
        }
        List<Dimension> dims = modelReq.getModelDetail().getDimensions();
        List<Measure> measures = modelReq.getModelDetail().getMeasures();
        List<Identify> identifies = modelReq.getModelDetail().getIdentifiers();
        for (Measure measure : measures) {
            String measureForbiddenCharacters =
                    NameCheckUtils.findForbiddenCharacters(measure.getName());
            if (StringUtils.isNotBlank(measure.getName())
                    && StringUtils.isNotBlank(measureForbiddenCharacters)) {
                String message = String.format("度量[%s]包含特殊字符(%s), 请修改", measure.getName(),
                        measureForbiddenCharacters);
                throw new InvalidArgumentException(message);
            }
        }
        for (Dimension dim : dims) {
            String dimForbiddenCharacters = NameCheckUtils.findForbiddenCharacters(dim.getName());
            if (StringUtils.isNotBlank(dim.getName())
                    && StringUtils.isNotBlank(dimForbiddenCharacters)) {
                String message = String.format("维度[%s]包含特殊字符(%s), 请修改", dim.getName(),
                        dimForbiddenCharacters);
                throw new InvalidArgumentException(message);
            }
        }
        for (Identify identify : identifies) {
            String identifyForbiddenCharacters =
                    NameCheckUtils.findForbiddenCharacters(identify.getName());
            if (StringUtils.isNotBlank(identify.getName())
                    && StringUtils.isNotBlank(identifyForbiddenCharacters)) {
                String message = String.format("主键/外键[%s]包含特殊字符(%s), 请修改", identify.getName(),
                        identifyForbiddenCharacters);
                throw new InvalidArgumentException(message);
            }
        }
    }

    private void checkRelations(ModelReq modelReq) {
        List<ModelRela> modelRelas = modelRelaService.getModelRela(Arrays.asList(modelReq.getId()));
        if (CollectionUtils.isEmpty(modelRelas)) {
            return;
        }
        Set<String> relations = new HashSet<>();
        for (ModelRela modelRela : modelRelas) {
            if (modelRela.getFromModelId().equals(modelReq.getId())) {
                modelRela.getJoinConditions().forEach(r -> relations.add(r.getLeftField()));
            }
            if (modelRela.getToModelId().equals(modelReq.getId())) {
                modelRela.getJoinConditions().forEach(r -> relations.add(r.getRightField()));
            }
        }
        if (relations.isEmpty()) {
            return;
        }
        // any identify in model relation should not be deleted
        if (modelReq.getModelDetail() == null
                || CollectionUtils.isEmpty(modelReq.getModelDetail().getIdentifiers())) {
            throw new InvalidArgumentException("模型关联中主键/外键不存在, 请检查");
        }
        List<String> modelIdentifiers = modelReq.getModelDetail().getIdentifiers().stream()
                .map(Identify::getBizName).collect(Collectors.toList());
        for (String rela : relations) {
            if (!modelIdentifiers.contains(rela)) {
                throw new InvalidArgumentException(String.format("模型关联中主键/外键(%s)不存在, 请检查", rela));
            }
        }
    }

    private ItemDateResp calculateDateInternal(List<DateInfoReq> itemDates) {
        if (CollectionUtils.isEmpty(itemDates)) {
            log.warn("itemDates is empty!");
            return null;
        }
        String dateFormat = itemDates.get(0).getDateFormat();
        String startDate = itemDates.get(0).getStartDate();
        String endDate = itemDates.get(0).getEndDate();
        String datePeriod = itemDates.get(0).getDatePeriod();
        List<String> unavailableDateList = itemDates.get(0).getUnavailableDateList();
        for (DateInfoReq item : itemDates) {
            String startDate1 = item.getStartDate();
            String endDate1 = item.getEndDate();
            List<String> unavailableDateList1 = item.getUnavailableDateList();
            if (StringUtils.isNotEmpty(startDate1) && startDate1.compareTo(startDate) > 0) {
                startDate = startDate1;
            }
            if (StringUtils.isNotEmpty(endDate1) && endDate1.compareTo(endDate) < 0) {
                endDate = endDate1;
            }
            if (!CollectionUtils.isEmpty(unavailableDateList1)) {
                unavailableDateList.addAll(unavailableDateList1);
            }
        }

        return new ItemDateResp(dateFormat, startDate, endDate, datePeriod, unavailableDateList);
    }

    @Override
    public List<ModelResp> getModelListWithAuth(User user, Long domainId, AuthType authType) {
        List<ModelResp> modelResps = getModelAuthList(user, domainId, authType);
        Set<ModelResp> modelRespSet = new HashSet<>(modelResps);
        List<ModelResp> modelRespsAuthInheritDomain =
                getModelRespAuthInheritDomain(user, domainId, authType);
        modelRespSet.addAll(modelRespsAuthInheritDomain);
        return modelRespSet.stream().sorted(Comparator.comparingLong(ModelResp::getId))
                .collect(Collectors.toList());
    }

    public List<ModelResp> getModelRespAuthInheritDomain(User user, Long domainId,
            AuthType authType) {
        List<Long> domainIds =
                domainService.getDomainAuthSet(user, authType).stream().filter(domainResp -> {
                    if (domainId == null) {
                        return true;
                    } else {
                        return domainId.equals(domainResp.getId())
                                || domainId.equals(domainResp.getParentId());
                    }
                }).map(DomainResp::getId).collect(Collectors.toList());
        if (CollectionUtils.isEmpty(domainIds)) {
            return Lists.newArrayList();
        }
        ModelFilter modelFilter = new ModelFilter();
        modelFilter.setIncludesDetail(false);
        modelFilter.setDomainIds(domainIds);
        return getModelList(modelFilter);
    }

    @Override
    public List<ModelResp> getModelAuthList(User user, Long domainId, AuthType authTypeEnum) {
        ModelFilter modelFilter = new ModelFilter();
        modelFilter.setIncludesDetail(false);
        modelFilter.setDomainId(domainId);
        List<ModelResp> modelResps = getModelList(modelFilter);
        Set<String> orgIds = userService.getUserAllOrgId(user.getName());
        List<ModelResp> modelWithAuth = Lists.newArrayList();
        if (authTypeEnum.equals(AuthType.ADMIN)) {
            modelWithAuth = modelResps.stream()
                    .filter(modelResp -> checkAdminPermission(orgIds, user, modelResp))
                    .collect(Collectors.toList());
        }
        if (authTypeEnum.equals(AuthType.VIEWER)) {
            modelWithAuth = modelResps.stream()
                    .filter(domainResp -> checkDataSetPermission(orgIds, user, domainResp))
                    .collect(Collectors.toList());
        }
        return modelWithAuth;
    }

    @Override
    public List<ModelResp> getModelByDomainIds(List<Long> domainIds) {
        if (CollectionUtils.isEmpty(domainIds)) {
            return Lists.newArrayList();
        }
        ModelFilter modelFilter = new ModelFilter();
        modelFilter.setDomainIds(domainIds);
        modelFilter.setIncludesDetail(true);
        List<ModelResp> modelResps = getModelList(modelFilter);
        if (CollectionUtils.isEmpty(modelResps)) {
            return modelResps;
        }
        return modelResps.stream().filter(modelResp -> domainIds.contains(modelResp.getDomainId()))
                .collect(Collectors.toList());
    }

    @Override
    public List<ModelResp> getAllModelByDomainIds(List<Long> domainIds) {
        Set<DomainResp> domainResps = domainService.getDomainChildren(domainIds);
        List<Long> allDomainIds =
                domainResps.stream().map(DomainResp::getId).collect(Collectors.toList());
        return getModelByDomainIds(allDomainIds);
    }

    @Override
    public ModelResp getModel(Long id) {
        ModelDO modelDO = getModelDO(id);
        if (modelDO == null) {
            return null;
        }

        DomainResp domainResp = domainService.getDomain(modelDO.getDomainId());
        return ModelConverter.convert(modelDO, domainResp);
    }

    @Override
    public List<String> getModelAdmin(Long id) {
        ModelResp modelResp = getModel(id);
        if (modelResp == null) {
            return Lists.newArrayList();
        }
        if (!CollectionUtils.isEmpty(modelResp.getAdmins())) {
            return modelResp.getAdmins();
        }
        Long domainId = modelResp.getDomainId();
        DomainResp domainResp = domainService.getDomain(domainId);
        while (domainResp != null) {
            if (!CollectionUtils.isEmpty(domainResp.getAdmins())) {
                return domainResp.getAdmins();
            }
            domainId = domainResp.getParentId();
            domainResp = domainService.getDomain(domainId);
        }
        return Lists.newArrayList();
    }

    @Override
    public DatabaseResp getDatabaseByModelId(Long modelId) {
        ModelResp modelResp = getModel(modelId);
        if (modelResp != null) {
            Long databaseId = modelResp.getDatabaseId();
            return databaseService.getDatabase(databaseId);
        }
        return null;
    }

    /** backend-fix-plan B1-5(审计 #5):REST 出口改走 getDatabase(id,user) 自带对象权限;
     * 脱敏在 Controller 边界做,内部管道(SchemaServiceImpl)仍走单参重载拿真实密文。 */
    @Override
    public DatabaseResp getDatabaseByModelId(Long modelId, User user) {
        ModelResp modelResp = getModel(modelId);
        if (modelResp != null) {
            Long databaseId = modelResp.getDatabaseId();
            return databaseService.getDatabase(databaseId, user);
        }
        return null;
    }

    @Override
    public void batchUpdateStatus(MetaBatchReq metaBatchReq, User user) {
        if (CollectionUtils.isEmpty(metaBatchReq.getIds())) {
            return;
        }
        ModelFilter modelFilter = new ModelFilter();
        modelFilter.setIds(metaBatchReq.getIds());
        List<ModelDO> modelDOS = modelRepository.getModelList(modelFilter);
        if (CollectionUtils.isEmpty(modelDOS)) {
            return;
        }
        modelDOS = modelDOS.stream().peek(modelDO -> {
            modelDO.setStatus(metaBatchReq.getStatus());
            modelDO.setUpdatedAt(new Date());
            modelDO.setUpdatedBy(user.getName());
            if (StatusEnum.OFFLINE.getCode().equals(metaBatchReq.getStatus())
                    || StatusEnum.DELETED.getCode().equals(metaBatchReq.getStatus())) {
                metricService.sendMetricEventBatch(Lists.newArrayList(modelDO.getId()),
                        EventType.DELETE, user);
                dimensionService.sendDimensionEventBatch(Lists.newArrayList(modelDO.getId()),
                        EventType.DELETE, user);
            } else if (StatusEnum.ONLINE.getCode().equals(metaBatchReq.getStatus())) {
                metricService.sendMetricEventBatch(Lists.newArrayList(modelDO.getId()),
                        EventType.ADD, user);
                dimensionService.sendDimensionEventBatch(Lists.newArrayList(modelDO.getId()),
                        EventType.ADD, user);
            }
        }).collect(Collectors.toList());
        modelRepository.batchUpdate(modelDOS);
    }

    @Override
    public void updateModelByDimAndMetric(Long modelId, List<DimensionReq> dimensionReqList,
            List<MetricReq> metricReqList, User user) {
        ModelDO modelDO = getModelDO(modelId);
        ModelDetail modelDetail = JsonUtil.toObject(modelDO.getModelDetail(), ModelDetail.class);
        if (!CollectionUtils.isEmpty(dimensionReqList)) {
            dimensionReqList.forEach(dimensionReq -> {
                Optional<Dimension> dimOptional = modelDetail.getDimensions().stream().filter(
                        dimension -> dimension.getBizName().equals(dimensionReq.getBizName()))
                        .findFirst();
                String dateFormat = null;
                if (dimensionReq.getExt().containsKey(DIMENSION_TIME_FORMAT)) {
                    dateFormat = (String) dimensionReq.getExt().get(DIMENSION_TIME_FORMAT);
                }
                if (dimOptional.isPresent()) {
                    Dimension dimension = dimOptional.get();
                    dimension.setExpr(dimensionReq.getExpr());
                    dimension.setName(dimensionReq.getName());
                    dimension.setType(DimensionType.valueOf(dimensionReq.getType()));
                    dimension.setDescription(dimensionReq.getDescription());
                    dimension.setDateFormat(dateFormat);
                    if (StringUtils.isNotBlank(dimensionReq.getAlias())) {
                        dimension.setAlias(dimensionReq.getAlias());
                    }
                } else {
                    Dimension dimension = Dimension.builder().name(dimensionReq.getName())
                            .bizName(dimensionReq.getBizName()).expr(dimensionReq.getExpr())
                            .type(DimensionType.valueOf(dimensionReq.getType()))
                            .dateFormat(dateFormat).description(dimensionReq.getDescription())
                            .alias(dimensionReq.getAlias())
                            .build();
                    modelDetail.getDimensions().add(dimension);
                }
            });
        }

        if (!CollectionUtils.isEmpty(metricReqList)) {
            if (modelDetail.getMeasures() == null) {
                modelDetail.setMeasures(new ArrayList<>());
            }
            // 目前modelDetail中的measure
            Map<String, Measure> mesureMap = modelDetail.getMeasures().stream()
                    .collect(Collectors.toMap(Measure::getBizName, a -> a, (k1, k2) -> k1));
            metricReqList.forEach(metricReq -> {
                if (MetricDefineType.MEASURE.equals(metricReq.getMetricDefineType())
                        && null != metricReq.getMetricDefineByMeasureParams()
                        && !CollectionUtils
                                .isEmpty(metricReq.getMetricDefineByMeasureParams().getMeasures())) {
                    for (Measure alterMeasure : metricReq.getMetricDefineByMeasureParams()
                            .getMeasures()) {
                        if (mesureMap.containsKey(alterMeasure.getBizName())) {
                            Measure measure = mesureMap.get(alterMeasure.getBizName());
                            BeanUtils.copyProperties(alterMeasure, measure);
                        } else {
                            modelDetail.getMeasures().add(alterMeasure);
                            mesureMap.put(alterMeasure.getBizName(), alterMeasure);
                        }
                    }
                }
            });
        }

        modelDO.setModelDetail(JsonUtil.toString(modelDetail));
        modelRepository.updateModel(modelDO);
    }

    @Override
    public void deleteModelDetailByDimAndMetric(Long modelId, List<DimensionDO> dimensionList,
            List<MetricDO> metricReqList) {
        ModelDO modelDO = getModelDO(modelId);
        ModelDetail modelDetail = JsonUtil.toObject(modelDO.getModelDetail(), ModelDetail.class);
        if (!CollectionUtils.isEmpty(dimensionList)) {
            dimensionList.forEach(dimensionReq -> {
                Optional<Dimension> dimOptional = modelDetail.getDimensions().stream().filter(
                        dimension -> dimension.getBizName().equals(dimensionReq.getBizName()))
                        .findFirst();
                if (dimOptional.isPresent()) {
                    Dimension dimension = dimOptional.get();
                    modelDetail.getDimensions().remove(dimension);
                }
            });
        }

        if (!CollectionUtils.isEmpty(metricReqList)) {
            metricReqList.forEach(metricReq -> {
                Optional<Measure> metricOptional = modelDetail.getMeasures().stream()
                        .filter(measure -> measure.getBizName().equals(metricReq.getBizName()))
                        .findFirst();
                if (metricOptional.isPresent()) {
                    Measure measure = metricOptional.get();
                    modelDetail.getMeasures().remove(measure);
                }
            });
        }

        modelDO.setModelDetail(JsonUtil.toString(modelDetail));
        modelRepository.updateModel(modelDO);
    }

    protected ModelDO getModelDO(Long id) {
        return modelRepository.getModelById(id);
    }

    private List<DateInfoReq> convert(List<DateInfoDO> dateInfoDOList) {
        List<DateInfoReq> dateInfoCommendList = new ArrayList<>();
        dateInfoDOList.forEach(dateInfoDO -> {
            DateInfoReq dateInfoCommend = new DateInfoReq();
            BeanUtils.copyProperties(dateInfoDO, dateInfoCommend);
            dateInfoCommend.setUnavailableDateList(
                    JsonUtil.toList(dateInfoDO.getUnavailableDateList(), String.class));
            dateInfoCommendList.add(dateInfoCommend);
        });
        return dateInfoCommendList;
    }

    public static boolean checkAdminPermission(Set<String> orgIds, User user, ModelResp modelResp) {
        List<String> admins = modelResp.getAdmins();
        List<String> adminOrgs = modelResp.getAdminOrgs();
        if (user.isSuperAdmin()) {
            return true;
        }
        String userName = user.getName();
        if (admins.contains(userName) || modelResp.getCreatedBy().equals(userName)) {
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

    public static boolean checkDataSetPermission(Set<String> orgIds, User user,
            ModelResp modelResp) {
        if (checkAdminPermission(orgIds, user, modelResp)) {
            return true;
        }
        List<String> viewers = modelResp.getViewers();
        List<String> viewOrgs = modelResp.getViewOrgs();
        if (user.isSuperAdmin()) {
            return true;
        }
        if (modelResp.openToAll()) {
            return true;
        }
        String userName = user.getName();
        if (viewers.contains(userName) || modelResp.getCreatedBy().equals(userName)) {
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

    private void sendEvent(ModelDO modelDO, EventType eventType, User user) {
        DataItem dataItem = getDataItem(modelDO);
        eventPublisher.publishEvent(
                new DataEvent(this, Lists.newArrayList(dataItem), eventType, user.getName()));
    }

    private DataItem getDataItem(ModelDO modelDO) {
        return DataItem.builder().id(modelDO.getId().toString()).name(modelDO.getName())
                .bizName(modelDO.getBizName()).modelId(modelDO.getId().toString())
                .domainId(modelDO.getDomainId().toString()).type(TypeEnums.MODEL).build();
    }

}
