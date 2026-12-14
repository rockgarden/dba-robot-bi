package com.tencent.supersonic.headless.server.service;

import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.DataTypeEnums;
import com.tencent.supersonic.common.pojo.enums.SensitiveLevelEnum;
import com.tencent.supersonic.common.pojo.exception.CommonException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.headless.api.pojo.DimValueMap;
import com.tencent.supersonic.headless.api.pojo.Dimension;
import com.tencent.supersonic.headless.api.pojo.DimensionTimeTypeParams;
import com.tencent.supersonic.headless.api.pojo.Field;
import com.tencent.supersonic.headless.api.pojo.ModelDetail;
import com.tencent.supersonic.headless.api.pojo.enums.DimensionType;
import com.tencent.supersonic.headless.api.pojo.request.DimensionReq;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.server.persistence.dataobject.DimensionDO;
import com.tencent.supersonic.headless.server.persistence.repository.DimensionRepository;
import com.tencent.supersonic.headless.server.service.impl.DimensionServiceImpl;
import com.tencent.supersonic.headless.server.utils.AliasGenerateHelper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.context.ApplicationEventPublisher;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

class DimensionServiceImplTest {

    private DimensionServiceImpl buildService(DimensionRepository dimensionRepository,
            ModelService modelService, AliasGenerateHelper aliasGenerateHelper) {
        DatabaseService databaseService = Mockito.mock(DatabaseService.class);
        ModelRelaService modelRelaService = Mockito.mock(ModelRelaService.class);
        DataSetService dataSetService = Mockito.mock(DataSetService.class);
        ApplicationEventPublisher eventPublisher = Mockito.mock(ApplicationEventPublisher.class);
        return new DimensionServiceImpl(dimensionRepository, modelService, aliasGenerateHelper,
                databaseService, modelRelaService, dataSetService, eventPublisher);
    }

