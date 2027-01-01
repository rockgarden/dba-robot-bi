package com.tencent.supersonic.chat.server.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentMemoryCountDO;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatMemoryDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.Collection;
import java.util.List;

@Mapper
public interface ChatMemoryMapper extends BaseMapper<ChatMemoryDO> {

    /**
     * Batch-count memories per agent in a single grouped query (all statuses, no status filter).
     * Agents with no memory rows are absent from the result; callers default them to zero.
     */
    @Select("<script>"
            + "SELECT agent_id AS agentId, COUNT(*) AS memoryCount FROM s2_chat_memory "
            + "WHERE agent_id IN "
            + "<foreach collection='agentIds' item='agentId' open='(' separator=',' close=')'>"
            + "#{agentId}"
            + "</foreach> "
            + "GROUP BY agent_id"
            + "</script>")
    List<AgentMemoryCountDO> countByAgentIds(@Param("agentIds") Collection<Integer> agentIds);
}
