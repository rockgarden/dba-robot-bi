package com.tencent.supersonic.chat.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.chat.server.agent.Agent;
import com.tencent.supersonic.chat.server.persistence.dataobject.AgentVersionDO;
import com.tencent.supersonic.chat.server.pojo.AgentVersionCreateReq;
import com.tencent.supersonic.chat.server.pojo.AgentVersionDiffResp;
import com.tencent.supersonic.chat.server.service.AgentService;
import com.tencent.supersonic.chat.server.service.AgentVersionPermissionService;
import com.tencent.supersonic.chat.server.service.AgentVersionService;
import com.tencent.supersonic.common.pojo.User;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/chat/agent")
public class AgentVersionController {

    @Autowired
    private AgentVersionService agentVersionService;

    @Autowired
    private AgentVersionPermissionService permissionService;

    @Autowired
    private AgentService agentService;

    @GetMapping("/versions")
    public List<AgentVersionDO> listVersions(@RequestParam("agentId") Integer agentId,
            HttpServletRequest request, HttpServletResponse response) {
        return agentVersionService.listVersions(agentId, user(request, response));
    }

    @GetMapping("/versionDetail")
    public Map<String, Object> getVersionDetail(@RequestParam("agentId") Integer agentId,
            @RequestParam("version") Integer version, HttpServletRequest request,
            HttpServletResponse response) {
        return agentVersionService.getVersionDetail(agentId, version, user(request, response));
    }

    @GetMapping("/versions/diff")
    public AgentVersionDiffResp diffVersions(@RequestParam("agentId") Integer agentId,
            @RequestParam("baseVersion") Integer baseVersion,
            @RequestParam("targetVersion") Integer targetVersion,
            HttpServletRequest request, HttpServletResponse response) {
        return agentVersionService.diffVersions(
                agentId, baseVersion, targetVersion, user(request, response));
    }

    @PostMapping("/versions")
    public AgentVersionDO createVersion(@RequestBody AgentVersionCreateReq req,
            HttpServletRequest request, HttpServletResponse response) {
        return agentVersionService.createVersion(req, user(request, response));
    }

    @PostMapping("/versions/activate")
    public AgentVersionDO activateVersion(@RequestParam("agentId") Integer agentId,
            @RequestParam("version") Integer version,
            HttpServletRequest request, HttpServletResponse response) {
        return agentVersionService.activateVersion(agentId, version, user(request, response));
    }

    @PostMapping("/updateNonVersionedFields")
    public boolean updateNonVersionedFields(@RequestBody Agent agent,
            HttpServletRequest request, HttpServletResponse response) {
        if (agent == null || agent.getId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Agent id is required");
        }
        User user = user(request, response);
        permissionService.requireAdmin(agent.getId(), user);
        agentService.updateNonVersionedFields(agent, user);
        return true;
    }

    private User user(HttpServletRequest request, HttpServletResponse response) {
        return UserHolder.findUser(request, response);
    }
}
