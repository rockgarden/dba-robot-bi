package com.tencent.supersonic.chat.api.pojo.request;

import com.tencent.supersonic.chat.api.pojo.enums.MemoryReviewResult;
import com.tencent.supersonic.chat.api.pojo.enums.MemoryStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Date;
import java.util.List;

@Data
@Builder
@AllArgsConstructor
@NoArgsConstructor
public class ChatMemoryFilter {

    private Integer agentId;

    /** B3-2：按 agent 可见性过滤用——用户可见 agentId 集合（superAdmin 不注入=不过滤） */
    private List<Integer> agentIds;

    private Long queryId;

    private String question;

    private String exactQuestion;

    private List<String> questions;

    private MemoryStatus status;

    private MemoryReviewResult llmReviewRet;

    private MemoryReviewResult humanReviewRet;

    private Boolean unreviewedOnly;

    private Date createdBefore;

    private Integer limit;

    private String sort = "desc";
    private String orderCondition;

    public boolean isAsc() {
        return "asc".equalsIgnoreCase(sort);
    }
}
