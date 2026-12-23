package com.tencent.supersonic.demo;

import com.google.common.collect.Lists;
import com.tencent.supersonic.common.pojo.enums.StatusEnum;
import com.tencent.supersonic.common.pojo.enums.TypeEnums;
import com.tencent.supersonic.common.util.ContextUtils;
import com.tencent.supersonic.headless.api.pojo.AggregateTypeDefaultConfig;
import com.tencent.supersonic.headless.api.pojo.DataSetDetail;
import com.tencent.supersonic.headless.api.pojo.DataSetModelConfig;
import com.tencent.supersonic.headless.api.pojo.DetailTypeDefaultConfig;
import com.tencent.supersonic.headless.api.pojo.Dimension;
import com.tencent.supersonic.headless.api.pojo.Identify;
import com.tencent.supersonic.headless.api.pojo.Measure;
import com.tencent.supersonic.headless.api.pojo.ModelDetail;
import com.tencent.supersonic.headless.api.pojo.QueryConfig;
import com.tencent.supersonic.headless.api.pojo.enums.DimensionType;
import com.tencent.supersonic.headless.api.pojo.enums.IdentifyType;
import com.tencent.supersonic.headless.api.pojo.request.DataSetReq;
import com.tencent.supersonic.headless.api.pojo.request.DomainReq;
import com.tencent.supersonic.headless.api.pojo.request.MetricReq;
import com.tencent.supersonic.headless.api.pojo.request.ModelReq;
import com.tencent.supersonic.headless.api.pojo.response.DataSetResp;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.api.pojo.response.DomainResp;
import com.tencent.supersonic.headless.api.pojo.response.MetricResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * 4-row Chinese department budget demo dataset ("部门预算数据集") designed to benchmark
 * cross-dataset Chinese-English entity alignment ("人力资源部" <-> "HR", "销售部" <-> "sales",
 * "市场部" <-> "marketing", "战略部" <-> "strategy") and ratio synthesis with S2VisitsDemo.
 */
@Component
@Slf4j
@Order(4)
public class S2DeptBudgetDemo extends S2BaseDemo {

    public static final String DOMAIN_BIZ_NAME = "dept_budget";
    public static final String DATASET_NAME = "部门预算数据集";

    public S2DeptBudgetDemo(DemoSupport demoSupport) {
        super(demoSupport);
    }

    @Override
    public void doRun() {
        try {
            ensurePhysicalTableAndSeedData();
            DomainResp domain = addDomain();
            ModelResp model = addModel(domain, demoDatabase);
            updateMetricUnits(model);
            addDataSet(domain, model);
            loadDictWord();
        } catch (Exception e) {
            log.error("Failed to initialize S2DeptBudgetDemo", e);
        }
    }

    @Override
    protected boolean checkNeedToRun() {
        ensurePhysicalTableAndSeedData();
        List<DomainResp> domainList = domainService.getDomainList();
        for (DomainResp domainResp : domainList) {
            if (DOMAIN_BIZ_NAME.equalsIgnoreCase(domainResp.getBizName())) {
                log.info("Already exist domain:{}, no need to re-create metadata", DOMAIN_BIZ_NAME);
                return false;
            }
        }
        return true;
    }

    private void ensurePhysicalTableAndSeedData() {
        try {
            JdbcTemplate jdbcTemplate = ContextUtils.getBean(JdbcTemplate.class);
            if (jdbcTemplate == null) {
                return;
            }
            jdbcTemplate.execute(
                    "CREATE TABLE IF NOT EXISTS s2_dept_budget ("
                            + "dept_name VARCHAR(200) NOT NULL PRIMARY KEY, "
                            + "fiscal_year VARCHAR(20) NOT NULL, "
                            + "annual_budget DOUBLE PRECISION NOT NULL, "
                            + "headcount INT NOT NULL)");
            Object[][] rows = new Object[][] {
                    {"人力资源部", "2026", 120.0, 10},
                    {"销售部", "2026", 320.0, 20},
                    {"市场部", "2026", 340.0, 18},
                    {"战略部", "2026", 200.0, 12}
            };
            for (Object[] row : rows) {
                Integer count = jdbcTemplate.queryForObject(
                        "SELECT COUNT(1) FROM s2_dept_budget WHERE dept_name = ?",
                        Integer.class, row[0]);
                if (count == null || count == 0) {
                    jdbcTemplate.update(
                            "INSERT INTO s2_dept_budget (dept_name, fiscal_year, annual_budget, headcount) "
                                    + "VALUES (?, ?, ?, ?)",
                            row[0], row[1], row[2], row[3]);
                }
            }
        } catch (Exception e) {
            log.warn("Could not ensure s2_dept_budget table/seed rows automatically: {}", e.getMessage());
        }
    }