    @Test
    void mockDimensionDescriptionEnrichesModelContextTimeFormatAndValueMaps() {
        DimensionRepository dimensionRepository = Mockito.mock(DimensionRepository.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        DimensionServiceImpl service =
                buildService(dimensionRepository, modelService, aliasGenerateHelper);

        ModelResp model = new ModelResp();
        model.setId(7L);
        model.setName("歌手模型");
        model.setBizName("singer");
        model.setDescription("记录歌手基础档案与活跃数据");
        ModelDetail detail = new ModelDetail();
        detail.setTableQuery("dw_singer");
        Dimension modelDim = new Dimension("数据日期", "imp_date", "imp_date",
                DimensionType.partition_time, "VARCHAR", 1);
        modelDim.setDateFormat("yyyy-MM-dd");
        modelDim.setTypeParams(new DimensionTimeTypeParams("true", "day"));
        detail.setDimensions(List.of(modelDim));
        detail.setFields(List.of(Field.builder().fieldName("imp_date").dataType("VARCHAR").build()));
        model.setModelDetail(detail);
        when(modelService.getModel(7L)).thenReturn(model);

        when(aliasGenerateHelper.generateDimensionDescription(
                any(AliasGenerateHelper.DimensionDescContext.class)))
                .thenReturn("按天统计的数据分区日期，格式为 yyyy-MM-dd。");

        DimensionReq req = new DimensionReq();
        req.setModelId(7L);
        req.setName("数据日期");
        req.setBizName("imp_date");
        req.setType("partition_time");
        req.setExpr("imp_date");
        req.setDataType(DataTypeEnums.UNKNOWN);
        req.setSensitiveLevel(SensitiveLevelEnum.LOW.getCode());
        Map<String, Object> ext = new HashMap<>();
        ext.put("prompt", null);
        req.setExt(ext);

        String result = service.mockDimensionDescription(req, User.getDefaultUser());
        assertEquals("按天统计的数据分区日期，格式为 yyyy-MM-dd。", result);

        ArgumentCaptor<AliasGenerateHelper.DimensionDescContext> captor =
                ArgumentCaptor.forClass(AliasGenerateHelper.DimensionDescContext.class);
        Mockito.verify(aliasGenerateHelper).generateDimensionDescription(captor.capture());
        AliasGenerateHelper.DimensionDescContext ctx = captor.getValue();
        assertEquals("歌手模型", ctx.getModelName());
        assertEquals("dw_singer", ctx.getTableName());
        assertEquals("VARCHAR", ctx.getDataType());
        assertEquals("yyyy-MM-dd", ctx.getTimeFormat());
        assertEquals("day", ctx.getTypeParams().getTimeGranularity());
        assertNull(ctx.getCustomPrompt());
    }

    @Test
    void mockDimensionDescriptionBackfillsFromSavedDimensionAndIncludesValueMaps() {
        DimensionRepository dimensionRepository = Mockito.mock(DimensionRepository.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        DimensionServiceImpl service =
                buildService(dimensionRepository, modelService, aliasGenerateHelper);

        DimensionDO savedDo = new DimensionDO();
        savedDo.setId(21L);
        savedDo.setModelId(7L);
        savedDo.setName("渠道类型");
        savedDo.setBizName("channel_type");
        savedDo.setType("categorical");
        savedDo.setSemanticType("ID");
        savedDo.setExpr("CASE WHEN ch = 1 THEN 'APP' ELSE 'WEB' END");
        savedDo.setIsTag(1);
        when(dimensionRepository.getDimensionById(21L)).thenReturn(savedDo);

        ModelResp model = new ModelResp();
        model.setId(7L);
        model.setName("渠道模型");
        ModelDetail detail = new ModelDetail();
        // Dimension 构造默认带 dateFormat="yyyy-MM-dd"，非时间维度不应错误透出 timeFormat
        Dimension modelDim = new Dimension("渠道类型", "channel_type", "channel_type",
                DimensionType.categorical, "VARCHAR", 1);
        detail.setDimensions(List.of(modelDim));
        model.setModelDetail(detail);
        when(modelService.getModel(7L)).thenReturn(model);

        when(aliasGenerateHelper.generateDimensionDescription(
                any(AliasGenerateHelper.DimensionDescContext.class)))
                .thenReturn("标识用户访问渠道类型，支持按 APP/WEB 分组统计。");

        DimValueMap vm = new DimValueMap();
        vm.setTechName("1");
        vm.setBizName("APP");

        DimensionReq req = new DimensionReq();
        req.setId(21L);
        req.setName("渠道类型");
        req.setDimValueMaps(List.of(vm));

        service.mockDimensionDescription(req, User.getDefaultUser());
        ArgumentCaptor<AliasGenerateHelper.DimensionDescContext> captor =
                ArgumentCaptor.forClass(AliasGenerateHelper.DimensionDescContext.class);
        Mockito.verify(aliasGenerateHelper).generateDimensionDescription(captor.capture());
        AliasGenerateHelper.DimensionDescContext ctx = captor.getValue();
        assertEquals("channel_type", ctx.getBizName());
        assertEquals("ID", ctx.getSemanticType());
        assertNull(ctx.getTimeFormat());
        assertEquals("CASE WHEN ch = 1 THEN 'APP' ELSE 'WEB' END", ctx.getExpr());
        assertEquals(1, ctx.getIsTag());
        assertEquals(1, ctx.getDimValueMaps().size());
        assertEquals("APP", ctx.getDimValueMaps().get(0).getBizName());
    }

    @Test
    void mockDimensionDescriptionValidatesEmptyInputAndBlankLlmOutput() {
        DimensionRepository dimensionRepository = Mockito.mock(DimensionRepository.class);
        ModelService modelService = Mockito.mock(ModelService.class);
        AliasGenerateHelper aliasGenerateHelper = Mockito.mock(AliasGenerateHelper.class);
        DimensionServiceImpl service =
                buildService(dimensionRepository, modelService, aliasGenerateHelper);

        assertThrows(InvalidArgumentException.class,
                () -> service.mockDimensionDescription(null, User.getDefaultUser()));
        assertThrows(InvalidArgumentException.class,
                () -> service.mockDimensionDescription(new DimensionReq(), User.getDefaultUser()));

        when(aliasGenerateHelper.generateDimensionDescription(
                any(AliasGenerateHelper.DimensionDescContext.class))).thenReturn("");
        DimensionReq req = new DimensionReq();
        req.setName("流派");
        assertThrows(CommonException.class,
                () -> service.mockDimensionDescription(req, User.getDefaultUser()));
    }
}
