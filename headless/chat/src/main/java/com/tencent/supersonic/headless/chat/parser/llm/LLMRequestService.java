package com.tencent.supersonic.headless.chat.parser.llm;

import com.tencent.supersonic.common.pojo.Pair;
import com.tencent.supersonic.common.util.DateUtils;
import com.tencent.supersonic.headless.api.pojo.*;
import com.tencent.supersonic.headless.chat.ChatQueryContext;
import com.tencent.supersonic.headless.chat.parser.ParserConfig;
import com.tencent.supersonic.headless.chat.query.llm.s2sql.LLMReq;
import com.tencent.supersonic.headless.chat.query.llm.s2sql.LLMResp;
import com.tencent.supersonic.headless.chat.utils.ComponentFactory;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.jetbrains.annotations.NotNull;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;

import java.util.*;
import java.util.stream.Collectors;

import static com.tencent.supersonic.headless.chat.parser.ParserConfig.*;

@Slf4j
@Service
public class LLMRequestService {

    @Autowired
    private ParserConfig parserConfig;

    public Long getDataSetId(ChatQueryContext queryCtx) {
        DataSetResolver dataSetResolver = ComponentFactory.getModelResolver();
        return dataSetResolver.resolve(queryCtx, queryCtx.getRequest().getDataSetIds());
    }

    public LLMReq getLlmReq(ChatQueryContext queryCtx, Long dataSetId) {
        return getLlmReq(queryCtx, dataSetId, queryCtx.getRequest().getQueryText());
    }

    public LLMReq getLlmReq(ChatQueryContext queryCtx, Long dataSetId, String queryText) {
        Map<Long, String> dataSetIdToName = queryCtx.getSemanticSchema().getDataSetIdToName();

        LLMReq.LLMSchema llmSchema = new LLMReq.LLMSchema();
        int fieldCntThreshold =
                Integer.valueOf(parserConfig.getParameterValue(PARSER_FIELDS_COUNT_THRESHOLD));
        log.info("----------fieldCntThreshold: {}", fieldCntThreshold);

        List<SchemaElement> allMetrics = queryCtx.getSemanticSchema().getMetrics(dataSetId);
        List<SchemaElement> allDimensions = queryCtx.getSemanticSchema().getDimensions(dataSetId);
        int totalFieldCount = (allMetrics == null ? 0 : allMetrics.size())
                + (allDimensions == null ? 0 : allDimensions.size());
        int matchedFieldCount = countMatchedSemanticFields(queryCtx, dataSetId);

        if (totalFieldCount <= fieldCntThreshold || matchedFieldCount <= fieldCntThreshold) {
           /* llmSchema.setMetrics(queryCtx.getSemanticSchema().getMetrics());
            llmSchema.setDimensions(queryCtx.getSemanticSchema().getDimensions());*/
            llmSchema.setMetrics(sortSchemaElementsDeterministically(
                    allMetrics, queryCtx, dataSetId, SchemaElementType.METRIC));
            llmSchema.setDimensions(sortSchemaElementsDeterministically(
                    allDimensions, queryCtx, dataSetId, SchemaElementType.DIMENSION));
        } else {
            llmSchema.setMetrics(sortSchemaElementsDeterministically(
                    getMappedMetrics(queryCtx, dataSetId), queryCtx, dataSetId,
                    SchemaElementType.METRIC));
            llmSchema.setDimensions(sortSchemaElementsDeterministically(
                    getMappedDimensions(queryCtx, dataSetId), queryCtx, dataSetId,
                    SchemaElementType.DIMENSION));
        }

        LLMReq llmReq = new LLMReq();
        llmReq.setQueryText(queryText);
        llmReq.setSchema(llmSchema);
        Pair<String, String> databaseInfo = getDatabaseType(queryCtx, dataSetId);
        llmSchema.setDatabaseType(databaseInfo.first);
        llmSchema.setDatabaseVersion(databaseInfo.second);
        llmSchema.setDataSetId(dataSetId);
        llmSchema.setDataSetName(dataSetIdToName.get(dataSetId));
        llmSchema.setDataSetDescription(getDataSetDescription(queryCtx, dataSetId));
        llmSchema.setPartitionTime(getPartitionTime(queryCtx, dataSetId));
        llmSchema.setPrimaryKey(getPrimaryKey(queryCtx, dataSetId));

        boolean linkingValueEnabled =
                Boolean.parseBoolean(parserConfig.getParameterValue(PARSER_LINKING_VALUE_ENABLE));
        if (linkingValueEnabled) {
            llmSchema.setValues(getMappedValues(queryCtx, dataSetId));
        }

        llmReq.setCurrentDate(DateUtils.getBeforeDate(0));
        llmReq.setLatestDataTime(queryCtx.getLatestDataTime(dataSetId));
        llmReq.setTerms(getMappedTerms(queryCtx, dataSetId));
        llmReq.setSqlGenType(
                LLMReq.SqlGenType.valueOf(parserConfig.getParameterValue(PARSER_STRATEGY_TYPE)));
        llmReq.setChatAppConfig(queryCtx.getRequest().getChatAppConfig());
        llmReq.setDynamicExemplars(queryCtx.getRequest().getDynamicExemplars());
        if (StringUtils.isNotBlank(queryCtx.getRequest().getPriorExts())) {
            llmReq.setPriorExts(queryCtx.getRequest().getPriorExts());
        }

        return llmReq;
    }

