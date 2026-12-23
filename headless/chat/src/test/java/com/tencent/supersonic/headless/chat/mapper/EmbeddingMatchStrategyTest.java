package com.tencent.supersonic.headless.chat.mapper;

import com.tencent.supersonic.common.langchain4j.provider.ModelProvider;
import com.tencent.supersonic.common.langchain4j.store.embedding.Retrieval;
import com.tencent.supersonic.common.langchain4j.store.embedding.RetrieveQuery;
import com.tencent.supersonic.common.langchain4j.store.embedding.RetrieveQueryResult;
import com.tencent.supersonic.common.pojo.enums.Text2SQLType;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaElementMatch;
import com.tencent.supersonic.headless.api.pojo.SchemaElementType;
import com.tencent.supersonic.headless.api.pojo.SemanticSchema;
import com.tencent.supersonic.headless.api.pojo.enums.MapModeEnum;
import com.tencent.supersonic.headless.api.pojo.request.QueryNLReq;
import com.tencent.supersonic.headless.chat.ChatQueryContext;
import com.tencent.supersonic.headless.chat.knowledge.EmbeddingResult;
import com.tencent.supersonic.headless.chat.knowledge.MetaEmbeddingService;
import dev.langchain4j.model.chat.ChatLanguageModel;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.MockedStatic;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class EmbeddingMatchStrategyTest {

    @Test
    void embeddingMapperSkipsWhenSkipEmbeddingMapperFlagIsSet() {
        EmbeddingMapper mapper = new EmbeddingMapper();
        QueryNLReq req = new QueryNLReq();
        req.setText2SQLType(Text2SQLType.LLM_OR_RULE);
        req.setMapModeEnum(MapModeEnum.STRICT);
        req.setSkipEmbeddingMapper(true);
        assertFalse(mapper.accept(new ChatQueryContext(req)));

        req.setSkipEmbeddingMapper(false);
        assertTrue(mapper.accept(new ChatQueryContext(req)));
    }

    @Test
    void detectMergesSlidingWindowAndHanlpSegmentsIntoSingleLlmFilterCall() {
        EmbeddingMatchStrategy strategy = new EmbeddingMatchStrategy();
        MapperConfig mapperConfig = mock(MapperConfig.class);
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_USE_LLM)).thenReturn("true");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_TEXT_SIZE)).thenReturn("3");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_TEXT_STEP)).thenReturn("2");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_ALLOWED_SEGMENT_NATURE))
                .thenReturn("w");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_BATCH)).thenReturn("50");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_THRESHOLD)).thenReturn("0.5");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_NUMBER)).thenReturn("5");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_ROUND_NUMBER)).thenReturn("10");

        MetaEmbeddingService embeddingService = mock(MetaEmbeddingService.class);
        when(embeddingService.retrieveQuery(any(RetrieveQuery.class), anyInt(), any(), any()))
                .thenAnswer(invocation -> {
                    RetrieveQuery rq = invocation.getArgument(0);
                    List<RetrieveQueryResult> out = new ArrayList<>();
                    for (String q : rq.getQueryTextsList()) {
                        RetrieveQueryResult rqr = new RetrieveQueryResult();
                        rqr.setQuery(q);
                        Retrieval r = new Retrieval();
                        r.setId("9_metric");
                        r.setQuery("利润");
                        r.setSimilarity(0.98);
                        Map<String, Object> meta = new HashMap<>();
                        meta.put("dataSetId", "2_");
                        meta.put("type", "METRIC");
                        r.setMetadata(meta);
                        rqr.setRetrieval(new ArrayList<>(Collections.singletonList(r)));
                        out.add(rqr);
                    }
                    return out;
                });

        ThreadPoolExecutor executor = new ThreadPoolExecutor(2, 2, 10, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>());
        ReflectionTestUtils.setField(strategy, "mapperConfig", mapperConfig);
        ReflectionTestUtils.setField(strategy, "metaEmbeddingService", embeddingService);
        ReflectionTestUtils.setField(strategy, "executor", executor);

        QueryNLReq req = new QueryNLReq();
        req.setQueryText("查询利润最高的品牌");
        ChatQueryContext ctx = new ChatQueryContext(req);
        ctx.setModelIdToDataSetIds(Collections.emptyMap());

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        when(mockModel.generate(anyString())).thenReturn("[\"9_metric\"]");

        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            List<EmbeddingResult> results = strategy.detect(ctx, Collections.emptyList(),
                    Set.of(2L));

            assertEquals(1, results.size());
            assertEquals("9_metric", results.get(0).getId());
            assertTrue(results.get(0).isLlmMatched());
            // 滑窗与分词合并后仅调用 1 次 LLM Filter（优化前为 2 次）
            verify(mockModel, times(1)).generate(anyString());
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void detectSkipsLlmFilterWhenVectorRecallReturnsEmpty() {
        EmbeddingMatchStrategy strategy = new EmbeddingMatchStrategy();
        MapperConfig mapperConfig = mock(MapperConfig.class);
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_USE_LLM)).thenReturn("true");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_TEXT_SIZE)).thenReturn("3");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_TEXT_STEP)).thenReturn("2");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_ALLOWED_SEGMENT_NATURE))
                .thenReturn("w");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_BATCH)).thenReturn("50");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_THRESHOLD)).thenReturn("0.5");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_NUMBER)).thenReturn("5");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_ROUND_NUMBER)).thenReturn("10");

        MetaEmbeddingService embeddingService = mock(MetaEmbeddingService.class);
        when(embeddingService.retrieveQuery(any(RetrieveQuery.class), anyInt(), any(), any()))
                .thenReturn(Collections.emptyList());

        ThreadPoolExecutor executor = new ThreadPoolExecutor(1, 1, 10, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>());
        ReflectionTestUtils.setField(strategy, "mapperConfig", mapperConfig);
        ReflectionTestUtils.setField(strategy, "metaEmbeddingService", embeddingService);
        ReflectionTestUtils.setField(strategy, "executor", executor);

        QueryNLReq req = new QueryNLReq();
        req.setQueryText("查天气");
        ChatQueryContext ctx = new ChatQueryContext(req);
        ctx.setModelIdToDataSetIds(Collections.emptyMap());

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            List<EmbeddingResult> results = strategy.detect(ctx, Collections.emptyList(),
                    Set.of(1L));

            assertTrue(results.isEmpty());
            verifyNoInteractions(mockModel);
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void detectSkipsLlmFilterInAgentModeWhenOnlyLiteralOrShadowedValuesExist() {
        EmbeddingMatchStrategy strategy = new EmbeddingMatchStrategy();
        MapperConfig mapperConfig = buildAgentSkipMapperConfig("0.9");

        List<String> capturedSegments = new ArrayList<>();
        MetaEmbeddingService embeddingService = mock(MetaEmbeddingService.class);
        when(embeddingService.retrieveQuery(any(RetrieveQuery.class), anyInt(), any(), any()))
                .thenAnswer(invocation -> {
                    RetrieveQuery rq = invocation.getArgument(0);
                    capturedSegments.addAll(rq.getQueryTextsList());
                    List<RetrieveQueryResult> out = new ArrayList<>();
                    for (String q : rq.getQueryTextsList()) {
                        RetrieveQueryResult rqr = new RetrieveQueryResult();
                        rqr.setQuery(q);
                        List<Retrieval> retrievals = new ArrayList<>();
                        retrievals.add(buildRetrieval("3_metric", "访问次数", 0.99, "1_", "METRIC", "访问次数", null));
                        if ("202".equals(q)) {
                            // 规则 1: 纯数字噪声 detectWord
                            retrievals.add(buildRetrieval("1_strategy_value", "strategy", 0.9017, "1_", "VALUE", "部门:strategy", "strategy"));
                        } else if ("按".equals(q)) {
                            // 规则 1: 单字噪声 detectWord（如 SNG-01 中的 "按"）
                            retrievals.add(buildRetrieval("1_single_char_value", "HR", 0.9186, "1_", "VALUE", "部门:HR", "HR"));
                        } else if ("部门".equals(q)) {
                            // 规则 2: Schema 维度同名遮蔽
                            retrievals.add(buildRetrieval("1_HR_value", "HR", 0.9769, "1_", "VALUE", "部门:HR", "HR"));
                        } else if ("sales".equals(q)) {
                            // 规则 3: 原文字面值直通 + 规则 4: 遮蔽同 detectWord 的 marketing
                            retrievals.add(buildRetrieval("1_sales_value", "sales", 0.9745, "1_", "VALUE", "部门:sales", "sales"));
                            retrievals.add(buildRetrieval("1_marketing_value", "marketing", 0.9228, "1_", "VALUE", "部门:marketing", "marketing"));
                        }
                        rqr.setRetrieval(retrievals);
                        out.add(rqr);
                    }
                    return out;
                });

        ThreadPoolExecutor executor = new ThreadPoolExecutor(2, 2, 10, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>());
        ReflectionTestUtils.setField(strategy, "mapperConfig", mapperConfig);
        ReflectionTestUtils.setField(strategy, "metaEmbeddingService", embeddingService);
        ReflectionTestUtils.setField(strategy, "executor", executor);

        QueryNLReq req = new QueryNLReq();
        req.setQueryText("按最近14天 sales 部门的访问次数");
        req.setDataSetIds(Set.of(1L));
        ChatQueryContext ctx = new ChatQueryContext(req);
        ctx.setAgentEnabled(true);
        ctx.setModelIdToDataSetIds(Collections.emptyMap());
        ctx.setSemanticSchema(buildS2SemanticSchema());

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            List<EmbeddingResult> results = strategy.detect(ctx, Collections.emptyList(),
                    Set.of(1L));

            // 1. 零未校验值 -> 0ms 跳过 LLM Filter
            verifyNoInteractions(mockModel);
            // 2. 仍保留 HanLP 完整词段切分
            assertTrue(capturedSegments.stream().anyMatch(seg -> seg.length() != 3));
            // 3. 仅保留 metric 和原文精确命中的 sales，丢弃噪声/遮蔽项
            assertEquals(2, results.size());
            assertTrue(results.stream().anyMatch(r -> "3_metric".equals(r.getId())));
            assertTrue(results.stream().anyMatch(r -> "1_sales_value".equals(r.getId())));
            assertFalse(results.stream().anyMatch(r -> "1_strategy_value".equals(r.getId())));
            assertFalse(results.stream().anyMatch(r -> "1_single_char_value".equals(r.getId())));
            assertFalse(results.stream().anyMatch(r -> "1_HR_value".equals(r.getId())));
            assertFalse(results.stream().anyMatch(r -> "1_marketing_value".equals(r.getId())));
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void detectUsesValueOnlyLlmFilterInAgentModeAndPreservesTwoCharValueThroughMapFilter() {
        EmbeddingMatchStrategy strategy = new EmbeddingMatchStrategy();
        MapperConfig mapperConfig = buildAgentSkipMapperConfig("0.9");

        MetaEmbeddingService embeddingService = mock(MetaEmbeddingService.class);
        when(embeddingService.retrieveQuery(any(RetrieveQuery.class), anyInt(), any(), any()))
                .thenAnswer(invocation -> {
                    RetrieveQuery rq = invocation.getArgument(0);
                    List<RetrieveQueryResult> out = new ArrayList<>();
                    for (String q : rq.getQueryTextsList()) {
                        RetrieveQueryResult rqr = new RetrieveQueryResult();
                        rqr.setQuery(q);
                        List<Retrieval> retrievals = new ArrayList<>();
                        retrievals.add(buildRetrieval("3_metric", "访问次数", 0.99, "1_", "METRIC", "访问次数", null));
                        if ("资源部".equals(q)) {
                            retrievals.add(buildRetrieval("1_HR_value", "部门:HR HR", 0.9334, "1_", "VALUE", "部门:HR HR", "HR"));
                            retrievals.add(buildRetrieval("1_strategy_value", "部门:strategy strategy", 0.9217, "1_", "VALUE", "部门:strategy strategy", "strategy"));
                        }
                        rqr.setRetrieval(retrievals);
                        out.add(rqr);
                    }
                    return out;
                });

        ThreadPoolExecutor executor = new ThreadPoolExecutor(2, 2, 10, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>());
        ReflectionTestUtils.setField(strategy, "mapperConfig", mapperConfig);
        ReflectionTestUtils.setField(strategy, "metaEmbeddingService", embeddingService);
        ReflectionTestUtils.setField(strategy, "executor", executor);

        QueryNLReq req = new QueryNLReq();
        req.setQueryText("最近一年人力资源部各页面的访问次数");
        req.setDataSetIds(Set.of(1L));
        ChatQueryContext ctx = new ChatQueryContext(req);
        ctx.setAgentEnabled(true);
        ctx.setModelIdToDataSetIds(Collections.emptyMap());
        ctx.setSemanticSchema(buildS2SemanticSchema());

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        when(mockModel.generate(anyString())).thenReturn("[\"1_HR_value\"]");

        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            List<EmbeddingResult> results = strategy.detect(ctx, Collections.emptyList(),
                    Set.of(1L));

            ArgumentCaptor<String> promptCaptor = ArgumentCaptor.forClass(String.class);
            verify(mockModel, times(1)).generate(promptCaptor.capture());
            String prompt = promptCaptor.getValue();
            assertTrue(prompt.contains("1_HR_value"));
            assertTrue(prompt.contains("1_strategy_value"));
            assertTrue(prompt.contains("\"dimension\":\"部门\""));
            assertTrue(prompt.contains("\"value\":\"HR\""));
            assertFalse(prompt.contains("3_metric"));
            assertFalse(prompt.contains("mapKey"));

            assertEquals(2, results.size());
            assertTrue(results.stream().anyMatch(r -> "3_metric".equals(r.getId())));
            EmbeddingResult hrResult = results.stream()
                    .filter(r -> "1_HR_value".equals(r.getId()))
                    .findFirst().orElseThrow();
            assertTrue(hrResult.isLlmMatched());
            assertFalse(results.stream().anyMatch(r -> "1_strategy_value".equals(r.getId())));

            // 验证 2 字符值 HR 在 llmMatched=true 下不会被 MapFilter.twoCharactersMustEqual 误删
            SchemaElement deptDim = SchemaElement.builder()
                    .id(1L).dataSetId(1L).name("部门").type(SchemaElementType.VALUE).build();
            SchemaElementMatch hrMatch = SchemaElementMatch.builder()
                    .element(deptDim).word("HR").detectWord("资源部")
                    .similarity(0.9334).llmMatched(true).build();
            ctx.getMapInfo().getDataSetElementMatches()
                    .put(1L, new ArrayList<>(Collections.singletonList(hrMatch)));
            MapFilter.filter(ctx);
            assertEquals(1, ctx.getMapInfo().getDataSetElementMatches().get(1L).size());
            assertEquals("HR", ctx.getMapInfo().getDataSetElementMatches().get(1L).get(0).getWord());
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void detectRejectsHallucinatedDepartmentValuesAfterValueOnlyLlmFilter() {
        EmbeddingMatchStrategy strategy = new EmbeddingMatchStrategy();
        MapperConfig mapperConfig = buildAgentSkipMapperConfig("0.9");

        MetaEmbeddingService embeddingService = mock(MetaEmbeddingService.class);
        when(embeddingService.retrieveQuery(any(RetrieveQuery.class), anyInt(), any(), any()))
                .thenAnswer(invocation -> {
                    RetrieveQuery rq = invocation.getArgument(0);
                    List<RetrieveQueryResult> out = new ArrayList<>();
                    for (String q : rq.getQueryTextsList()) {
                        RetrieveQueryResult rqr = new RetrieveQueryResult();
                        rqr.setQuery(q);
                        List<Retrieval> retrievals = new ArrayList<>();
                        retrievals.add(buildRetrieval("1_metric", "停留时长", 0.99, "1_", "METRIC", "停留时长", null));
                        if ("2026".equals(q)) {
                            retrievals.add(buildRetrieval("1_strategy_value", "部门:strategy strategy", 0.9017, "1_", "VALUE", "部门:strategy strategy", "strategy"));
                        } else if ("火星分".equals(q)) {
                            retrievals.add(buildRetrieval("1_HR_value", "部门:HR HR", 0.9341, "1_", "VALUE", "部门:HR HR", "HR"));
                            retrievals.add(buildRetrieval("1_sales_value", "部门:sales sales", 0.9218, "1_", "VALUE", "部门:sales sales", "sales"));
                        }
                        rqr.setRetrieval(retrievals);
                        out.add(rqr);
                    }
                    return out;
                });

        ThreadPoolExecutor executor = new ThreadPoolExecutor(2, 2, 10, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>());
        ReflectionTestUtils.setField(strategy, "mapperConfig", mapperConfig);
        ReflectionTestUtils.setField(strategy, "metaEmbeddingService", embeddingService);
        ReflectionTestUtils.setField(strategy, "executor", executor);

        QueryNLReq req = new QueryNLReq();
        req.setQueryText("查询火星分部2026年的停留时长");
        req.setDataSetIds(Set.of(1L));
        ChatQueryContext ctx = new ChatQueryContext(req);
        ctx.setAgentEnabled(true);
        ctx.setModelIdToDataSetIds(Collections.emptyMap());
        ctx.setSemanticSchema(buildS2SemanticSchema());

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        when(mockModel.generate(anyString())).thenReturn("[]");

        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            List<EmbeddingResult> results = strategy.detect(ctx, Collections.emptyList(),
                    Set.of(1L));

            ArgumentCaptor<String> promptCaptor = ArgumentCaptor.forClass(String.class);
            verify(mockModel, times(1)).generate(promptCaptor.capture());
            String prompt = promptCaptor.getValue();
            assertFalse(prompt.contains("1_metric"));
            assertFalse(prompt.contains("1_strategy_value"));
            assertTrue(prompt.contains("1_HR_value"));
            assertTrue(prompt.contains("1_sales_value"));

            assertEquals(1, results.size());
            assertEquals("1_metric", results.get(0).getId());
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void detectPromotesExactTwoCharLiteralValueWithoutBizNameToSimilarityOne() {
        EmbeddingMatchStrategy strategy = new EmbeddingMatchStrategy();
        MapperConfig mapperConfig = buildAgentSkipMapperConfig("0.9");

        MetaEmbeddingService embeddingService = mock(MetaEmbeddingService.class);
        when(embeddingService.retrieveQuery(any(RetrieveQuery.class), anyInt(), any(), any()))
                .thenAnswer(invocation -> {
                    RetrieveQuery rq = invocation.getArgument(0);
                    List<RetrieveQueryResult> out = new ArrayList<>();
                    for (String q : rq.getQueryTextsList()) {
                        RetrieveQueryResult rqr = new RetrieveQueryResult();
                        rqr.setQuery(q);
                        List<Retrieval> retrievals = new ArrayList<>();
                        retrievals.add(buildRetrieval("3_metric", "访问次数", 0.99, "1_", "METRIC", "访问次数", null));
                        if (q.contains("HR")) {
                            // 无 bizName、仅 name="部门:HR HR"、向量 similarity=0.95
                            retrievals.add(buildRetrieval("1_HR_value", "部门:HR HR", 0.95, "1_", "VALUE", "部门:HR HR", null));
                        }
                        rqr.setRetrieval(retrievals);
                        out.add(rqr);
                    }
                    return out;
                });

        ThreadPoolExecutor executor = new ThreadPoolExecutor(2, 2, 10, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>());
        ReflectionTestUtils.setField(strategy, "mapperConfig", mapperConfig);
        ReflectionTestUtils.setField(strategy, "metaEmbeddingService", embeddingService);
        ReflectionTestUtils.setField(strategy, "executor", executor);

        QueryNLReq req = new QueryNLReq();
        req.setQueryText("最近一年 HR 各页面的访问次数");
        req.setDataSetIds(Set.of(1L));
        ChatQueryContext ctx = new ChatQueryContext(req);
        ctx.setAgentEnabled(true);
        ctx.setModelIdToDataSetIds(Collections.emptyMap());
        ctx.setSemanticSchema(buildS2SemanticSchema());

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            List<EmbeddingResult> results = strategy.detect(ctx, Collections.emptyList(),
                    Set.of(1L));

            // 原文字面出现 HR，跳过 LLM Filter 且将 similarity 提升为 1.0
            verifyNoInteractions(mockModel);
            EmbeddingResult hrResult = results.stream()
                    .filter(r -> "1_HR_value".equals(r.getId()))
                    .findFirst().orElseThrow();
            assertEquals(1.0, hrResult.getSimilarity());
            assertFalse(hrResult.isLlmMatched());

            // llmMatched=false 但 similarity=1.0 时，MapFilter.twoCharactersMustEqual 不得误删
            SchemaElement deptDim = SchemaElement.builder()
                    .id(1L).dataSetId(1L).name("部门").type(SchemaElementType.VALUE).build();
            SchemaElementMatch hrMatch = SchemaElementMatch.builder()
                    .element(deptDim).word("HR").detectWord(hrResult.getDetectWord())
                    .similarity(hrResult.getSimilarity()).llmMatched(hrResult.isLlmMatched()).build();
            ctx.getMapInfo().getDataSetElementMatches()
                    .put(1L, new ArrayList<>(Collections.singletonList(hrMatch)));
            MapFilter.filter(ctx);
            assertEquals(1, ctx.getMapInfo().getDataSetElementMatches().get(1L).size());
            assertEquals("HR", ctx.getMapInfo().getDataSetElementMatches().get(1L).get(0).getWord());
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void detectInvokesLlmFilterInAgentModeWhenSkipFlagDisabled() {
        EmbeddingMatchStrategy strategy = new EmbeddingMatchStrategy();
        MapperConfig mapperConfig = mock(MapperConfig.class);
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_USE_LLM)).thenReturn("true");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_AGENT_SKIP_LLM_FILTER))
                .thenReturn("false");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_TEXT_SIZE)).thenReturn("3");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_TEXT_STEP)).thenReturn("2");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_ALLOWED_SEGMENT_NATURE))
                .thenReturn("w");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_BATCH)).thenReturn("50");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_THRESHOLD)).thenReturn("0.5");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_NUMBER)).thenReturn("5");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_ROUND_NUMBER)).thenReturn("10");

        MetaEmbeddingService embeddingService = mock(MetaEmbeddingService.class);
        when(embeddingService.retrieveQuery(any(RetrieveQuery.class), anyInt(), any(), any()))
                .thenAnswer(invocation -> {
                    RetrieveQuery rq = invocation.getArgument(0);
                    List<RetrieveQueryResult> out = new ArrayList<>();
                    for (String q : rq.getQueryTextsList()) {
                        RetrieveQueryResult rqr = new RetrieveQueryResult();
                        rqr.setQuery(q);
                        rqr.setRetrieval(new ArrayList<>(Collections.singletonList(
                                buildRetrieval("9_metric", "利润", 0.98, "2_", "METRIC", "利润"))));
                        out.add(rqr);
                    }
                    return out;
                });

        ThreadPoolExecutor executor = new ThreadPoolExecutor(1, 1, 10, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>());
        ReflectionTestUtils.setField(strategy, "mapperConfig", mapperConfig);
        ReflectionTestUtils.setField(strategy, "metaEmbeddingService", embeddingService);
        ReflectionTestUtils.setField(strategy, "executor", executor);

        QueryNLReq req = new QueryNLReq();
        req.setQueryText("查询利润最高的品牌");
        ChatQueryContext ctx = new ChatQueryContext(req);
        ctx.setAgentEnabled(true);
        ctx.setModelIdToDataSetIds(Collections.emptyMap());

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        when(mockModel.generate(anyString())).thenReturn("[\"9_metric\"]");

        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            List<EmbeddingResult> results = strategy.detect(ctx, Collections.emptyList(),
                    Set.of(2L));

            assertEquals(1, results.size());
            assertTrue(results.get(0).isLlmMatched());
            verify(mockModel, times(1)).generate(anyString());
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void extractSlidingWindowSegmentsRespectsAsciiWordAndPunctuationBoundaries() {
        EmbeddingMatchStrategy strategy = new EmbeddingMatchStrategy();
        MapperConfig mapperConfig = mock(MapperConfig.class);
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_TEXT_SIZE)).thenReturn("3");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_TEXT_STEP)).thenReturn("2");
        ReflectionTestUtils.setField(strategy, "mapperConfig", mapperConfig);

        Set<String> segments = strategy.extractSlidingWindowSegments("查询sales部门2024年访问量");
        assertTrue(segments.contains("sales"));
        assertTrue(segments.contains("2024"));
        assertTrue(segments.contains("查询"));
        assertTrue(segments.contains("部门"));
        assertTrue(segments.contains("年访问"));

        assertFalse(segments.contains("sal"));
        assertFalse(segments.contains("les"));
        assertFalse(segments.contains("202"));
        assertFalse(segments.contains("024"));
        assertFalse(segments.contains("询sa"));
        assertFalse(segments.contains("es部"));

        // Punctuation and whitespace boundaries prevent cross-punctuation fragments
        Set<String> punctuated = strategy.extractSlidingWindowSegments("利润，top 3！");
        assertTrue(punctuated.contains("利润"));
        assertTrue(punctuated.contains("top"));
        assertFalse(punctuated.contains("p 3"));
        assertFalse(punctuated.contains("润，t"));
    }

    private static MapperConfig buildAgentSkipMapperConfig(String threshold) {
        MapperConfig mapperConfig = mock(MapperConfig.class);
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_USE_LLM)).thenReturn("true");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_AGENT_SKIP_LLM_FILTER))
                .thenReturn("true");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_TEXT_SIZE)).thenReturn("3");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_TEXT_STEP)).thenReturn("2");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_ALLOWED_SEGMENT_NATURE))
                .thenReturn("w");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_BATCH)).thenReturn("50");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_THRESHOLD)).thenReturn(threshold);
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_NUMBER)).thenReturn("5");
        when(mapperConfig.getParameterValue(MapperConfig.EMBEDDING_MAPPER_ROUND_NUMBER)).thenReturn("10");
        return mapperConfig;
    }

    private static SemanticSchema buildS2SemanticSchema() {
        DataSetSchema schema = new DataSetSchema();
        schema.setDataSet(SchemaElement.builder().id(1L).dataSetId(1L).name("超音数数据集").build());
        schema.setMetrics(new HashSet<>(Arrays.asList(
                SchemaElement.builder().id(3L).dataSetId(1L).name("访问次数").bizName("pv").build(),
                SchemaElement.builder().id(1L).dataSetId(1L).name("停留时长").bizName("stay_hours").build())));
        schema.setDimensions(new HashSet<>(Arrays.asList(
                SchemaElement.builder().id(1L).dataSetId(1L).name("部门").bizName("department").build(),
                SchemaElement.builder().id(5L).dataSetId(1L).name("数据日期").bizName("imp_date").build())));
        return new SemanticSchema(Collections.singletonList(schema));
    }

    private static Retrieval buildRetrieval(String id, String query, double similarity,
            String dataSetId, String type, String name) {
        return buildRetrieval(id, query, similarity, dataSetId, type, name, null);
    }

    private static Retrieval buildRetrieval(String id, String query, double similarity,
            String dataSetId, String type, String name, String bizName) {
        Retrieval r = new Retrieval();
        r.setId(id);
        r.setQuery(query);
        r.setSimilarity(similarity);
        Map<String, Object> meta = new HashMap<>();
        meta.put("dataSetId", dataSetId);
        meta.put("type", type);
        meta.put("name", name);
        if (bizName != null) {
            meta.put("bizName", bizName);
        }
        r.setMetadata(meta);
        return r;
    }
}
