package com.tencent.supersonic.headless.api.pojo;

import com.google.common.collect.Lists;
import com.tencent.supersonic.headless.api.pojo.request.QueryFilters;
import lombok.Data;

import java.io.Serializable;
import java.math.BigDecimal;
import java.util.List;

@Data
public class SubQuestion implements Serializable {
    private Integer id;
    /** Original atomic requirement this subquestion must answer (assigned by the backend). */
    private Integer requirementId;
    private Long dataSetId;
    private String rewrittenQuestion;
    private Integer dependsOn;
    private String dependencySlot;
    /** Optional role in multi-step plan: null/"INDEPENDENT" or "FETCH" (input to cross-dataset synthesis). */
    private String role;
    /** Optional alignment dimension name in this dataset when role="FETCH". */
    private String joinKey;
    private String cannotAnswerReason;
    private QueryFilters queryFilters;
    private List<SubQuestion> pendingSubQuestions = Lists.newArrayList();

    public void setDependsOn(Object value) {
        if (value == null) {
            this.dependsOn = null;
        } else if (value instanceof Number) {
            try {
                this.dependsOn = new BigDecimal(value.toString()).intValueExact();
            } catch (NumberFormatException | ArithmeticException e) {
                throw new IllegalArgumentException("dependsOn must be an integer", e);
            }
        } else {
            throw new IllegalArgumentException("dependsOn must be an integer or null");
        }
    }
}
