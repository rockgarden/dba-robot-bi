package com.tencent.supersonic.headless.chat.mapper;

import com.tencent.supersonic.common.pojo.DimensionConstants;
import com.tencent.supersonic.headless.api.pojo.DataSetSchema;
import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaElementMatch;
import com.tencent.supersonic.headless.api.pojo.SchemaElementType;
import com.tencent.supersonic.headless.api.pojo.SchemaValueMap;
import com.tencent.supersonic.headless.api.pojo.SemanticSchema;
import com.tencent.supersonic.headless.api.pojo.enums.DimensionType;
import com.tencent.supersonic.headless.api.pojo.request.QueryNLReq;
import com.tencent.supersonic.headless.chat.ChatQueryContext;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ValueBindingResolverTest {

    @Test
    void schemaMapperAppliesConflictResolutionBeforeQueriesAreBuilt() {
        SchemaElement username = dimension(2L, "用户名", "user_name", true,
                schemaValue("john", "john", "john"));
        SchemaElement page = dimension(4L, "页面", "page", false);
        SemanticSchema schema = schema(username, page);
        SchemaElementMatch usernameJohn = valueMatch(username, "john");
        SchemaElementMatch pageJohn = valueMatch(page, "john");

        QueryNLReq request = new QueryNLReq();
        request.setQueryText("用户john在近30天访问次数最多的页面是哪个？");
        request.setDataSetIds(Set.of(1L));
        ChatQueryContext context = new ChatQueryContext(request);
        context.setSemanticSchema(schema);
        BaseMapper mapper = new BaseMapper() {
            @Override
            public void doMap(ChatQueryContext chatQueryContext) {
                chatQueryContext.getMapInfo().getDataSetElementMatches().put(1L,
                        new ArrayList<>(Arrays.asList(usernameJohn, pageJohn)));
            }
        };

        mapper.map(context);

        assertEquals(Collections.singletonList(usernameJohn),
                context.getMapInfo().getMatchedElements(1L));
    }

    @Test
    void dropsStalePageBindingWhenOnlyUsernameDeclaresTheValue() {
        SchemaElement username = dimension(2L, "用户名", "user_name", false,
                schemaValue("john", "john", "john"));
        SchemaElement page = dimension(4L, "页面", "page", false);
        SemanticSchema schema = schema(username, page);

        SchemaElementMatch usernameJohn = valueMatch(username, "john");
        SchemaElementMatch pageJohn = valueMatch(page, "john");
        List<SchemaElementMatch> matches = new ArrayList<>(Arrays.asList(usernameJohn, pageJohn));

        assertEquals(1, ValueBindingResolver.resolve(matches, schema));
        assertEquals(1, matches.size());
        assertSame(usernameJohn, matches.get(0));
        assertFalse(matches.contains(pageJohn));
    }

    @Test
    void usesPrimaryKeyAsTieBreakerWhenBothDimensionsDeclareTheValue() {
        SchemaElement username = dimension(2L, "用户名", "user_name", true,
                schemaValue("john", "john", "john"));
        SchemaElement page = dimension(4L, "页面", "page", false,
                schemaValue("john", "john", "john"));
        SemanticSchema schema = schema(username, page);

        SchemaElementMatch usernameJohn = valueMatch(username, "john");
        SchemaElementMatch pageJohn = valueMatch(page, "john");
        List<SchemaElementMatch> matches = new ArrayList<>(Arrays.asList(usernameJohn, pageJohn));

        assertEquals(1, ValueBindingResolver.resolve(matches, schema));
        assertEquals(1, matches.size());
        assertSame(usernameJohn, matches.get(0));
    }

    @Test
    void keepsFiltersWhenTheSameDimensionHasMultipleConsistentValues() {
        SchemaElement page = dimension(4L, "页面", "page", false,
                schemaValue("p1", "p1", "首页"), schemaValue("p2", "p2", "详情页"));
        SemanticSchema schema = schema(page);
        SchemaElementMatch p1 = valueMatch(page, "p1");
        SchemaElementMatch p2 = valueMatch(page, "p2");
        List<SchemaElementMatch> matches = new ArrayList<>(Arrays.asList(p1, p2));

        assertEquals(0, ValueBindingResolver.resolve(matches, schema));
        assertEquals(2, matches.size());
        assertTrue(matches.containsAll(Arrays.asList(p1, p2)));
    }

    @Test
    void leavesDifferentLiteralsOnDifferentDimensionsUntouched() {
        SchemaElement username = dimension(2L, "用户名", "user_name", true,
                schemaValue("john", "john", "john"));
        SchemaElement page = dimension(4L, "页面", "page", false,
                schemaValue("p3", "p3", "p3"));
        SemanticSchema schema = schema(username, page);
        SchemaElementMatch usernameJohn = valueMatch(username, "john");
        SchemaElementMatch pageP3 = valueMatch(page, "p3");
        List<SchemaElementMatch> matches = new ArrayList<>(Arrays.asList(usernameJohn, pageP3));

        assertEquals(0, ValueBindingResolver.resolve(matches, schema));
        assertEquals(2, matches.size());
    }

    private static SchemaValueMap schemaValue(String techName, String bizName, String... aliases) {
        SchemaValueMap valueMap = new SchemaValueMap();
        valueMap.setTechName(techName);
        valueMap.setBizName(bizName);
        valueMap.setAlias(Arrays.asList(aliases));
        return valueMap;
    }

    private static SchemaElement dimension(Long id, String name, String bizName,
            boolean primaryKey, SchemaValueMap... values) {
        Map<String, Object> extInfo = new HashMap<>();
        if (primaryKey) {
            extInfo.put(DimensionConstants.DIMENSION_TYPE, DimensionType.primary_key);
        }
        return SchemaElement.builder().dataSetId(1L).id(id).name(name).bizName(bizName)
                .type(SchemaElementType.DIMENSION).schemaValueMaps(Arrays.asList(values))
                .extInfo(extInfo).build();
    }

    private static SchemaElementMatch valueMatch(SchemaElement dimension, String literal) {
        SchemaElement value = SchemaElement.builder().dataSetId(dimension.getDataSetId())
                .id(dimension.getId()).name(dimension.getName()).bizName(dimension.getBizName())
                .type(SchemaElementType.VALUE).build();
        return SchemaElementMatch.builder().element(value).word(literal).detectWord(literal)
                .similarity(1.0).frequency(100000L).build();
    }

    private static SemanticSchema schema(SchemaElement... dimensions) {
        DataSetSchema dataSetSchema = new DataSetSchema();
        dataSetSchema.setDataSet(SchemaElement.builder().dataSetId(1L).build());
        dataSetSchema.setDimensions(new HashSet<>(Arrays.asList(dimensions)));
        return new SemanticSchema(Collections.singletonList(dataSetSchema));
    }
}
