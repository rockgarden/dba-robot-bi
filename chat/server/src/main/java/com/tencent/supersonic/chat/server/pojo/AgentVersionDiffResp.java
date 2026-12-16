package com.tencent.supersonic.chat.server.pojo;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.LinkedHashMap;
import java.util.Map;

@Data
public class AgentVersionDiffResp {

    private Integer agentId;

    private Integer baseVersion;

    private Integer targetVersion;

    private String baseRemark;

    private String targetRemark;

    private boolean hasChanges;

    private FieldDiff promptProfileDiff;

    private FieldDiff toolConfigDiff;

    /**
     * Per-scene field diffs: appKey -> (fieldName -> FieldDiff).
     */
    private Map<String, Map<String, FieldDiff>> chatAppDiffs = new LinkedHashMap<>();

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class FieldDiff {
        private Object before;
        private Object after;
    }
}
