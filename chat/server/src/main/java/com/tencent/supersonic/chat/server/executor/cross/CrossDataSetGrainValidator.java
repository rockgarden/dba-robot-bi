package com.tencent.supersonic.chat.server.executor.cross;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.apache.commons.collections.CollectionUtils;
import org.apache.commons.lang3.StringUtils;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Zero-ms join-grain validator guarding against cross-dataset 1:N / M:N Chasm Trap fan-out.
 */
public class CrossDataSetGrainValidator {

    public enum RelationshipType {
        SAFE_ONE_TO_ONE,
        ONE_TO_MANY,
        MANY_TO_MANY_MUST_PREAGG
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TableGrainStats {
        private String tableAlias;
        private String dataSetName;
        private int totalRows;
        private int distinctJoinKeys;
        private boolean uniqueOnJoinKey;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class GrainReport {
        private RelationshipType relationshipType;
        @Builder.Default
        private List<TableGrainStats> tableStats = new ArrayList<>();
        private String promptHints;
    }

    private static final Pattern GROUP_BY_PATTERN =
            Pattern.compile("(?is)\\bgroup\\s+by\\b");
    private static final Pattern CTE_WITH_PATTERN =
            Pattern.compile("(?is)^\\s*with\\b");
    private static final Pattern OUTER_AGG_PATTERN =
            Pattern.compile("(?is)\\b(sum|avg|count)\\s*\\(");

    public GrainReport analyze(List<TableGrainStats> statsList) {
        if (CollectionUtils.isEmpty(statsList)) {
            return GrainReport.builder()
                    .relationshipType(RelationshipType.SAFE_ONE_TO_ONE)
                    .promptHints("各表按 \"_join_key\" 均为 1:1 唯一粒度，可直接安全关联。")
                    .build();
        }
        List<TableGrainStats> multiRowTables = new ArrayList<>();
        List<TableGrainStats> uniqueTables = new ArrayList<>();
        StringBuilder hints = new StringBuilder();
        for (TableGrainStats s : statsList) {
            boolean unique = s.getTotalRows() <= 1 || s.getTotalRows() == s.getDistinctJoinKeys();
            s.setUniqueOnJoinKey(unique);
            if (unique) {
                uniqueTables.add(s);
                hints.append("- ").append(s.getTableAlias())
                        .append("（").append(StringUtils.defaultString(s.getDataSetName())).append("）：")
                        .append(s.getTotalRows()).append(" 行，\"_join_key\" 唯一（每键 1 行）。\n");
            } else {
                multiRowTables.add(s);
                hints.append("- ").append(s.getTableAlias())
                        .append("（").append(StringUtils.defaultString(s.getDataSetName())).append("）：")
                        .append(s.getTotalRows()).append(" 行，仅 ").append(s.getDistinctJoinKeys())
                        .append(" 个唯一 \"_join_key\"（多行/键，严禁不聚合直接与另一张表 JOIN 导致指标扇出翻倍！）。\n");
            }
        }
        RelationshipType rel;
        if (multiRowTables.isEmpty()) {
            rel = RelationshipType.SAFE_ONE_TO_ONE;
            hints.append("粒度结论：所有表按 \"_join_key\" 均为 1:1 唯一粒度，可直接安全 JOIN。");
        } else if (multiRowTables.size() == 1) {
            rel = RelationshipType.ONE_TO_MANY;
            String multiAlias = multiRowTables.get(0).getTableAlias();
            hints.append("粒度结论：存在 1:N 关联（").append(multiAlias)
                    .append(" 为多行侧）。必须在 WITH CTE 中先对 ").append(multiAlias)
                    .append(" 按 \"_join_key\" 聚合（GROUP BY \"_join_key\"）至每键 1 行后再与其他表 JOIN，")
                    .append("严禁让 1 侧指标在 JOIN 后重复累加！");
        } else {
            rel = RelationshipType.MANY_TO_MANY_MUST_PREAGG;
            hints.append("粒度结论：存在 M:N 跨库 Chasm Trap 风险！必须为每一张多行表分别建立 WITH CTE ")
                    .append("（按 \"_join_key\" 执行 GROUP BY 预聚合至每键 1 行），然后再对聚合后的 CTE 做 JOIN！");
        }
        return GrainReport.builder()
                .relationshipType(rel)
                .tableStats(statsList)
                .promptHints(hints.toString())
                .build();
    }

    /**
     * Checks whether a generated synthesis SQL violates 1:N / M:N pre-aggregation guardrails.
     *
     * @return warning message if fan-out risk remains, or {@code null} when safe.
     */
    public String detectUnsafeFanOutWarning(String synthesisSql, GrainReport report) {
        if (StringUtils.isBlank(synthesisSql) || report == null
                || report.getRelationshipType() == RelationshipType.SAFE_ONE_TO_ONE) {
            return null;
        }
        boolean hasPreAggStructure = (CTE_WITH_PATTERN.matcher(synthesisSql).find()
                || synthesisSql.toLowerCase(Locale.ROOT).contains("(select "))
                && GROUP_BY_PATTERN.matcher(synthesisSql).find();

        if (report.getRelationshipType() == RelationshipType.MANY_TO_MANY_MUST_PREAGG) {
            if (!hasPreAggStructure) {
                return "跨数据集存在 M:N 多行对齐键关系且联算 SQL 未做分表 CTE 预聚合，汇总指标可能因笛卡尔扇出膨胀";
            }
            // Verify each multi-row table appears inside a CTE/subquery before outer join
            Set<String> unaggregated = new HashSet<>();
            String lower = synthesisSql.toLowerCase(Locale.ROOT);
            for (TableGrainStats s : report.getTableStats()) {
                if (!s.isUniqueOnJoinKey() && lower.contains(s.getTableAlias().toLowerCase(Locale.ROOT))) {
                    int aliasIdx = lower.indexOf(s.getTableAlias().toLowerCase(Locale.ROOT));
                    int groupIdx = lower.indexOf("group by", aliasIdx);
                    if (groupIdx < 0) {
                        unaggregated.add(s.getTableAlias());
                    }
                }
            }
            if (!unaggregated.isEmpty()) {
                return "跨数据集 M:N 联算中表 " + unaggregated + " 疑似未按对齐键预聚合，聚合值存在扇出膨胀风险";
            }
            return null;
        }

        // ONE_TO_MANY: risky if outer query aggregates a 1-side column while directly joining N-side without CTE pre-agg
        if (report.getRelationshipType() == RelationshipType.ONE_TO_MANY
                && !hasPreAggStructure
                && OUTER_AGG_PATTERN.matcher(synthesisSql).find()) {
            return "跨数据集存在 1:N 关联且未先对多行侧按对齐键预聚合，1 侧指标在聚合计算中可能被重复放大";
        }
        return null;
    }
}
