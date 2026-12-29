package com.tencent.supersonic.chat.server.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.github.pagehelper.PageHelper;
import com.github.pagehelper.PageInfo;
import com.tencent.supersonic.chat.api.pojo.enums.MemoryReviewResult;
import com.tencent.supersonic.chat.api.pojo.enums.MemoryStatus;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryBatchStatusReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryDeleteReq;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryFilter;
import com.tencent.supersonic.chat.api.pojo.request.ChatMemoryUpdateReq;
import com.tencent.supersonic.chat.api.pojo.request.PageMemoryReq;
import com.tencent.supersonic.chat.api.pojo.response.MemoryStatusCountResp;
import com.tencent.supersonic.chat.server.persistence.dataobject.ChatMemoryDO;
import com.tencent.supersonic.chat.server.persistence.mapper.ChatMemoryMapper;
import com.tencent.supersonic.chat.server.persistence.repository.ChatMemoryRepository;
import com.tencent.supersonic.chat.server.pojo.ChatMemory;
import com.tencent.supersonic.chat.server.service.AgentService;
import com.tencent.supersonic.chat.server.service.MemoryService;
import com.tencent.supersonic.common.config.EmbeddingConfig;
import com.tencent.supersonic.common.pojo.Text2SQLExemplar;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.service.ExemplarService;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;

import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

@Service
@Slf4j
public class MemoryServiceImpl implements MemoryService, CommandLineRunner {

    @Autowired
    private ChatMemoryRepository chatMemoryRepository;

    @Autowired
    private ChatMemoryMapper chatMemoryMapper;

    @Autowired
    private ExemplarService exemplarService;

    @Autowired
    private EmbeddingConfig embeddingConfig;

    /** B3-2：pageMemories 按 agent 可见性过滤需查用户可见 agent 集；@Lazy 断开与 AgentServiceImpl 的互注 */
    @Autowired
    @Lazy
    private AgentService agentService;

    @Override
    public void createMemory(ChatMemory memory) {
        if (StringUtils.isNotBlank(memory.getQuestion())) {
            // if an existing enabled memory has the exact same question, just skip
            List<ChatMemory> enabledMemories = getMemories(ChatMemoryFilter.builder()
                    .agentId(memory.getAgentId()).exactQuestion(memory.getQuestion())
                    .status(MemoryStatus.ENABLED).limit(1).build());
            if (!enabledMemories.isEmpty()) {
                return;
            }
            // avoid flooding duplicate unreviewed PENDING rows for the same question
            if (MemoryStatus.PENDING.equals(memory.getStatus())) {
                List<ChatMemory> pendingMemories = getMemories(ChatMemoryFilter.builder()
                        .agentId(memory.getAgentId()).exactQuestion(memory.getQuestion())
                        .status(MemoryStatus.PENDING).unreviewedOnly(true).limit(1).build());
                if (!pendingMemories.isEmpty()) {
                    return;
                }
            }
        }
        ChatMemoryDO memoryDO = getMemoryDO(memory);
        chatMemoryRepository.createMemory(memoryDO);
    }

