package com.tencent.supersonic.headless.api.pojo.response;

import com.google.common.collect.Lists;
import com.tencent.supersonic.headless.api.pojo.SemanticParseInfo;
import lombok.Data;

import java.io.Serializable;
import java.util.List;

@Data
public class SubQuestionGroup implements Serializable {
    private Integer subQuestionId;
    /** Original atomic requirement and routing coverage captured before execution. */
    private Integer requirementId;
    private String requirementSource;
    private String requirementDescription;
    private String requirementCoverageState;
    private String requirementEvidence;
    private String rewrittenQuestion;
    private Long dataSetId;
    private Integer dependsOn;
    private String dependencySlot;
    private String role;
    private String joinKey;
    private GroupStatus status;
    private String errorMsg;
    private List<SemanticParseInfo> candidateParses = Lists.newArrayList();

    public enum GroupStatus {
        PENDING, SUCCEEDED, FAILED
    }
}
