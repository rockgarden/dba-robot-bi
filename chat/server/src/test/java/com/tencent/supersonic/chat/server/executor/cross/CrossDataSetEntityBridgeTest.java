package com.tencent.supersonic.chat.server.executor.cross;

import com.tencent.supersonic.common.langchain4j.provider.ModelProvider;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaValueMap;
import dev.langchain4j.model.chat.ChatLanguageModel;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.MockedStatic;

import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class CrossDataSetEntityBridgeTest {

    private CrossDataSetEntityBridge bridge;

    @BeforeEach
    void setUp() {
        CrossDataSetEntityBridge.clearCacheForTest();
        bridge = new CrossDataSetEntityBridge();
    }

    @Test
    void l1AlignsViaExactDimValueMapAndSafeSuffixWithoutLlm() {
        SchemaValueMap hrMap = new SchemaValueMap();
        hrMap.setTechName("HR");
        hrMap.setBizName("HR");
        hrMap.setAlias(Collections.singletonList("人力资源部"));
        SchemaElement rightDim = SchemaElement.builder()
                .name("部门").bizName("department")
                .schemaValueMaps(Collections.singletonList(hrMap)).build();

        CrossDataSetEntityBridge.TableKeyInput left = CrossDataSetEntityBridge.TableKeyInput.builder()
                .tableAlias("t_1").dataSetId(4L).joinKeyName("dept_name")
                .distinctValues(new LinkedHashSet<>(Arrays.asList("人力资源部", "销售部", "市场部门")))
                .build();
        CrossDataSetEntityBridge.TableKeyInput right = CrossDataSetEntityBridge.TableKeyInput.builder()
                .tableAlias("t_2").dataSetId(1L).joinKeyName("department")
                .joinDimension(rightDim)
                .distinctValues(new LinkedHashSet<>(Arrays.asList("HR", "销售部门", "市场部")))
                .build();

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            CrossDataSetEntityBridge.AlignmentResult res = bridge.align(
                    4, "DEPARTMENT", Arrays.asList(left, right), null, 50);

            verifyNoInteractions(mockModel);
            assertFalse(res.isL2LlmInvoked());
            assertEquals("人力资源部", res.getTableValueToCanonical().get("t_2").get("HR"));
            assertEquals("销售部", res.getTableValueToCanonical().get("t_2").get("销售部门"));
            assertEquals("市场部门", res.getTableValueToCanonical().get("t_2").get("市场部"));
            assertTrue(res.getUnmatchedValuesByTable().isEmpty());
        }
    }

    @Test
    void l2ConfirmsBilingualEquivalenceCachesResultAndRejectsHallucinatedKeys() {
        CrossDataSetEntityBridge.TableKeyInput left = CrossDataSetEntityBridge.TableKeyInput.builder()
                .tableAlias("t_1").dataSetId(4L).joinKeyName("dept_name")
                .distinctValues(new LinkedHashSet<>(Arrays.asList("人力资源部", "销售部", "市场部", "战略部")))
                .build();
        CrossDataSetEntityBridge.TableKeyInput right = CrossDataSetEntityBridge.TableKeyInput.builder()
                .tableAlias("t_2").dataSetId(1L).joinKeyName("department")
                .distinctValues(new LinkedHashSet<>(Arrays.asList("HR", "sales", "marketing", "strategy")))
                .build();

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        when(mockModel.generate(anyString())).thenReturn(
                "{\"人力资源部\": \"HR\", \"销售部\": \"sales\", \"市场部\": \"marketing\", "
                        + "\"战略部\": \"strategy\", \"不存在部\": \"HR\"}");

        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            CrossDataSetEntityBridge.AlignmentResult first = bridge.align(
                    4, "DEPARTMENT", Arrays.asList(left, right), null, 50);
            CrossDataSetEntityBridge.AlignmentResult second = bridge.align(
                    4, "DEPARTMENT", Arrays.asList(left, right), null, 50);

            // Second identical call hits Caffeine cache
            verify(mockModel, times(1)).generate(anyString());
            assertTrue(first.isL2LlmInvoked());
            assertEquals("人力资源部", first.getTableValueToCanonical().get("t_2").get("HR"));
            assertEquals("销售部", first.getTableValueToCanonical().get("t_2").get("sales"));
            assertEquals("市场部", first.getTableValueToCanonical().get("t_2").get("marketing"));
            assertEquals("战略部", first.getTableValueToCanonical().get("t_2").get("strategy"));
            assertEquals(4, first.getAlignedPairs().size());
            assertEquals("人力资源部", second.getTableValueToCanonical().get("t_2").get("HR"));
        }
    }

    @Test
    void l2SkipsWhenCardinalityExceedsCap() {
        Set<String> manyLeft = new LinkedHashSet<>();
        Set<String> manyRight = new LinkedHashSet<>();
        for (int i = 0; i < 60; i++) {
            manyLeft.add("实体A_" + i);
            manyRight.add("EntityB_" + i);
        }
        CrossDataSetEntityBridge.TableKeyInput left = CrossDataSetEntityBridge.TableKeyInput.builder()
                .tableAlias("t_1").dataSetId(4L).joinKeyName("k").distinctValues(manyLeft).build();
        CrossDataSetEntityBridge.TableKeyInput right = CrossDataSetEntityBridge.TableKeyInput.builder()
                .tableAlias("t_2").dataSetId(1L).joinKeyName("k").distinctValues(manyRight).build();

        ChatLanguageModel mockModel = mock(ChatLanguageModel.class);
        try (MockedStatic<ModelProvider> provider = mockStatic(ModelProvider.class)) {
            provider.when(() -> ModelProvider.getChatModel(any())).thenReturn(mockModel);

            CrossDataSetEntityBridge.AlignmentResult res = bridge.align(
                    4, "COMPANY", Arrays.asList(left, right), null, 50);

            verifyNoInteractions(mockModel);
            assertTrue(res.isL2SkippedHighCardinality());
            assertFalse(res.isL2LlmInvoked());
        }
    }
}
