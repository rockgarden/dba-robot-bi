package com.tencent.supersonic.chat.server.persistence.dataobject;

import lombok.Data;

/**
 * Projection of the per-agent memory aggregation query
 * ({@code SELECT agent_id, COUNT(*) ... GROUP BY agent_id}); not a table mapping.
 */
@Data
public class AgentMemoryCountDO {

    private Integer agentId;

    private Long memoryCount;
}
