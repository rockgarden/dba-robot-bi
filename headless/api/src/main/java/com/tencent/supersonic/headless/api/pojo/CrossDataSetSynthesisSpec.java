package com.tencent.supersonic.headless.api.pojo;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

/**
 * Specification for a 2-layer cross-dataset synthesis DAG:
 * parallel FETCH sub-questions followed by a PG/DuckDB federated SYNTHESIZE SQL step.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CrossDataSetSynthesisSpec implements Serializable {

    private static final long serialVersionUID = 1L;

    public static final String ROLE_FETCH = "FETCH";

    private boolean enabled;
    /** Original user question / synthesis computation objective. */
    private String synthesisGoal;
    /** Shared entity category across datasets: DEPARTMENT | COMPANY | BRAND | USER | REGION | TIME | GENERIC. */
    private String entityCategory;
    @Builder.Default
    private List<FetchTableSpec> tables = new ArrayList<>();

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class FetchTableSpec implements Serializable {
        private static final long serialVersionUID = 1L;
        private Integer subQuestionId;
        private String tableAlias;
        private Long dataSetId;
        private String dataSetName;
        private String joinKey;
        private String rewrittenQuestion;
    }
}
