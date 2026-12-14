package com.tencent.supersonic.headless.api.pojo.response;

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
public class ModelSmartFillResp {

    private int sampledRowCount;

    private String samplingWarning;

    private List<FieldFillResult> fields = new ArrayList<>();

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class FieldFillResult {
        private String bizName;
        private String name;
        /** EXISTING / DB_COMMENT / DATA_INFERRED / NAME_INFERRED / UNRESOLVED */
        private String nameSource;
        private String rawComment;
        private List<String> sampleValues = new ArrayList<>();
        private String description;
        private boolean descriptionGenerated;
        private boolean descriptionLocked;
        private String alias;
        private boolean aliasGenerated;
        private boolean aliasLocked;
        /** SUCCESS / PARTIAL / SKIPPED / FAILED */
        private String status;
        private String errorMsg;
    }
}
