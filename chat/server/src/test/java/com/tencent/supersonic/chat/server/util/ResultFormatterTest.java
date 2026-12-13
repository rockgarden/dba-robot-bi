package com.tencent.supersonic.chat.server.util;

import com.tencent.supersonic.common.pojo.QueryColumn;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ResultFormatterTest {

    @Test
    void formatsBigDecimalWithoutScientificNotationInMarkdownTables() {
        QueryColumn brandCol = new QueryColumn();
        brandCol.setName("品牌名称");
        brandCol.setBizName("brand_name");

        QueryColumn growthCol = new QueryColumn();
        growthCol.setName("平均利润同比增长");
        growthCol.setBizName("avg_profit_yoy");
        growthCol.setUnit("%");

        List<QueryColumn> columns = Arrays.asList(brandCol, growthCol);

        Map<String, Object> row1 = new LinkedHashMap<>();
        row1.put("brand_name", "A100");
        row1.put("avg_profit_yoy", new BigDecimal("1E+2"));

        Map<String, Object> row2 = new LinkedHashMap<>();
        row2.put("brand_name", "H100");
        row2.put("avg_profit_yoy", new BigDecimal("7E+1"));

        Map<String, Object> row3 = new LinkedHashMap<>();
        row3.put("brand_name", "aws");
        row3.put("avg_profit_yoy", new BigDecimal("50.00"));

        List<Map<String, Object>> rows = Arrays.asList(row1, row2, row3);

        String textTable = ResultFormatter.transform2TextNew(columns, rows);
        assertTrue(textTable.contains("| A100 | 100 |"));
        assertTrue(textTable.contains("| H100 | 70 |"));
        assertTrue(textTable.contains("| aws | 50 |"));
        assertFalse(textTable.contains("1E+2"));
        assertFalse(textTable.contains("7E+1"));

        String interpretTable = ResultFormatter.transformForInterpret(columns, rows, 30, null);
        assertTrue(interpretTable.contains("平均利润同比增长(%)"));
        assertTrue(interpretTable.contains("| A100 | 100 |"));
        assertTrue(interpretTable.contains("| H100 | 70 |"));
        assertTrue(interpretTable.contains("| aws | 50 |"));
        assertFalse(interpretTable.contains("1E+2"));
    }

    @Test
    void formatCellValueHandlesZeroDecimalsAndExtremeScalesSafely() {
        assertEquals("", ResultFormatter.formatCellValue(null));
        assertEquals("0", ResultFormatter.formatCellValue(new BigDecimal("0.000")));
        assertEquals("12.34", ResultFormatter.formatCellValue(new BigDecimal("12.3400")));
        assertEquals("100", ResultFormatter.formatCellValue(new BigDecimal("1E+2")));

        String extreme = ResultFormatter.formatCellValue(new BigDecimal("1E+100"));
        assertEquals("1E+100", extreme);
        assertTrue(ResultFormatter.transform2TextNew(Collections.emptyList(), Collections.emptyList())
                .isEmpty());
    }
}
