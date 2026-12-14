package com.tencent.supersonic.headless.api.pojo.request;

import com.tencent.supersonic.headless.api.pojo.Identify;
import com.tencent.supersonic.headless.api.pojo.Measure;
import com.tencent.supersonic.headless.api.pojo.SchemaItem;
import lombok.Data;

import java.util.List;

@Data
public class ModelDescReq {

    private Long modelId;

    private String name;

    private String bizName;

    private String description;

    private String prompt;

    private String tableName;

    private List<Identify> identifiers;

    private List<Measure> measures;

    private List<SchemaItem> dimensions;

    private List<SchemaItem> metrics;
}
