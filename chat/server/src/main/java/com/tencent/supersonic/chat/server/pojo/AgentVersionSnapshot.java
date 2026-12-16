package com.tencent.supersonic.chat.server.pojo;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.tencent.supersonic.chat.server.agent.VisualConfig;
import com.tencent.supersonic.common.pojo.ChatApp;
import lombok.Data;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Immutable whole-bundle snapshot of all output-affecting Agent configurations:
 * promptProfile, toolConfig (tools), and chatAppConfig (all pipeline scenes).
 *
 * Legacy fields (name, description, status, visualConfig, enableSearch, enableFeedback)
 * remain deserializable for backward compatibility when reading pre-migration snapshots.
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class AgentVersionSnapshot {

    /** Prompt language profile (e.g. "", "auto", "zh-cn", "en-us"). */
    private String promptProfile;

    /** Tool configuration JSON (primarily `tools` list). */
    private String toolConfig;

    /** Whole-pipeline ChatApp configurations keyed by appKey. */
    private Map<String, ChatApp> chatAppConfig = new LinkedHashMap<>();

    // --- Legacy fields retained only for reading pre-migration snapshots ---
    private String name;
    private String description;
    private Integer status;
    private VisualConfig visualConfig;
    private Integer enableSearch;
    private Integer enableFeedback;
}
