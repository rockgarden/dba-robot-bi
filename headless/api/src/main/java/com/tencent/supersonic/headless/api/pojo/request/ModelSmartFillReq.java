package com.tencent.supersonic.headless.api.pojo.request;

import com.tencent.supersonic.headless.api.pojo.SqlVariable;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.ArrayList;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ModelSmartFillReq {

    private Long modelId;

    private Long databaseId;

    private String name;

    private String bizName;

    private String description;

    /** table_query / sql_query */
    private String queryType;

    private String tableQuery;

    private String sqlQuery;

    private List<SqlVariable> sqlVariables = new ArrayList<>();

    private List<FieldItem> fields = new ArrayList<>();

    /** 是否自动补全空白字段中文名称（注释优先，空则数据推测） */
    private Boolean fillNames = true;

    /** 是否批量补全空白维度描述与指标业务口径 */
    private Boolean fillDescriptions = true;

    /** 是否批量补全空白维度/指标业务别名 */
    private Boolean fillAliases = true;

    /** 是否允许对源表/SQL 安全抽样前 5 行数据用于无注释字段推测 */
    private Boolean includeSampleData = true;

    /** 默认只填空不覆盖；单行重试或用户显式要求重生成时可传 true */
    private Boolean overwriteExisting = false;

    /** 可选：仅处理指定的字段 bizName 列表（用于前端单行重试） */
    private List<String> targetBizNames;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class FieldItem {
        private String bizName;
        private String name;
        private String comment;
        private String dataType;
        /** primary / foreign / categorical / time / partition_time / measures */
        private String type;
        private String agg;
        private String dateFormat;
        private String timeGranularity;
        private Integer isCreateDimension;
        private Integer isCreateMetric;
        private String description;
        private String alias;
    }
}
