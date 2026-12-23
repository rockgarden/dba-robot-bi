package com.tencent.supersonic.headless.chat.mapper;

import com.tencent.supersonic.common.pojo.enums.Text2SQLType;
import com.tencent.supersonic.common.util.ContextUtils;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaElementType;
import com.tencent.supersonic.headless.api.pojo.SemanticSchema;
import com.tencent.supersonic.headless.api.pojo.enums.MapModeEnum;
import com.tencent.supersonic.headless.api.pojo.request.QueryNLReq;
import com.tencent.supersonic.headless.chat.ChatQueryContext;
import com.tencent.supersonic.headless.chat.knowledge.EmbeddingResult;
import com.tencent.supersonic.headless.chat.knowledge.helper.HanlpHelper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.MockedStatic;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class EmbeddingMapperTest {

    @Test
    void resolvesCleanBizNameForValueMatchesWithoutAffectingMetricsOrDimensions() {
        EmbeddingResult valueResult = new EmbeddingResult();
        valueResult.setName("用户名:lucy lucy");
        Map<String, String> valueMetadata = new HashMap<>();
        valueMetadata.put("bizName", "lucy");
        valueMetadata.put("type", "VALUE");
        valueResult.setMetadata(valueMetadata);
        assertEquals("lucy", EmbeddingMapper.resolveMatchWord(SchemaElementType.VALUE, valueResult));

        EmbeddingResult valueWithoutBizName = new EmbeddingResult();
        valueWithoutBizName.setName("lucy");
        valueWithoutBizName.setMetadata(Collections.singletonMap("type", "VALUE"));
        assertEquals("lucy",
                EmbeddingMapper.resolveMatchWord(SchemaElementType.VALUE, valueWithoutBizName));

        EmbeddingResult dimensionResult = new EmbeddingResult();
        dimensionResult.setName("部门");
        dimensionResult.setMetadata(Collections.singletonMap("bizName", "department"));
        assertEquals("部门",
                EmbeddingMapper.resolveMatchWord(SchemaElementType.DIMENSION, dimensionResult));
    }

    @Test
    void scopesRecallToAgentSelectedDataSetsFallsBackOnRecallFailureAndSkipsOnNoMatch() {
        EmbeddingMapper mapper = new EmbeddingMapper();

        DataSetSchema ds1 = new DataSetSchema();
        ds1.setDataSet(SchemaElement.builder().id(1L).dataSetId(1L).name("访问数据")
                .type(SchemaElementType.DATASET).build());
        ds1.setMetrics(Collections.singleton(SchemaElement.builder().id(10L).dataSetId(1L)
                .name("访问次数").bizName("pv").type(SchemaElementType.METRIC).build()));

        DataSetSchema ds2 = new DataSetSchema();
        ds2.setDataSet(SchemaElement.builder().id(2L).dataSetId(2L).name("企业数据")
                .type(SchemaElementType.DATASET).build());
        ds2.setMetrics(Collections.singleton(SchemaElement.builder().id(20L).dataSetId(2L)
                .name("利润").bizName("profit").type(SchemaElementType.METRIC).build()));

        Set<Long> allRequested = new LinkedHashSet<>(Arrays.asList(1L, 2L));

        // 1. Agent selected {1} -> resolveEffectiveDataSetIds returns {1}, doMap passes {1} and drops dataset 2 leak
        QueryNLReq scopedReq = new QueryNLReq();
        scopedReq.setQueryText("访问次数");
        scopedReq.setDataSetIds(allRequested);
        scopedReq.setText2SQLType(Text2SQLType.LLM_OR_RULE);
        scopedReq.setMapModeEnum(MapModeEnum.STRICT);
        ChatQueryContext scopedCtx = new ChatQueryContext(scopedReq);
        scopedCtx.setAgentEnabled(true);
        scopedCtx.setAgentSelectedDataSetIds(Collections.singleton(1L));
        scopedCtx.setDataSetRecallFailed(false);
        scopedCtx.setModelIdToDataSetIds(Collections.emptyMap());
        scopedCtx.setSemanticSchema(new SemanticSchema(Arrays.asList(ds1, ds2)));

        assertEquals(Collections.singleton(1L), mapper.resolveEffectiveDataSetIds(scopedCtx));

        EmbeddingResult ds1Match = new EmbeddingResult();
        ds1Match.setId("10_");
        ds1Match.setName("访问次数");
        ds1Match.setDetectWord("访问次数");
        ds1Match.setSimilarity(0.99);
        Map<String, String> meta1 = new HashMap<>();
        meta1.put("dataSetId", "1_");
        meta1.put("type", "METRIC");
        ds1Match.setMetadata(meta1);

        EmbeddingResult ds2Leak = new EmbeddingResult();
        ds2Leak.setId("20_");
        ds2Leak.setName("利润");
        ds2Leak.setDetectWord("利润");
        ds2Leak.setSimilarity(0.95);
        Map<String, String> meta2 = new HashMap<>();
        meta2.put("dataSetId", "2_");
        meta2.put("type", "METRIC");
        ds2Leak.setMetadata(meta2);

        EmbeddingMatchStrategy strategy = mock(EmbeddingMatchStrategy.class);
        MatchText matchText = MatchText.builder().regText("访问次数").detectSegment("访问次数").build();
        when(strategy.match(any(), anyList(), any()))
                .thenReturn(Collections.singletonMap(matchText, Arrays.asList(ds1Match, ds2Leak)));

        try (MockedStatic<ContextUtils> contextUtils = mockStatic(ContextUtils.class);
                MockedStatic<HanlpHelper> hanlpHelper = mockStatic(HanlpHelper.class)) {
            contextUtils.when(() -> ContextUtils.getBean(EmbeddingMatchStrategy.class))
                    .thenReturn(strategy);
            contextUtils.when(() -> ContextUtils.getBean(MapperConfig.class)).thenReturn(null);
            hanlpHelper.when(() -> HanlpHelper.getTerms(anyString(), any()))
                    .thenReturn(Collections.emptyList());
            hanlpHelper.when(() -> HanlpHelper.getTerms(anyList(), any()))
                    .thenReturn(Collections.emptyList());

            mapper.doMap(scopedCtx);

            @SuppressWarnings("unchecked")
            ArgumentCaptor<Set<Long>> dsIdCaptor = ArgumentCaptor.forClass(Set.class);
            verify(strategy).match(any(), anyList(), dsIdCaptor.capture());
            assertEquals(Collections.singleton(1L), dsIdCaptor.getValue());
            assertTrue(scopedCtx.getMapInfo().getDataSetElementMatches().containsKey(1L));
            assertFalse(scopedCtx.getMapInfo().getDataSetElementMatches().containsKey(2L));
        }

        // 2. dataSetRecallFailed=true -> falls back to full requested {1, 2}
        scopedCtx.setDataSetRecallFailed(true);
        assertEquals(allRequested, mapper.resolveEffectiveDataSetIds(scopedCtx));

        // 3. noMatchingDataSet=true -> BaseMapper.map skips downstream EmbeddingMapper completely
        ChatQueryContext noMatchCtx = new ChatQueryContext(scopedReq);
        noMatchCtx.setAgentEnabled(true);
        noMatchCtx.setNoMatchingDataSet(true);
        EmbeddingMatchStrategy skippedStrategy = mock(EmbeddingMatchStrategy.class);
        try (MockedStatic<ContextUtils> contextUtils = mockStatic(ContextUtils.class)) {
            contextUtils.when(() -> ContextUtils.getBean(EmbeddingMatchStrategy.class))
                    .thenReturn(skippedStrategy);
            mapper.map(noMatchCtx);
            verifyNoInteractions(skippedStrategy);
        }
    }
}
