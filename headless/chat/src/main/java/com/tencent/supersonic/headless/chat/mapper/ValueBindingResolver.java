package com.tencent.supersonic.headless.chat.mapper;

import com.tencent.supersonic.headless.api.pojo.SchemaElement;
import com.tencent.supersonic.headless.api.pojo.SchemaElementMatch;
import com.tencent.supersonic.headless.api.pojo.SchemaElementType;
import com.tencent.supersonic.headless.api.pojo.SchemaMapInfo;
import com.tencent.supersonic.headless.api.pojo.SchemaValueMap;
import com.tencent.supersonic.headless.api.pojo.SemanticSchema;
import com.tencent.supersonic.headless.chat.ChatQueryContext;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

import java.util.ArrayList;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Resolves a literal value that was matched to multiple VALUE dimensions before rule queries turn
 * all those matches into conjunctive filters.
 *
 * <p>A stale keyword dictionary entry can otherwise make a username such as {@code john} look like
 * a value of both user_name and page, producing {@code WHERE 页面='john' AND 用户名='john'} for a
 * question that only asks for the pages visited by user john.
 */
@Slf4j
final class ValueBindingResolver {

    private ValueBindingResolver() {
    }

    static int resolve(ChatQueryContext chatQueryContext) {
        if (chatQueryContext == null || chatQueryContext.getMapInfo() == null
                || chatQueryContext.getSemanticSchema() == null) {
            return 0;
        }
        SchemaMapInfo mapInfo = chatQueryContext.getMapInfo();
        if (mapInfo.getDataSetElementMatches() == null
                || mapInfo.getDataSetElementMatches().isEmpty()) {
            return 0;
        }
        int removed = 0;
        for (List<SchemaElementMatch> matches : mapInfo.getDataSetElementMatches().values()) {
            removed += resolve(matches, chatQueryContext.getSemanticSchema());
        }
        return removed;
    }

    /**
     * Removes lower-confidence value bindings for the same literal within one dataset.
     *
     * @return number of shadowed VALUE matches removed
     */
    static int resolve(List<SchemaElementMatch> matches, SemanticSchema semanticSchema) {
        if (CollectionUtils.isEmpty(matches) || semanticSchema == null) {
            return 0;
        }
        Map<String, List<SchemaElementMatch>> valuesByLiteral = new LinkedHashMap<>();
        for (SchemaElementMatch match : matches) {
            if (match == null || match.getElement() == null
                    || !SchemaElementType.VALUE.equals(match.getElement().getType())
                    || match.getElement().getId() == null) {
                continue;
            }
            String literal = normalize(match.getWord());
            if (StringUtils.isBlank(literal)) {
                continue;
            }
            valuesByLiteral.computeIfAbsent(literal, ignored -> new ArrayList<>()).add(match);
        }

        Set<SchemaElementMatch> shadowed =
                Collections.newSetFromMap(new IdentityHashMap<SchemaElementMatch, Boolean>());
        for (Map.Entry<String, List<SchemaElementMatch>> entry : valuesByLiteral.entrySet()) {
            List<SchemaElementMatch> valueMatches = entry.getValue();
            Set<Long> dimensionIds = new LinkedHashSet<>();
            for (SchemaElementMatch match : valueMatches) {
                dimensionIds.add(match.getElement().getId());
            }
            if (dimensionIds.size() <= 1) {
                continue;
            }

            Set<Long> supportedDimensions = new LinkedHashSet<>();
            Set<Long> primaryKeyDimensions = new LinkedHashSet<>();
            for (Long dimensionId : dimensionIds) {
                SchemaElement dimension =
                        semanticSchema.getElement(SchemaElementType.DIMENSION, dimensionId);
                if (dimension == null) {
                    continue;
                }
                if (dimensionDeclaresValue(dimension, valueMatches)) {
                    supportedDimensions.add(dimensionId);
                }
                if (isPrimaryKey(dimension)) {
                    primaryKeyDimensions.add(dimensionId);
                }
            }

            Set<Long> keptDimensions = chooseBinding(supportedDimensions, primaryKeyDimensions);
            if (keptDimensions == null) {
                log.warn("Unresolved VALUE binding for literal '{}' across dimensions {}; "
                                + "keeping existing candidates", entry.getKey(), dimensionIds);
                continue;
            }
            for (SchemaElementMatch match : valueMatches) {
                if (!keptDimensions.contains(match.getElement().getId())) {
                    shadowed.add(match);
                }
            }
            if (keptDimensions.size() < dimensionIds.size()) {
                Set<Long> droppedDimensions = new LinkedHashSet<>(dimensionIds);
                droppedDimensions.removeAll(keptDimensions);
                log.warn("Resolved conflicting VALUE binding for literal '{}': kept dimensions {}, "
                                + "dropped dimensions {}",
                        entry.getKey(), keptDimensions, droppedDimensions);
            }
        }
        if (shadowed.isEmpty()) {
            return 0;
        }
        matches.removeIf(shadowed::contains);
        return shadowed.size();
    }

    private static Set<Long> chooseBinding(Set<Long> supportedDimensions,
            Set<Long> primaryKeyDimensions) {
        // Positive evidence in the current semantic schema is stronger than a keyword match.
        if (supportedDimensions.size() == 1) {
            return supportedDimensions;
        }
        // If several dimensions declare the same value, prefer a unique primary/entity dimension
        // among those supported candidates (and never override positive schema evidence with an
        // unsupported primary key).
        Set<Long> supportedPrimaryKeys = new LinkedHashSet<>(supportedDimensions);
        supportedPrimaryKeys.retainAll(primaryKeyDimensions);
        if (supportedPrimaryKeys.size() == 1) {
            return supportedPrimaryKeys;
        }
        if (supportedDimensions.isEmpty() && primaryKeyDimensions.size() == 1) {
            return primaryKeyDimensions;
        }
        return null;
    }

    private static boolean dimensionDeclaresValue(SchemaElement dimension,
            List<SchemaElementMatch> valueMatches) {
        if (CollectionUtils.isEmpty(dimension.getSchemaValueMaps())) {
            return false;
        }
        for (SchemaValueMap valueMap : dimension.getSchemaValueMaps()) {
            if (valueMap == null) {
                continue;
            }
            for (SchemaElementMatch match : valueMatches) {
                String value = normalize(match.getWord());
                if (StringUtils.equalsIgnoreCase(normalize(valueMap.getTechName()), value)
                        || StringUtils.equalsIgnoreCase(normalize(valueMap.getBizName()), value)) {
                    return true;
                }
                if (!CollectionUtils.isEmpty(valueMap.getAlias())
                        && valueMap.getAlias().stream().map(ValueBindingResolver::normalize)
                                .anyMatch(alias -> StringUtils.equalsIgnoreCase(alias, value))) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean isPrimaryKey(SchemaElement dimension) {
        try {
            return dimension.isPrimaryKey();
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    private static String normalize(String value) {
        return StringUtils.trimToEmpty(value).toLowerCase(Locale.ROOT);
    }
}