    @Override
    public void updateMemory(ChatMemoryUpdateReq chatMemoryUpdateReq, User user) {
        ChatMemoryDO chatMemoryDO = chatMemoryRepository.getMemory(chatMemoryUpdateReq.getId());
        if (Objects.isNull(chatMemoryDO)) {
            log.warn("Memory not found for update, id={}", chatMemoryUpdateReq.getId());
            return;
        }
        boolean hadEnabled = MemoryStatus.ENABLED.toString()
                .equals(StringUtils.trim(chatMemoryDO.getStatus()));

        if (MemoryStatus.ENABLED.equals(chatMemoryUpdateReq.getStatus())) {
            // Only overwrite SQL/Schema when caller explicitly supplies updated values,
            // so partial updates (e.g. MemoryReviewTask / user feedback) preserve existing fields.
            if (Objects.nonNull(chatMemoryUpdateReq.getS2sql())) {
                chatMemoryDO.setS2sql(chatMemoryUpdateReq.getS2sql());
            }
            if (Objects.nonNull(chatMemoryUpdateReq.getDbSchema())) {
                chatMemoryDO.setDbSchema(chatMemoryUpdateReq.getDbSchema());
            }
            enableMemory(chatMemoryDO);
        } else if ((MemoryStatus.DISABLED.equals(chatMemoryUpdateReq.getStatus())
                || MemoryStatus.PENDING.equals(chatMemoryUpdateReq.getStatus())) && hadEnabled) {
            // Remove from vector DB when transitioning: launched→disabled OR enabled→pending
            disableMemory(chatMemoryDO);
        }
        LambdaUpdateWrapper<ChatMemoryDO> updateWrapper = new LambdaUpdateWrapper<>();
        updateWrapper.eq(ChatMemoryDO::getId, chatMemoryDO.getId());
        if (Objects.nonNull(chatMemoryUpdateReq.getStatus())) {
            updateWrapper.set(ChatMemoryDO::getStatus, chatMemoryUpdateReq.getStatus());
        }
        if (Objects.nonNull(chatMemoryUpdateReq.getLlmReviewRet())) {
            updateWrapper.set(ChatMemoryDO::getLlmReviewRet,
                    chatMemoryUpdateReq.getLlmReviewRet().toString());
        }
        if (Objects.nonNull(chatMemoryUpdateReq.getLlmReviewCmt())) {
            updateWrapper.set(ChatMemoryDO::getLlmReviewCmt, chatMemoryUpdateReq.getLlmReviewCmt());
        }
        if (Objects.nonNull(chatMemoryUpdateReq.getHumanReviewRet())) {
            updateWrapper.set(ChatMemoryDO::getHumanReviewRet,
                    chatMemoryUpdateReq.getHumanReviewRet().toString());
        }
        if (Objects.nonNull(chatMemoryUpdateReq.getHumanReviewCmt())) {
            updateWrapper.set(ChatMemoryDO::getHumanReviewCmt,
                    chatMemoryUpdateReq.getHumanReviewCmt());
        }
        if (Objects.nonNull(chatMemoryUpdateReq.getDbSchema())) {
            updateWrapper.set(ChatMemoryDO::getDbSchema, chatMemoryUpdateReq.getDbSchema());
        }
        if (Objects.nonNull(chatMemoryUpdateReq.getS2sql())) {
            updateWrapper.set(ChatMemoryDO::getS2sql, chatMemoryUpdateReq.getS2sql());
        }
        updateWrapper.set(ChatMemoryDO::getUpdatedAt, new Date());
        updateWrapper.set(ChatMemoryDO::getUpdatedBy, user.getName());

        chatMemoryMapper.update(updateWrapper);
    }

    @Override
    public void batchDelete(ChatMemoryDeleteReq chatMemoryDeleteReq, User user) {
        // backend-fix-plan B3-2：强制 ids 或 agentId 非空，消除空条件无 WHERE 全表删除
        if (CollectionUtils.isEmpty(chatMemoryDeleteReq.getIds())
                && chatMemoryDeleteReq.getAgentId() == null) {
            throw new InvalidArgumentException("ids or agentId is required for batch delete");
        }
        QueryWrapper<ChatMemoryDO> queryWrapper = new QueryWrapper<>();
        if (!CollectionUtils.isEmpty(chatMemoryDeleteReq.getIds())) {
            queryWrapper.lambda().in(ChatMemoryDO::getId, chatMemoryDeleteReq.getIds());
        }
        if (chatMemoryDeleteReq.getAgentId() != null) {
            queryWrapper.lambda().eq(ChatMemoryDO::getAgentId, chatMemoryDeleteReq.getAgentId());
        }
        List<ChatMemoryDO> chatMemoryDOS = chatMemoryRepository.getMemories(queryWrapper);
        List<Long> ids = new ArrayList<>();
        chatMemoryDOS.forEach(chatMemoryDO -> {
            if (MemoryStatus.ENABLED.toString().equals(chatMemoryDO.getStatus().trim())) {
                disableMemory(chatMemoryDO);
            }
            ids.add(chatMemoryDO.getId());
        });
        chatMemoryRepository.batchDelete(ids);
    }

    @Override
    public PageInfo<ChatMemory> pageMemories(PageMemoryReq pageMemoryReq, User user) {
        ChatMemoryFilter chatMemoryFilter = pageMemoryReq.getChatMemoryFilter();
        chatMemoryFilter.setSort(pageMemoryReq.getSort());
        chatMemoryFilter.setOrderCondition(pageMemoryReq.getOrderCondition());
        // backend-fix-plan B3-2：按 agent 可见性过滤——superAdmin 全量，其余仅见 VIEWER 语义
        // 可见 agent（openToAll/createdBy/viewers/viewOrgs）的记忆；可见集为空直接回空页
        if (user == null || !user.isSuperAdmin()) {
            List<Integer> visibleAgentIds = agentService.getAgents(user, null).stream()
                    .map(com.tencent.supersonic.chat.server.agent.Agent::getId)
                    .collect(Collectors.toList());
            if (CollectionUtils.isEmpty(visibleAgentIds)) {
                return new PageInfo<>(new ArrayList<>());
            }
            chatMemoryFilter.setAgentIds(visibleAgentIds);
        }
        return PageHelper.startPage(pageMemoryReq.getCurrent(), pageMemoryReq.getPageSize())
                .doSelectPageInfo(() -> getMemories(pageMemoryReq.getChatMemoryFilter()));
    }

