package com.tencent.supersonic.chat.server.agent;

import lombok.Data;

@Data
public class VisualConfig {

    private Boolean enableSimpleMode;

    private Boolean showDebugInfo;

    /**
     * Optional Agent-level prompt profile override:
     * blank/null = follow global s2.prompt.profile, "auto" = detect from dataset schema language,
     * or explicit profile name such as "zh-cn" / "en-us".
     */
    private String promptProfile;

    /**
     * Optional free-text category label shown in the agent list/detail (e.g. "经营分析").
     * Non-versioned display metadata persisted inside s2_agent.visual_config JSON;
     * null/blank = uncategorized. Legacy rows without this key read back as null.
     */
    private String categoryLabel;
}
