package com.tencent.supersonic.chat.server.executor.cross;

import org.junit.jupiter.api.Test;

import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CrossDataSetGrainValidatorTest {

    private final CrossDataSetGrainValidator validator = new CrossDataSetGrainValidator();

    @Test
    void safeOneToOneProducesNoWarning() {
        CrossDataSetGrainValidator.GrainReport report = validator.analyze(Arrays.asList(
                CrossDataSetGrainValidator.TableGrainStats.builder()
                        .tableAlias("t_1").dataSetName("部门预算数据集")
                        .totalRows(4).distinctJoinKeys(4).build(),
                CrossDataSetGrainValidator.TableGrainStats.builder()
                        .tableAlias("t_2").dataSetName("超音数数据集")
                        .totalRows(4).distinctJoinKeys(4).build()));

        assertEquals(CrossDataSetGrainValidator.RelationshipType.SAFE_ONE_TO_ONE,
                report.getRelationshipType());
        assertNull(validator.detectUnsafeFanOutWarning(
                "SELECT t_1.\"_join_key\", t_1.\"annual_budget\", t_2.\"pv\" "
                        + "FROM t_1 FULL OUTER JOIN t_2 ON t_1.\"_join_key\" = t_2.\"_join_key\"",
                report));
    }

    @Test
    void oneToManyFlagsNaiveOuterAggregationAndAllowsPreAggregatedCte() {
        CrossDataSetGrainValidator.GrainReport report = validator.analyze(Arrays.asList(
                CrossDataSetGrainValidator.TableGrainStats.builder()
                        .tableAlias("t_1").dataSetName("部门预算数据集")
                        .totalRows(4).distinctJoinKeys(4).build(),
                CrossDataSetGrainValidator.TableGrainStats.builder()
                        .tableAlias("t_2").dataSetName("超音数数据集")
                        .totalRows(20).distinctJoinKeys(4).build()));

        assertEquals(CrossDataSetGrainValidator.RelationshipType.ONE_TO_MANY,
                report.getRelationshipType());

        String unsafeSql = "SELECT t_1.\"_join_key\", SUM(t_1.\"annual_budget\"), SUM(t_2.\"pv\") "
                + "FROM t_1 JOIN t_2 ON t_1.\"_join_key\" = t_2.\"_join_key\" GROUP BY t_1.\"_join_key\"";
        assertNotNull(validator.detectUnsafeFanOutWarning(unsafeSql, report));

        String safeCteSql = "WITH agg_2 AS (SELECT \"_join_key\", SUM(\"pv\") AS \"pv\" "
                + "FROM t_2 GROUP BY \"_join_key\") "
                + "SELECT t_1.\"_join_key\", t_1.\"annual_budget\", agg_2.\"pv\" "
                + "FROM t_1 FULL OUTER JOIN agg_2 ON t_1.\"_join_key\" = agg_2.\"_join_key\"";
        assertNull(validator.detectUnsafeFanOutWarning(safeCteSql, report));
    }

    @Test
    void manyToManyFlagsChasmTrapWithoutPreAggregation() {
        CrossDataSetGrainValidator.GrainReport report = validator.analyze(Arrays.asList(
                CrossDataSetGrainValidator.TableGrainStats.builder()
                        .tableAlias("t_1").dataSetName("数据集A")
                        .totalRows(12).distinctJoinKeys(4).build(),
                CrossDataSetGrainValidator.TableGrainStats.builder()
                        .tableAlias("t_2").dataSetName("数据集B")
                        .totalRows(16).distinctJoinKeys(4).build()));

        assertEquals(CrossDataSetGrainValidator.RelationshipType.MANY_TO_MANY_MUST_PREAGG,
                report.getRelationshipType());
        String warning = validator.detectUnsafeFanOutWarning(
                "SELECT t_1.\"_join_key\", SUM(t_1.\"a\"), SUM(t_2.\"b\") "
                        + "FROM t_1 JOIN t_2 ON t_1.\"_join_key\" = t_2.\"_join_key\" GROUP BY 1",
                report);
        assertNotNull(warning);
        assertTrue(warning.contains("M:N"));
    }
}