    @Override
    public ChatMemory getMemoryById(Long id) {
        ChatMemoryDO chatMemoryDO = chatMemoryRepository.getMemory(id);
        return chatMemoryDO == null ? null : getMemory(chatMemoryDO);
    }

    @Override
    public List<ChatMemory> getMemories(ChatMemoryFilter chatMemoryFilter) {
        QueryWrapper<ChatMemoryDO> queryWrapper = new QueryWrapper<>();
        if (chatMemoryFilter.getAgentId() != null) {
            queryWrapper.lambda().eq(ChatMemoryDO::getAgentId, chatMemoryFilter.getAgentId());
        }
        if (!CollectionUtils.isEmpty(chatMemoryFilter.getAgentIds())) {
            queryWrapper.lambda().in(ChatMemoryDO::getAgentId, chatMemoryFilter.getAgentIds());
        }
        if (chatMemoryFilter.getQueryId() != null) {
            queryWrapper.lambda().eq(ChatMemoryDO::getQueryId, chatMemoryFilter.getQueryId());
        }
        if (StringUtils.isNotBlank(chatMemoryFilter.getQuestion())) {
            queryWrapper.lambda().like(ChatMemoryDO::getQuestion, chatMemoryFilter.getQuestion());
        }
        if (StringUtils.isNotBlank(chatMemoryFilter.getExactQuestion())) {
            queryWrapper.lambda().eq(ChatMemoryDO::getQuestion,
                    chatMemoryFilter.getExactQuestion());
        }
        if (!CollectionUtils.isEmpty(chatMemoryFilter.getQuestions())) {
            queryWrapper.lambda().in(ChatMemoryDO::getQuestion, chatMemoryFilter.getQuestions());
        }
        if (chatMemoryFilter.getStatus() != null) {
            queryWrapper.lambda().eq(ChatMemoryDO::getStatus, chatMemoryFilter.getStatus());
        }
        if (chatMemoryFilter.getHumanReviewRet() != null) {
            queryWrapper.lambda().eq(ChatMemoryDO::getHumanReviewRet,
                    chatMemoryFilter.getHumanReviewRet());
        }
        if (chatMemoryFilter.getLlmReviewRet() != null) {
            queryWrapper.lambda().eq(ChatMemoryDO::getLlmReviewRet,
                    chatMemoryFilter.getLlmReviewRet());
        }
        if (Boolean.TRUE.equals(chatMemoryFilter.getUnreviewedOnly())) {
            queryWrapper.lambda().isNull(ChatMemoryDO::getLlmReviewRet)
                    .isNull(ChatMemoryDO::getHumanReviewRet);
        }
        if (chatMemoryFilter.getCreatedBefore() != null) {
            queryWrapper.lambda().le(ChatMemoryDO::getCreatedAt,
                    chatMemoryFilter.getCreatedBefore());
        }
        if (StringUtils.isBlank(chatMemoryFilter.getOrderCondition())) {
            queryWrapper.orderByDesc("id");
        } else {
            queryWrapper.orderBy(true, chatMemoryFilter.isAsc(),
                    chatMemoryFilter.getOrderCondition());
        }
        if (chatMemoryFilter.getLimit() != null && chatMemoryFilter.getLimit() > 0) {
            queryWrapper.last("LIMIT " + chatMemoryFilter.getLimit());
        }
        List<ChatMemoryDO> chatMemoryDOS = chatMemoryRepository.getMemories(queryWrapper);
        return chatMemoryDOS.stream().map(this::getMemory).collect(Collectors.toList());
    }

    @Override
    public MemoryStatusCountResp getStatusCounts(Integer agentId, User user) {
        if (agentId == null) {
            throw new InvalidArgumentException("agentId is required");
        }
        // 与 pageMemories 保持一致的 B3-2 助理可见性隔离：非超管不可探测无权限私有助理的记忆统计
        if (user == null || !user.isSuperAdmin()) {
            boolean visible = agentService.getAgents(user, null).stream()
                    .anyMatch(agent -> Objects.equals(agent.getId(), agentId));
            if (!visible) {
                return MemoryStatusCountResp.builder()
                        .total(0).pending(0).enabled(0).disabled(0).build();
            }
        }
        QueryWrapper<ChatMemoryDO> queryWrapper = new QueryWrapper<ChatMemoryDO>()
                .select("status")
                .eq("agent_id", agentId);
        List<ChatMemoryDO> rows = chatMemoryMapper.selectList(queryWrapper);
        long pending = 0;
        long enabled = 0;
        long disabled = 0;
        if (!CollectionUtils.isEmpty(rows)) {
            for (ChatMemoryDO row : rows) {
                if (row == null || row.getStatus() == null) {
                    continue;
                }
                String st = row.getStatus().trim();
                if (MemoryStatus.PENDING.toString().equalsIgnoreCase(st)) {
                    pending++;
                } else if (MemoryStatus.ENABLED.toString().equalsIgnoreCase(st)) {
                    enabled++;
                } else if (MemoryStatus.DISABLED.toString().equalsIgnoreCase(st)) {
                    disabled++;
                }
            }
        }
        long total = CollectionUtils.isEmpty(rows) ? 0 : rows.size();
        return MemoryStatusCountResp.builder()
                .total(total)
                .pending(pending)
                .enabled(enabled)
                .disabled(disabled)
                .build();
    }

