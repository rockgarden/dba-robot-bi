package com.tencent.supersonic.chat.api.pojo.response;

import lombok.Data;

import java.io.Serializable;

/**
 * Result of one atomic requirement from the user's question, from routing through execution.
 */
@Data
public class RequirementOutcome implements Serializable {
    private Integer requirementId;
    private String source;
    private String description;
    private State state;
    /** Stable, machine-readable reason category when the requirement is not ANSWERED. */
    private String failureCode;
    /** User-facing, actionable explanation when the requirement is not ANSWERED. */
    private String message;
    private Integer subQuestionId;
    private Long dataSetId;

    public enum State {
        /** An executable query for this requirement returned a successful result. */
        ANSWERED,
        /** No executable query was run for this requirement. */
        UNQUERIED,
        /** An executable query was attempted but failed. */
        FAILED
    }
}