    /**
     * Sorts schema elements into a deterministic, relevance-first order without mutating the
     * underlying SemanticSchema collections: mapper-matched fields appear first ordered by highest
     * similarity descending, followed by remaining fields ordered by name and id.
     */
    protected List<SchemaElement> sortSchemaElementsDeterministically(
            List<SchemaElement> elements, ChatQueryContext queryCtx, Long dataSetId,
            SchemaElementType targetType) {
        if (CollectionUtils.isEmpty(elements)) {
            return Collections.emptyList();
        }
        Map<String, Double> similarityByKey = new HashMap<>();
        List<SchemaElementMatch> matchedElements =
                queryCtx == null || queryCtx.getMapInfo() == null
                        ? null : queryCtx.getMapInfo().getMatchedElements(dataSetId);
        if (!CollectionUtils.isEmpty(matchedElements)) {
            for (SchemaElementMatch match : matchedElements) {
                if (match == null || match.getElement() == null
                        || targetType != match.getElement().getType()) {
                    continue;
                }
                String key = schemaElementSortKey(match.getElement());
                similarityByKey.merge(key, match.getSimilarity(), Math::max);
            }
        }
        List<SchemaElement> sorted = new ArrayList<>(elements);
        sorted.sort((a, b) -> {
            if (a == b) {
                return 0;
            }
            if (a == null) {
                return 1;
            }
            if (b == null) {
                return -1;
            }
            Double simA = similarityByKey.get(schemaElementSortKey(a));
            Double simB = similarityByKey.get(schemaElementSortKey(b));
            boolean matchedA = simA != null;
            boolean matchedB = simB != null;
            if (matchedA != matchedB) {
                return matchedA ? -1 : 1;
            }
            if (matchedA) {
                int simCmp = Double.compare(simB, simA);
                if (simCmp != 0) {
                    return simCmp;
                }
            }
            int nameCmp = StringUtils.defaultString(a.getName())
                    .compareTo(StringUtils.defaultString(b.getName()));
            if (nameCmp != 0) {
                return nameCmp;
            }
            long idA = a.getId() == null ? Long.MAX_VALUE : a.getId();
            long idB = b.getId() == null ? Long.MAX_VALUE : b.getId();
            return Long.compare(idA, idB);
        });
        return sorted;
    }

    private String schemaElementSortKey(SchemaElement element) {
        if (element.getId() != null) {
            return "ID:" + element.getId();
        }
        return "NAME:" + StringUtils.defaultString(element.getName()) + "::"
                + StringUtils.defaultString(element.getBizName());
    }

