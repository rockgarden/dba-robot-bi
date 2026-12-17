package com.tencent.supersonic.chat.server.util;

import com.alibaba.excel.EasyExcel;
import com.alibaba.excel.write.metadata.style.WriteCellStyle;
import com.alibaba.excel.write.metadata.style.WriteFont;
import com.alibaba.excel.write.style.HorizontalCellStyleStrategy;
import com.tencent.supersonic.common.pojo.QueryColumn;
import org.apache.poi.ss.usermodel.BorderStyle;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.VerticalAlignment;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;

@Component
public class ExcelExportUtil {

    private static final Logger log = LoggerFactory.getLogger(ExcelExportUtil.class);

    // 默认导出行数上限（保护系统，可根据需要调整）
    private static final int MAX_EXPORT_ROWS = 100000;

    /**
     * 导出Excel到HttpServletResponse
     */
    public void exportToResponse(List<Map<String, Object>> queryResults,
                                 List<QueryColumn> queryColumns,
                                 String fileName,
                                 HttpServletResponse response) throws IOException {

        if (queryResults == null || queryResults.isEmpty()) {
            log.warn("导出数据为空，取消导出");
            return;
        }

        int exportSize = queryResults.size();
        if (exportSize > MAX_EXPORT_ROWS) {
            log.warn("导出数据量 {} 超过最大限制 {}, 仅导出前 {} 行",
                    exportSize, MAX_EXPORT_ROWS, MAX_EXPORT_ROWS);
            queryResults = queryResults.subList(0, MAX_EXPORT_ROWS);
            exportSize = MAX_EXPORT_ROWS;
        }

        setResponseHeaders(response, fileName);

        try (OutputStream outputStream = response.getOutputStream()) {
            List<List<String>> head = buildHead(queryColumns);
            List<List<Object>> data = buildDataRows(queryResults, queryColumns);

            EasyExcel.write(outputStream)
                    .registerWriteHandler(buildCellStyleStrategy())
                    .sheet("数据导出")
                    .head(head)
                    .doWrite(data);

            log.info("Excel导出成功，共导出 {} 行数据", exportSize);
        } catch (Exception e) {
            log.error("Excel导出失败", e);
            throw new IOException("Excel导出失败: " + e.getMessage(), e);
        }
    }

    /**
     * 构建表头
     */
    private List<List<String>> buildHead(List<QueryColumn> queryColumns) {
        List<List<String>> head = new ArrayList<>();
        for (QueryColumn column : queryColumns) {
            String headerName = column.getName();
            if (column.getUnit() != null && !column.getUnit().isEmpty()) {
                headerName += " (" + column.getUnit() + ")";
            }
            head.add(List.of(headerName));
        }
        return head;
    }

    /**
     * 构建数据行（保留单元格原始类型）
     */
    private List<List<Object>> buildDataRows(List<Map<String, Object>> queryResults,
                                             List<QueryColumn> queryColumns) {
        String[] fieldNames = queryColumns.stream()
                .map(QueryColumn::getBizName)
                .toArray(String[]::new);

        List<List<Object>> rows = new ArrayList<>(queryResults.size());
        for (Map<String, Object> rowData : queryResults) {
            List<Object> row = new ArrayList<>(fieldNames.length);
            for (String fieldName : fieldNames) {
                row.add(normalizeValue(rowData.get(fieldName)));
            }
            rows.add(row);
        }
        return rows;
    }

    /**
     * 归一化单元格值（保留数值/布尔/日期类型，其余转字符串）
     */
    private Object normalizeValue(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Number || value instanceof Boolean || value instanceof Date) {
            return value;
        }
        if (value instanceof LocalDateTime) {
            return value.toString();
        }
        return value.toString();
    }

    /**
     * 构建表头+数据单元格样式
     */
    private HorizontalCellStyleStrategy buildCellStyleStrategy() {

        WriteCellStyle headStyle = new WriteCellStyle();
        WriteFont headFont = new WriteFont();
        headFont.setBold(true);
        headFont.setFontHeightInPoints((short) 11);
        headStyle.setWriteFont(headFont);
        headStyle.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
        headStyle.setFillPatternType(FillPatternType.SOLID_FOREGROUND);
        setBorders(headStyle);
        headStyle.setHorizontalAlignment(HorizontalAlignment.CENTER);
        headStyle.setVerticalAlignment(VerticalAlignment.CENTER);

        WriteCellStyle dataStyle = new WriteCellStyle();
        setBorders(dataStyle);
        dataStyle.setHorizontalAlignment(HorizontalAlignment.CENTER);
        dataStyle.setVerticalAlignment(VerticalAlignment.CENTER);

        return new HorizontalCellStyleStrategy(headStyle, dataStyle);
    }

    private void setBorders(WriteCellStyle style) {
        style.setBorderTop(BorderStyle.THIN);
        style.setBorderBottom(BorderStyle.THIN);
        style.setBorderLeft(BorderStyle.THIN);
        style.setBorderRight(BorderStyle.THIN);
    }

    /**
     * 设置响应头
     */
    private void setResponseHeaders(HttpServletResponse response, String fileName) throws IOException {
        String encodedFileName = URLEncoder.encode(fileName, StandardCharsets.UTF_8.name())
                .replaceAll("\\+", "%20");

        response.setContentType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        response.setCharacterEncoding("UTF-8");
        response.setHeader("Content-Disposition",
                "attachment;filename*=UTF-8''" + encodedFileName + ".xlsx");
        response.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        response.setHeader("Pragma", "no-cache");
        response.setDateHeader("Expires", 0);
    }
}
