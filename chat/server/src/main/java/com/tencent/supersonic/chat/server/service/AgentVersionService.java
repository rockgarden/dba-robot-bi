package com.tencent.supersonic.chat.server.service;

import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentVersionDO;
import com.tencent.supersonic.chat.server.pojo.AgentVersionCreateReq;
import com.tencent.supersonic.chat.server.pojo.AgentVersionDiffResp;
import com.tencent.supersonic.common.pojo.User;

import java.util.List;
import java.util.Map;

public interface AgentVersionService {

    List<AgentVersionDO> listVersions(Integer agentId, User user);

    Map<String, Object> getVersionDetail(Integer agentId, Integer version, User user);

    AgentVersionDiffResp diffVersions(Integer agentId, Integer baseVersion, Integer targetVersion,
            User user);

    AgentVersionDO createVersion(AgentVersionCreateReq req, User user);

    AgentVersionDO activateVersion(Integer agentId, Integer version, User user);

    AgentVersionDO createInitialVersion(Agent agent, User user);

    AgentVersionDO syncActiveVersionFromAgent(Agent agent, User user, String remark);
}