    public LLMResp runText2SQL(LLMReq llmReq) {
        SqlGenStrategy sqlGenStrategy = SqlGenStrategyFactory.get(llmReq.getSqlGenType());
        String dataSet = llmReq.getSchema().getDataSetName();
        LLMResp result = sqlGenStrategy.generate(llmReq);
        result.setQuery(llmReq.getQueryText());
        result.setDataSet(dataSet);
        return result;
    }

    protected List<LLMReq.Term> getMappedTerms(ChatQueryContext queryCtx, Long dataSetId) {
        List<SchemaElementMatch> matchedElements =
                queryCtx.getMapInfo().getMatchedElements(dataSetId);
        if (CollectionUtils.isEmpty(matchedElements)) {
            return new ArrayList<>();
        }
        return matchedElements.stream().filter(schemaElementMatch -> {
            SchemaElementType elementType = schemaElementMatch.getElement().getType();
            return SchemaElementType.TERM.equals(elementType);
        }).map(schemaElementMatch -> {
            LLMReq.Term term = new LLMReq.Term();
            term.setName(schemaElementMatch.getElement().getName());
            term.setDescription(schemaElementMatch.getElement().getDescription());
            term.setAlias(schemaElementMatch.getElement().getAlias());
            return term;
        }).collect(Collectors.toList());
    }

    protected List<LLMReq.ElementValue> getMappedValues(@NotNull ChatQueryContext queryCtx,
            Long dataSetId) {
        List<SchemaElementMatch> matchedElements =
                queryCtx.getMapInfo().getMatchedElements(dataSetId);
        if (CollectionUtils.isEmpty(matchedElements)) {
            return new ArrayList<>();
        }
        Set<LLMReq.ElementValue> valueMatches = matchedElements.stream()
                .filter(elementMatch -> !elementMatch.isInherited()).filter(schemaElementMatch -> {
                    SchemaElementType type = schemaElementMatch.getElement().getType();
                    return SchemaElementType.VALUE.equals(type)
                            || SchemaElementType.ID.equals(type);
                }).map(elementMatch -> {
                    LLMReq.ElementValue elementValue = new LLMReq.ElementValue();
                    elementValue.setFieldName(elementMatch.getElement().getName());
                    elementValue.setFieldValue(elementMatch.getWord());
                    return elementValue;
                }).collect(Collectors.toSet());
        return new ArrayList<>(valueMatches);
    }

    protected int countMatchedSemanticFields(@NotNull ChatQueryContext queryCtx, Long dataSetId) {
        List<SchemaElementMatch> matchedElements =
                queryCtx.getMapInfo().getMatchedElements(dataSetId);
        if (CollectionUtils.isEmpty(matchedElements)) {
            return 0;
        }
        Set<String> uniqueFields = new HashSet<>();
        for (SchemaElementMatch match : matchedElements) {
            if (match == null || match.getElement() == null) {
                continue;
            }
            SchemaElementType type = match.getElement().getType();
            if (SchemaElementType.METRIC.equals(type)
                    || SchemaElementType.DIMENSION.equals(type)) {
                String key = type.name() + ":"
                        + (match.getElement().getId() != null
                                ? match.getElement().getId()
                                : match.getElement().getName());
                uniqueFields.add(key);
            }
        }
        return uniqueFields.size();
    }

    protected List<SchemaElement> getMappedMetrics(@NotNull ChatQueryContext queryCtx,
            Long dataSetId) {
        List<SchemaElementMatch> matchedElements =
                queryCtx.getMapInfo().getMatchedElements(dataSetId);
        if (CollectionUtils.isEmpty(matchedElements)) {
            return Collections.emptyList();
        }
        return matchedElements.stream().filter(schemaElementMatch -> {
            SchemaElementType elementType = schemaElementMatch.getElement().getType();
            return SchemaElementType.METRIC.equals(elementType);
        }).map(SchemaElementMatch::getElement).collect(Collectors.toList());
    }

