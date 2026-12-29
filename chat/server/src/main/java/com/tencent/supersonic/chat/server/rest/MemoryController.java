package com.tencent.supersonic.chat.server.rest;

import com.github.pagehelper.PageInfo;
import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.chat.api.pojo.enums.MemoryReviewResult;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryBatchStatusReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryCreateReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryDeleteReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryUpdateReq;
import com.tencent.supersonic.chat.api.pojo.request.PageMemoryReq;
import com.tencent.supersonic.chat.api.pojo.response.MemoryStatusCountResp;
import com.tencent.supersonic.chat.server.pojo.ChatMemory;
import com.tencent.supersonic.chat.server.service.AgentVersionPermissionService;
import com.tencent.supersonic.chat.server.service.MemoryService;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.util.CollectionUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Collections;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping({"/api/chat/memory"})
public class MemoryController {

    @Autowired
    private MemoryService memoryService;

    @Autowired
    private AgentVersionPermissionService agentVersionPermissionService;

    @PostMapping("/createMemory")
    public Boolean createMemory(@RequestBody ChatMemoryCreateReq chatMemoryCreateReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        memoryService.createMemory(ChatMemory.builder().agentId(chatMemoryCreateReq.getAgentId())
                .s2sql(chatMemoryCreateReq.getS2sql()).question(chatMemoryCreateReq.getQuestion())
                .dbSchema(chatMemoryCreateReq.getDbSchema()).status(chatMemoryCreateReq.getStatus())
                .humanReviewRet(MemoryReviewResult.POSITIVE).createdBy(user.getName())
                .createdAt(new Date()).build());
        return true;
    }

    @PostMapping("/updateMemory")
    public Boolean updateMemory(@RequestBody ChatMemoryUpdateReq chatMemoryUpdateReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        // backend-fix-plan B3-2：写路径按所属 agent 的 admin 权限校验（Controller 层——
        // 服务层保留原语义给内部系统调用方 MemoryReviewTask/反馈修正等）
        ChatMemory memory = memoryService.getMemoryById(chatMemoryUpdateReq.getId());
        if (memory != null) {
            agentVersionPermissionService.requireAdmin(memory.getAgentId(), user);
        }
        memoryService.updateMemory(chatMemoryUpdateReq, user);
        return true;
    }

    @RequestMapping("/pageMemories")
    public PageInfo<ChatMemory> pageMemories(@RequestBody PageMemoryReq pageMemoryReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        return memoryService.pageMemories(pageMemoryReq, user);
    }

    @PostMapping("batchDelete")
    public Boolean deleteMemory(@RequestBody ChatMemoryDeleteReq chatMemoryDeleteReq,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        // backend-fix-plan B3-2：删除按所属 agent 的 admin 权限校验（空条件 400 在服务层兜底）
        if (chatMemoryDeleteReq.getAgentId() != null) {
            agentVersionPermissionService.requireAdmin(chatMemoryDeleteReq.getAgentId(), user);
        } else if (!CollectionUtils.isEmpty(chatMemoryDeleteReq.getIds())) {
            for (Long id : chatMemoryDeleteReq.getIds()) {
                ChatMemory memory = memoryService.getMemoryById(id);
                if (memory != null) {
                    agentVersionPermissionService.requireAdmin(memory.getAgentId(), user);
                }
            }
        }
        memoryService.batchDelete(chatMemoryDeleteReq, user);
        return true;
    }

    @GetMapping("/statusCounts")
    public MemoryStatusCountResp statusCounts(@RequestParam("agentId") Integer agentId,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        UserHolder.requireRealUser(user);
        return memoryService.getStatusCounts(agentId, user);
    }

    @PostMapping("/batchUpdateStatus")
    public Integer batchUpdateStatus(@RequestBody ChatMemoryBatchStatusReq req,
            HttpServletRequest request, HttpServletResponse response) {
        User user = UserHolder.findUser(request, response);
        UserHolder.requireRealUser(user);
        List<Long> validIds = (req == null || CollectionUtils.isEmpty(req.getIds()))
                ? Collections.emptyList()
                : req.getIds().stream().filter(Objects::nonNull).distinct()
                        .collect(Collectors.toList());
        if (validIds.isEmpty() || validIds.size() > 100 || req.getStatus() == null) {
            throw new InvalidArgumentException("ids (1-100) and status are required");
        }
        req.setIds(validIds);
        Set<Integer> targetAgentIds = new LinkedHashSet<>();
        if (req.getAgentId() != null) {
            targetAgentIds.add(req.getAgentId());
        }
        for (Long id : validIds) {
            ChatMemory memory = memoryService.getMemoryById(id);
            if (memory != null && memory.getAgentId() != null) {
                if (req.getAgentId() != null && !Objects.equals(req.getAgentId(), memory.getAgentId())) {
                    throw new InvalidArgumentException("memory does not belong to specified agentId");
                }
                targetAgentIds.add(memory.getAgentId());
            }
        }
        for (Integer agentId : targetAgentIds) {
            agentVersionPermissionService.requireAdmin(agentId, user);
        }
        return memoryService.batchUpdateStatus(req, user);
    }
}
