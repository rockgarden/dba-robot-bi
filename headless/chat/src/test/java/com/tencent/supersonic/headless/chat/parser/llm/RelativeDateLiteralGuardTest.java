package com.tencent.supersonic.headless.chat.parser.llm;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RelativeDateLiteralGuardTest {

    private static final String QUESTION = "近1个月总访问次数超过100次的部门有几个";
    private static final String CURRENT_DATE = "2026-12-25";
    private static final String PARTITION = "数据日期";

    private static final String WRONG_SQL = rangeSql("2025-11-25", "2026-12-25");
    private static final String FIXED_SQL = rangeSql("2026-11-25", "2026-12-25");

    private static String rangeSql(String start, String end) {
        return "SELECT COUNT(*) AS `部门数` FROM (SELECT `部门` FROM `超音数数据集` WHERE `数据日期` >= '"
                + start + "' AND `数据日期` <= '" + end
                + "' GROUP BY `部门` HAVING SUM(`访问次数`) > 100) t";
    }

    private static RelativeDateLiteralGuard.Result normalize(String sql, String question,
            String currentDate) {
        return RelativeDateLiteralGuard.normalize(sql, question, currentDate, PARTITION);
    }

    @Test
    void fixesWrongRecentMonthStartLiteral() {
        RelativeDateLiteralGuard.Result result =
                normalize(WRONG_SQL, QUESTION, CURRENT_DATE);
        assertTrue(result.isChanged());
        assertEquals(FIXED_SQL, result.getSql());
    }

    @Test
    void fixesBothBoundsWhenBothAreWrong() {
        RelativeDateLiteralGuard.Result result =
                normalize(rangeSql("2025-11-25", "2026-11-24"), QUESTION, CURRENT_DATE);
        assertTrue(result.isChanged());
        assertEquals(FIXED_SQL, result.getSql());
    }

    @Test
    void keepsAlreadyCorrectSqlUnchanged() {
        RelativeDateLiteralGuard.Result result = normalize(FIXED_SQL, QUESTION, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(FIXED_SQL, result.getSql());
    }

    @Test
    void ignoresQuestionWithExplicitDateRange() {
        String question = "查询2025-11-25至2026-12-25总访问次数超过100次的部门有几个";
        RelativeDateLiteralGuard.Result result =
                normalize(WRONG_SQL, question, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(WRONG_SQL, result.getSql());
    }

    @Test
    void skipsWhenQuestionHasAnotherTimeCue() {
        String question = "近1个月和上个月总访问次数超过100次的部门有几个";
        RelativeDateLiteralGuard.Result result =
                normalize(WRONG_SQL, question, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(WRONG_SQL, result.getSql());
    }

    @Test
    void skipsWhenSqlHasNoDateFilter() {
        String sql = "SELECT COUNT(*) AS `部门数` FROM `超音数数据集` WHERE `访问次数` > 100";
        RelativeDateLiteralGuard.Result result = normalize(sql, QUESTION, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(sql, result.getSql());
    }

    @Test
    void skipsBetweenAndExclusiveComparisonShapes() {
        String betweenSql = "SELECT `部门` FROM `超音数数据集` WHERE `数据日期` BETWEEN '2025-11-25' AND '2026-12-25' GROUP BY `部门`";
        String exclusiveSql = "SELECT `部门` FROM `超音数数据集` WHERE `数据日期` > '2025-11-25' AND `数据日期` < '2026-12-25' GROUP BY `部门`";
        assertFalse(normalize(betweenSql, QUESTION, CURRENT_DATE).isChanged());
        assertFalse(normalize(exclusiveSql, QUESTION, CURRENT_DATE).isChanged());
    }

    @Test
    void skipsOrConditions() {
        String orSql = "SELECT `部门` FROM `超音数数据集` WHERE `数据日期` >= '2025-11-25' OR `数据日期` <= '2026-12-25' GROUP BY `部门`";
        RelativeDateLiteralGuard.Result result = normalize(orSql, QUESTION, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(orSql, result.getSql());
    }

    @Test
    void skipsSqlWithMoreThanTwoDateLiterals() {
        String sql = "SELECT `部门` FROM `超音数数据集` WHERE `数据日期` >= '2025-11-25' AND `数据日期` <= '2026-12-25' AND `数据日期` >= '2020-01-01' GROUP BY `部门`";
        RelativeDateLiteralGuard.Result result = normalize(sql, QUESTION, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(sql, result.getSql());
    }

    @Test
    void skipsWhenPartitionColumnHasExtraPredicate() {
        String sql = "SELECT `部门` FROM `超音数数据集` WHERE `数据日期` >= '2025-11-25' AND `数据日期` <= '2026-12-25' AND `数据日期` IS NOT NULL GROUP BY `部门`";
        RelativeDateLiteralGuard.Result result = normalize(sql, QUESTION, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(sql, result.getSql());
    }

    @Test
    void skipsOtherRelativeTimeUnits() {
        String question = "近7天总访问次数超过100次的部门有几个";
        RelativeDateLiteralGuard.Result result =
                normalize(WRONG_SQL, question, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(WRONG_SQL, result.getSql());
    }

    @Test
    void skipsChineseNumeralPhraseInThisVersion() {
        String question = "近一个月总访问次数超过100次的部门有几个";
        RelativeDateLiteralGuard.Result result =
                normalize(WRONG_SQL, question, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(WRONG_SQL, result.getSql());
    }

    @Test
    void skipsNonPartitionDateColumn() {
        String sql = "SELECT `部门` FROM `超音数数据集` WHERE `注册日期` >= '2025-11-25' AND `注册日期` <= '2026-12-25' GROUP BY `部门`";
        RelativeDateLiteralGuard.Result result = normalize(sql, QUESTION, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(sql, result.getSql());
    }

    @Test
    void handlesMonthEndAnchorWithMinusMonthsSemantics() {
        RelativeDateLiteralGuard.Result result = normalize(rangeSql("2026-02-27", "2026-03-31"),
                QUESTION, "2026-03-31");
        assertTrue(result.isChanged());
        assertEquals(rangeSql("2026-02-28", "2026-03-31"), result.getSql());
    }

    @Test
    void handlesMultiMonthRelativeRange() {
        RelativeDateLiteralGuard.Result result = normalize(
                rangeSql("2025-01-01", "2026-12-25"),
                "近12个月总访问次数超过100次的部门有几个", CURRENT_DATE);
        assertTrue(result.isChanged());
        assertEquals(rangeSql("2025-12-25", "2026-12-25"), result.getSql());
    }

    @Test
    void skipsWhenSqlIsUnparseable() {
        String sql = "SELECT FROM WHERE (";
        RelativeDateLiteralGuard.Result result = normalize(sql, QUESTION, CURRENT_DATE);
        assertFalse(result.isChanged());
        assertEquals(sql, result.getSql());
    }

    @Test
    void skipsWhenContextIsMissing() {
        assertFalse(RelativeDateLiteralGuard
                .normalize(WRONG_SQL, QUESTION, null, PARTITION).isChanged());
        assertFalse(RelativeDateLiteralGuard
                .normalize(WRONG_SQL, QUESTION, CURRENT_DATE, null).isChanged());
        assertFalse(RelativeDateLiteralGuard
                .normalize(WRONG_SQL, null, CURRENT_DATE, PARTITION).isChanged());
    }
}