    protected List<SchemaElement> getMappedDimensions(@NotNull ChatQueryContext queryCtx,
            Long dataSetId) {

        List<SchemaElementMatch> matchedElements =
                queryCtx.getMapInfo().getMatchedElements(dataSetId);
        List<SchemaElement> dimensionElements = matchedElements.stream().filter(
                element -> SchemaElementType.DIMENSION.equals(element.getElement().getType()))
                .map(SchemaElementMatch::getElement).collect(Collectors.toList());

        List<SchemaElement> timeDimensions = getTimeDimensions(queryCtx, dataSetId);
        for (SchemaElement timeDim : timeDimensions) {
            if (timeDim == null) {
                continue;
            }
            boolean containsTimeDim = dimensionElements.stream().anyMatch(dim -> dim != null
                    && (Objects.equals(dim.getId(), timeDim.getId())
                            || Objects.equals(dim.getName(), timeDim.getName())));
            if (!containsTimeDim) {
                dimensionElements.add(timeDim);
            }
        }

        return new ArrayList<>(dimensionElements);
    }

    protected List<SchemaElement> getTimeDimensions(@NotNull ChatQueryContext queryCtx, Long dataSetId) {
        SemanticSchema semanticSchema = queryCtx.getSemanticSchema();
        if (semanticSchema == null || semanticSchema.getDataSetSchemaMap() == null) {
            return Collections.emptyList();
        }
        DataSetSchema dataSetSchema = semanticSchema.getDataSetSchemaMap().get(dataSetId);
        return dataSetSchema == null ? Collections.emptyList() : dataSetSchema.getTimeDimensions();
    }

    protected SchemaElement getPartitionTime(@NotNull ChatQueryContext queryCtx, Long dataSetId) {
        SemanticSchema semanticSchema = queryCtx.getSemanticSchema();
        if (semanticSchema == null || semanticSchema.getDataSetSchemaMap() == null) {
            return null;
        }
        Map<Long, DataSetSchema> dataSetSchemaMap = semanticSchema.getDataSetSchemaMap();
        DataSetSchema dataSetSchema = dataSetSchemaMap.get(dataSetId);
        return dataSetSchema.getPartitionDimension();
    }

    protected SchemaElement getPrimaryKey(@NotNull ChatQueryContext queryCtx, Long dataSetId) {
        SemanticSchema semanticSchema = queryCtx.getSemanticSchema();
        if (semanticSchema == null || semanticSchema.getDataSetSchemaMap() == null) {
            return null;
        }
        Map<Long, DataSetSchema> dataSetSchemaMap = semanticSchema.getDataSetSchemaMap();
        DataSetSchema dataSetSchema = dataSetSchemaMap.get(dataSetId);
        return dataSetSchema.getPrimaryKey();
    }

    protected Pair<String, String> getDatabaseType(@NotNull ChatQueryContext queryCtx,
            Long dataSetId) {
        SemanticSchema semanticSchema = queryCtx.getSemanticSchema();
        if (semanticSchema == null || semanticSchema.getDataSetSchemaMap() == null) {
            return null;
        }
        Map<Long, DataSetSchema> dataSetSchemaMap = semanticSchema.getDataSetSchemaMap();
        DataSetSchema dataSetSchema = dataSetSchemaMap.get(dataSetId);
        return new Pair(dataSetSchema.getDatabaseType(), dataSetSchema.getDatabaseVersion());
    }

    protected String getDataSetDescription(@NotNull ChatQueryContext queryCtx, Long dataSetId) {
        SemanticSchema semanticSchema = queryCtx.getSemanticSchema();
        if (semanticSchema == null || semanticSchema.getDataSetSchemaMap() == null) {
            return null;
        }
        DataSetSchema dataSetSchema = semanticSchema.getDataSetSchemaMap().get(dataSetId);
        if (dataSetSchema == null || dataSetSchema.getDataSet() == null) {
            return null;
        }
        return dataSetSchema.getDataSet().getDescription();
    }

}