    @Override
    public int batchUpdateStatus(ChatMemoryBatchStatusReq req, User user) {
        if (req == null || CollectionUtils.isEmpty(req.getIds()) || req.getStatus() == null) {
            throw new InvalidArgumentException("ids and status are required");
        }
        int updated = 0;
        List<Long> distinctIds = req.getIds().stream()
                .filter(Objects::nonNull)
                .distinct()
                .collect(Collectors.toList());
        for (Long id : distinctIds) {
            ChatMemoryDO existing = chatMemoryRepository.getMemory(id);
            if (existing == null) {
                continue;
            }
            ChatMemoryUpdateReq updateReq = ChatMemoryUpdateReq.builder()
                    .id(id)
                    .status(req.getStatus())
                    .build();
            updateMemory(updateReq, user);
            updated++;
        }
        return updated;
    }

    public void enableMemory(ChatMemoryDO memory) {
        memory.setStatus(MemoryStatus.ENABLED.toString());
        exemplarService.storeExemplar(embeddingConfig.getMemoryCollectionName(memory.getAgentId()),
                Text2SQLExemplar.builder().question(memory.getQuestion())
                        .sideInfo(memory.getSideInfo()).dbSchema(memory.getDbSchema())
                        .sql(memory.getS2sql()).build());
    }

    public void disableMemory(ChatMemoryDO memory) {
        memory.setStatus(MemoryStatus.DISABLED.toString());
        exemplarService.removeExemplar(embeddingConfig.getMemoryCollectionName(memory.getAgentId()),
                Text2SQLExemplar.builder().question(memory.getQuestion())
                        .sideInfo(memory.getSideInfo()).dbSchema(memory.getDbSchema())
                        .sql(memory.getS2sql()).build());
    }

    private ChatMemoryDO getMemoryDO(ChatMemory memory) {
        ChatMemoryDO memoryDO = new ChatMemoryDO();
        BeanUtils.copyProperties(memory, memoryDO);
        memoryDO.setStatus(memory.getStatus().toString().trim());
        if (Objects.nonNull(memory.getHumanReviewRet())) {
            memoryDO.setHumanReviewRet(memory.getHumanReviewRet().toString().trim());
        }
        if (Objects.nonNull(memory.getLlmReviewRet())) {
            memoryDO.setLlmReviewRet(memory.getLlmReviewRet().toString().trim());
        }

        return memoryDO;
    }

    private ChatMemory getMemory(ChatMemoryDO memoryDO) {
        ChatMemory memory = new ChatMemory();
        BeanUtils.copyProperties(memoryDO, memory);
        memory.setStatus(MemoryStatus.valueOf(memoryDO.getStatus().trim()));
        if (Objects.nonNull(memoryDO.getHumanReviewRet())) {
            memory.setHumanReviewRet(
                    MemoryReviewResult.valueOf(memoryDO.getHumanReviewRet().trim()));
        }
        if (Objects.nonNull(memoryDO.getLlmReviewRet())) {
            memory.setLlmReviewRet(MemoryReviewResult.valueOf(memoryDO.getLlmReviewRet().trim()));
        }
        return memory;
    }

    @Override
    public void run(String... args) { // 优化，启动时检查，向量数据，将记忆放到向量数据库
        loadSysExemplars();
    }

    public void loadSysExemplars() {
        try {
            List<ChatMemory> memories = this
                    .getMemories(ChatMemoryFilter.builder().status(MemoryStatus.ENABLED).build());
            for (ChatMemory memory : memories) {
                exemplarService.storeExemplar(
                        embeddingConfig.getMemoryCollectionName(memory.getAgentId()),
                        Text2SQLExemplar.builder().question(memory.getQuestion())
                                .sideInfo(memory.getSideInfo()).dbSchema(memory.getDbSchema())
                                .sql(memory.getS2sql()).build());
            }

        } catch (Exception e) {
            log.error("Failed to load system exemplars", e);
        }
    }
}