    private DomainResp addDomain() {
        DomainReq domainReq = new DomainReq();
        domainReq.setName("部门预算域");
        domainReq.setBizName(DOMAIN_BIZ_NAME);
        domainReq.setParentId(0L);
        domainReq.setStatus(StatusEnum.ONLINE.getCode());
        domainReq.setViewers(Arrays.asList("admin", "tom", "jack"));
        domainReq.setViewOrgs(Collections.singletonList("1"));
        domainReq.setAdmins(Arrays.asList("admin", "alice"));
        domainReq.setAdminOrgs(Collections.emptyList());
        domainReq.setIsOpen(1);
        return domainService.createDomain(domainReq, defaultUser);
    }

    private ModelResp addModel(DomainResp domain, DatabaseResp s2Database) throws Exception {
        ModelReq modelReq = new ModelReq();
        modelReq.setName("部门预算模型");
        modelReq.setBizName("s2_dept_budget");
        modelReq.setDescription("各部门年度预算（万元）与编制人数信息");
        modelReq.setDatabaseId(s2Database.getId());
        modelReq.setDomainId(domain.getId());
        modelReq.setViewers(Arrays.asList("admin", "tom", "jack"));
        modelReq.setViewOrgs(Collections.singletonList("1"));
        modelReq.setAdmins(Collections.singletonList("admin"));
        modelReq.setAdminOrgs(Collections.emptyList());

        ModelDetail modelDetail = new ModelDetail();
        List<Identify> identifiers = new ArrayList<>();
        identifiers.add(new Identify("部门名称", IdentifyType.primary.name(), "dept_name", 1));
        modelDetail.setIdentifiers(identifiers);

        List<Dimension> dimensions = new ArrayList<>();
        dimensions.add(new Dimension("部门名称", "dept_name", DimensionType.categorical, 1));
        dimensions.add(new Dimension("财年", "fiscal_year", DimensionType.categorical, 1));
        modelDetail.setDimensions(dimensions);

        Measure budgetMeasure = new Measure("年度预算", "annual_budget", "sum", 1);
        Measure headcountMeasure = new Measure("编制人数", "headcount", "sum", 1);
        modelDetail.setMeasures(Lists.newArrayList(budgetMeasure, headcountMeasure));
        modelDetail.setQueryType("sql_query");
        modelDetail.setSqlQuery("select dept_name, fiscal_year, annual_budget, headcount from s2_dept_budget");
        modelReq.setModelDetail(modelDetail);

        ModelResp modelResp = modelService.createModel(modelReq, defaultUser);
        enableDimensionValue(getDimension("dept_name", modelResp));
        return modelResp;
    }

    private void updateMetricUnits(ModelResp model) {
        updateMetricUnit(model, "annual_budget", "万元", "部门年度预算（单位：万元）");
        updateMetricUnit(model, "headcount", "人", "部门编制人数（单位：人）");
    }

    private void updateMetricUnit(ModelResp model, String bizName, String unit, String desc) {
        try {
            MetricResp metric = getMetric(bizName, model);
            if (metric == null) {
                return;
            }
            MetricReq req = new MetricReq();
            BeanUtils.copyProperties(metric, req);
            req.setUnit(unit);
            req.setDescription(desc);
            metricService.updateMetric(req, defaultUser);
        } catch (Exception e) {
            log.warn("Failed to set unit for metric {}: {}", bizName, e.getMessage());
        }
    }

    private long addDataSet(DomainResp domain, ModelResp model) {
        DataSetReq dataSetReq = new DataSetReq();
        dataSetReq.setName(DATASET_NAME);
        dataSetReq.setBizName("dept_budget");
        dataSetReq.setDomainId(domain.getId());
        dataSetReq.setDescription("包含各部门年度预算（万元）与编制人数等财务编制信息");
        dataSetReq.setAdmins(Lists.newArrayList("admin", "jack"));
        List<DataSetModelConfig> dataSetModelConfigs = getDataSetModelConfigs(domain.getId());
        DataSetDetail dataSetDetail = new DataSetDetail();
        dataSetDetail.setDataSetModelConfigs(dataSetModelConfigs);
        dataSetReq.setDataSetDetail(dataSetDetail);
        dataSetReq.setTypeEnum(TypeEnums.DATASET);
        QueryConfig queryConfig = new QueryConfig();
        queryConfig.setDetailTypeDefaultConfig(new DetailTypeDefaultConfig());
        queryConfig.setAggregateTypeDefaultConfig(new AggregateTypeDefaultConfig());
        dataSetReq.setQueryConfig(queryConfig);
        DataSetResp dataSetResp = dataSetService.save(dataSetReq, defaultUser);
        return dataSetResp.getId();
    }
}
