package com.tencent.supersonic.chat.server.pojo;

import com.tencent.supersonic.common.pojo.ChatApp;
import lombok.Data;

import java.util.Map;

@Data
public class AgentVersionCreateReq {

    private Integer agentId;

    /** Prompt language profile (e.g. "", "auto", "zh-cn", "en-us"). */
    private String promptProfile;

    /** Tool configuration JSON (contains tools list). */
    private String toolConfig;

    /** Whole-pipeline ChatApp configurations keyed by appKey. */
    private Map<String, ChatApp> chatAppConfig;

    /** Optional human-readable experiment note (e.g. "Qwen32B + SC=3 + temp=0.3"). */
    private String remark;

    /**
     * When true (default), activates the created (or deduplicated) version immediately.
     * When false, saves as an immutable 'snapshot' candidate without changing active live traffic.
     */
    private Boolean activate = Boolean.TRUE;
}
