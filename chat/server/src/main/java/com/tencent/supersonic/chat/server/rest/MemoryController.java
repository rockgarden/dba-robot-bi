package com.tencent.supersonic.chat.server.rest;

import com.github.pagehelper.PageInfo;
import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.chat.api.pojo.enums.MemoryReviewResult;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryCreateReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryDeleteReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryUpdateReq;
import com.tencent.supersonic.chat.api.pojo.request.PageMemoryReq;
import com.tencent.supersonic.chat.server.pojo.ChatMemory;
import com.tencent.supersonic.chat.server.service.AgentVersionPermissionService;
import com.tencent.supersonic.chat.server.service.MemoryService;
import com.tencent.supersonic.common.pojo.User;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.util.CollectionUtils;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Date;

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
}
