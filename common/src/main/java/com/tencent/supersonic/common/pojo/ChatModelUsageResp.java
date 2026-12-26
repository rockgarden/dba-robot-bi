package com.tencent.supersonic.common.pojo;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

@Data
@Builder
@AllArgsConstructor
@NoArgsConstructor
public class ChatModelUsageResp implements Serializable {
    private static final long serialVersionUID = 1L;

    private Integer modelId;
    private int agentCount;
    private int enabledAppCount;
    private int disabledAppCount;
    @Builder.Default
    private List<AgentUsage> agents = new ArrayList<>();

    @Data
    @Builder
    @AllArgsConstructor
    @NoArgsConstructor
    public static class AgentUsage implements Serializable {
        private static final long serialVersionUID = 1L;

        private Integer agentId;
        private String agentName;
        private Integer agentStatus;
        @Builder.Default
        private List<AppUsage> apps = new ArrayList<>();
    }

    @Data
    @Builder
    @AllArgsConstructor
    @NoArgsConstructor
    public static class AppUsage implements Serializable {
        private static final long serialVersionUID = 1L;

        private String appKey;
        private String appName;
        private boolean enable;
    }
}
