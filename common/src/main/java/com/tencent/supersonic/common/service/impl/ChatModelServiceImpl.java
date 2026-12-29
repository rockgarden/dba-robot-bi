package com.tencent.supersonic.common.service.impl;


import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.langchain4j.provider.DifyModelFactory;
import com.tencent.supersonic.common.langchain4j.provider.OllamaModelFactory;
import com.tencent.supersonic.common.langchain4j.provider.OpenAiModelFactory;
import com.tencent.supersonic.common.persistence.dataobject.ChatModelDO;
import com.tencent.supersonic.common.persistence.mapper.ChatModelMapper;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.ChatModelJsonSaveReq;
import com.tencent.supersonic.common.pojo.exception.AccessException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.service.ChatModelService;
import com.tencent.supersonic.common.util.JsonUtil;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Slf4j
@Service
public class ChatModelServiceImpl extends ServiceImpl<ChatModelMapper, ChatModelDO>
        implements ChatModelService {
    private static final Set<String> SUPPORTED_PROVIDERS = Set.of(OpenAiModelFactory.PROVIDER,
            OllamaModelFactory.PROVIDER, DifyModelFactory.PROVIDER);
    // H2 schema 中 name/description 列长度较小，按最小公共长度校验，避免落库时被截断。
    private static final int MAX_NAME_LENGTH = 100;
    private static final int MAX_DESCRIPTION_LENGTH = 500;

    @Override
    public List<ChatModel> getChatModels(User user) {
        return list().stream().map(this::convert).filter(chatModel -> {
            if (chatModel.isPublic() || user.isSuperAdmin()
                    || chatModel.getCreatedBy().equals(user.getName())
                    || chatModel.getViewers().contains(user.getName())) {
                return true;
            }
            return false;
        }).peek(this::maskSecrets).sorted(Comparator.comparingLong(ChatModel::getId))
                .collect(Collectors.toList());
    }

    @Override
    public ChatModel getChatModel(Integer id) {
        if (id == null) {
            return null;
        }
        return convert(getById(id));
    }

    @Override
    public ChatModel createChatModel(ChatModel chatModel, User user) {
        requireLogin(user);
        rejectSecretPlaceholderOnCreate(chatModel);
        ChatModelDO chatModelDO = convert(chatModel);
        chatModelDO.setCreatedBy(user.getName());
        chatModelDO.setCreatedAt(new Date());
        chatModelDO.setUpdatedBy(user.getName());
        chatModelDO.setUpdatedAt(chatModelDO.getCreatedAt());
        chatModelDO.setIsOpen(chatModel.getIsOpen());
        if (StringUtils.isBlank(chatModel.getAdmin())) {
            chatModelDO.setAdmin(user.getName());
        }
        if (!chatModel.getViewers().isEmpty()) {
            chatModelDO.setViewer(JsonUtil.toString(chatModel.getViewers()));
        }
        save(chatModelDO);
        chatModel.setId(chatModelDO.getId());
        return chatModel;
    }

    /** backend-fix-plan B1-1(审计 #1):先做对象级管理员校验,再沿用密钥;响应体必须脱敏——
     * 沿用会把库内真实 apiKey/secretKey 合入入参对象,直接返回即成回显通道。 */
    @Override
    public ChatModel updateChatModel(ChatModel chatModel, User user) {
        requireLogin(user);
        ChatModelDO existingDO = chatModel.getId() == null ? null : getById(chatModel.getId());
        if (existingDO == null) {
            throw new InvalidArgumentException("待更新的模型连接不存在");
        }
        if (!checkAdminPermission(user, existingDO)) {
            throw new InvalidPermissionException("没有权限修改该大模型连接");
        }
        inheritSecretKeysFromExisting(chatModel, existingDO);
        ChatModelDO chatModelDO = convert(chatModel);
        if (chatModel.getConfig() == null) {
            // config 未随请求提供 → 沿用库内既有配置。convert 会把 null 序列化成空串,
            // 空串绕过 MyBatis-Plus NOT_NULL 更新策略,PUT 不带 config 会整段抹掉库内
            // LLM 配置(2026-12-28 真机验收发现的数据丢失缺陷)。
            chatModelDO.setConfig(existingDO.getConfig());
        }
        chatModelDO.setUpdatedBy(user.getName());
        chatModelDO.setUpdatedAt(new Date());
        chatModelDO.setIsOpen(chatModel.getIsOpen());
        if (StringUtils.isBlank(chatModel.getAdmin())) {
            chatModel.setAdmin(user.getName());
        }
        if (!chatModel.getViewers().isEmpty()) {
            chatModelDO.setViewer(JsonUtil.toString(chatModel.getViewers()));
        }
        updateById(chatModelDO);
        maskSecrets(chatModel);
        return chatModel;
    }

    @Override
    public void deleteChatModel(Integer id, User user) {
        requireLogin(user);
        ChatModel chatModel = getChatModel(id);
        if (chatModel == null) {
            throw new InvalidArgumentException("待删除的大模型连接不存在");
        }
        if (!checkAdminPermission(user, chatModel)) {
            throw new InvalidPermissionException("没有权限删除该大模型");
        }

        removeById(id);
    }

    private ChatModel convert(ChatModelDO chatModelDO) {
        if (chatModelDO == null) {
            return null;
        }
        ChatModel chatModel = new ChatModel();
        BeanUtils.copyProperties(chatModelDO, chatModel);
        chatModel.setConfig(JsonUtil.toObject(chatModelDO.getConfig(), ChatModelConfig.class));
        chatModel.setViewers(JsonUtil.toList(chatModelDO.getViewer(), String.class));
        return chatModel;
    }

    private ChatModelDO convert(ChatModel chatModel) {
        if (chatModel == null) {
            return null;
        }
        ChatModelDO chatModelDO = new ChatModelDO();
        BeanUtils.copyProperties(chatModel, chatModelDO);
        chatModelDO.setConfig(JsonUtil.toString(chatModel.getConfig()));
        return chatModelDO;
    }

    private boolean checkAdminPermission(User user, ChatModel chatModel) {
        if (user == null || chatModel == null) {
            return false;
        }
        String admin = chatModel.getAdmin();
        if (user.isSuperAdmin()) {
            return true;
        }
        return admin != null && admin.equals(user.getName())
                || StringUtils.equals(chatModel.getCreatedBy(), user.getName());
    }

    private boolean checkAdminPermission(User user, ChatModelDO chatModelDO) {
        if (user == null || chatModelDO == null) {
            return false;
        }
        if (user.isSuperAdmin()) {
            return true;
        }
        return StringUtils.equals(chatModelDO.getAdmin(), user.getName())
                || StringUtils.equals(chatModelDO.getCreatedBy(), user.getName());
    }

    @Override
    public List<ChatModel> getChatModelJsonConfig(User user) {
        requireLogin(user);
        return list().stream().filter(item -> checkAdminPermission(user, item))
                .sorted(Comparator.comparing(ChatModelDO::getId)).map(this::convert)
                .peek(this::maskSecrets).collect(Collectors.toList());
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public List<ChatModel> saveChatModelJsonConfig(ChatModelJsonSaveReq req, User user) {
        requireLogin(user);
        if (req == null || req.getModels() == null) {
            throw new InvalidArgumentException("模型配置 JSON 必须是一个连接数组");
        }

        List<ChatModelDO> allRecords = list();
        Map<Integer, ChatModelDO> existingById = new HashMap<>();
        for (ChatModelDO record : allRecords) {
            existingById.put(record.getId(), record);
        }

        List<Integer> deleteIds = req.getDeleteIds() == null ? new ArrayList<>()
                : req.getDeleteIds();
        Set<Integer> deleteIdSet = new LinkedHashSet<>();
        for (Integer deleteId : deleteIds) {
            if (deleteId == null || deleteId <= 0 || !deleteIdSet.add(deleteId)) {
                throw new InvalidArgumentException("待删除的连接 ID 不合法或存在重复");
            }
            ChatModelDO target = existingById.get(deleteId);
            if (target == null) {
                throw new InvalidArgumentException("待删除的连接不存在，请重新读取配置");
            }
            if (!checkAdminPermission(user, target)) {
                throw new InvalidPermissionException("没有权限删除该模型连接");
            }
        }

        Set<Integer> inputIds = new HashSet<>();
        List<UpdateOperation> updates = new ArrayList<>();
        List<ChatModelDO> inserts = new ArrayList<>();
        Date now = new Date();
        for (int i = 0; i < req.getModels().size(); i++) {
            ChatModel input = req.getModels().get(i);
            String prefix = "第 " + (i + 1) + " 个连接：";
            ValidatedConnection validated = validateConnection(prefix, input);
            ChatModelConfig inputConfig = validated.config;
            ChatModelDO target = null;
            if (input.getId() != null) {
                int id = input.getId();
                if (id <= 0 || !inputIds.add(id)) {
                    throw new InvalidArgumentException(prefix + "id 不合法或在配置中重复出现");
                }
                target = existingById.get(id);
                if (target == null) {
                    throw new InvalidArgumentException(prefix + "id=" + id + " 不存在，请重新读取配置");
                }
                if (!checkAdminPermission(user, target)) {
                    throw new InvalidPermissionException(prefix + "没有权限修改该模型连接");
                }
                ChatModelConfig existingConfig =
                        JsonUtil.toObject(target.getConfig(), ChatModelConfig.class);
                if (existingConfig != null) {
                    inheritSecretKeys(inputConfig, existingConfig);
                }
            } else if (ChatModelConfig.API_KEY_MASK.equals(inputConfig.getApiKey())) {
                throw new InvalidArgumentException(
                        prefix + "新增连接不能使用 API Key 占位符 " + ChatModelConfig.API_KEY_MASK);
            }

            String configJson = JsonUtil.toString(inputConfig);
            if (target == null) {
                ChatModelDO insert = new ChatModelDO();
                insert.setName(validated.name);
                insert.setDescription(validated.description);
                insert.setConfig(configJson);
                insert.setCreatedAt(now);
                insert.setCreatedBy(user.getName());
                insert.setUpdatedAt(now);
                insert.setUpdatedBy(user.getName());
                insert.setAdmin(user.getName());
                insert.setViewer("[]");
                insert.setIsOpen(0);
                inserts.add(insert);
            } else {
                updates.add(new UpdateOperation(target.getId(), validated.name,
                        validated.description, configJson));
            }
        }

        for (Integer inputId : inputIds) {
            if (deleteIdSet.contains(inputId)) {
                throw new InvalidArgumentException(
                        "连接 id=" + inputId + " 不能同时出现在保存列表和删除列表中");
            }
        }

        for (UpdateOperation operation : updates) {
            UpdateWrapper<ChatModelDO> wrapper = new UpdateWrapper<ChatModelDO>()
                    .eq("id", operation.id).set("name", operation.name)
                    .set("description", operation.description)
                    .set("config", operation.configJson).set("updated_at", now)
                    .set("updated_by", user.getName());
            if (!update(wrapper)) {
                throw new InvalidArgumentException(
                        "连接 id=" + operation.id + " 保存失败，可能已被其他操作修改，请重新读取配置");
            }
        }
        for (ChatModelDO insert : inserts) {
            if (!save(insert)) {
                throw new InvalidArgumentException("新增连接保存失败，请重试");
            }
        }
        if (!deleteIdSet.isEmpty()
                && !remove(new QueryWrapper<ChatModelDO>().in("id", deleteIdSet))) {
            throw new InvalidArgumentException("删除连接失败，请重新读取配置后重试");
        }
        return getChatModelJsonConfig(user);
    }

    private void requireLogin(User user) {
        // backend-fix-plan B1 总原则 3:visit 用户是 findUser 无 token 的兜底,必须与 null 同拦(401)
        if (user == null || user.isVisitUser()) {
            throw new AccessException("请先登录后再维护模型配置");
        }
    }

    /** 对外读路径统一脱敏出口(切片 p2-fix-secrets-masking):apiKey+secretKey → 占位符。 */
    private void maskSecrets(ChatModel chatModel) {
        if (chatModel.getConfig() != null) {
            chatModel.getConfig().maskSecrets();
        }
    }

    private void rejectSecretPlaceholderOnCreate(ChatModel chatModel) {
        ChatModelConfig config = chatModel.getConfig();
        if (config != null && (ChatModelConfig.API_KEY_MASK.equals(config.getApiKey())
                || ChatModelConfig.API_KEY_MASK.equals(config.getSecretKey()))) {
            throw new InvalidArgumentException(
                    "新增连接不能使用密钥占位符 " + ChatModelConfig.API_KEY_MASK);
        }
    }

    /** 单条写路径(PUT /model)的密钥沿用(切片 p2-fix-secrets-masking §2.2;B1-1 改收既有 DO,
     * 权限校验已在 updateChatModel 前置):apiKey/secretKey 为 null/blank/占位符时保留库内
     * 既有值,防止把 "******" 字面写库。 */
    private void inheritSecretKeysFromExisting(ChatModel chatModel, ChatModelDO existingDO) {
        if (chatModel.getConfig() == null || existingDO == null) {
            return;
        }
        ChatModelConfig existingConfig =
                JsonUtil.toObject(existingDO.getConfig(), ChatModelConfig.class);
        if (existingConfig == null) {
            return;
        }
        inheritSecretKeys(chatModel.getConfig(), existingConfig);
    }

    /** 密钥沿用合并:输入 null/blank/占位符 → 既有值,其余保留输入。
     * 单条写路径与 JSON 批量路径共用,避免双实现漂移。
     * B1-1 同源守卫:沿用真钥前校验 BaseUrl 与旧记录同源(对齐 ChatModelDebugController),
     * 跨域改址 + 占位符沿用 → 拒绝,防止把旧密钥带到新目标。 */
    private void inheritSecretKeys(ChatModelConfig input, ChatModelConfig existing) {
        if (isSecretPlaceholder(input.getApiKey())) {
            if (StringUtils.isNotBlank(existing.getApiKey())) {
                requireSameOriginForInherit(existing, input, "API Key");
            }
            input.setApiKey(existing.getApiKey());
        }
        if (isSecretPlaceholder(input.getSecretKey())) {
            if (StringUtils.isNotBlank(existing.getSecretKey())) {
                requireSameOriginForInherit(existing, input, "secretKey");
            }
            input.setSecretKey(existing.getSecretKey());
        }
    }

    private static void requireSameOriginForInherit(ChatModelConfig existing,
            ChatModelConfig input, String label) {
        String oldUrl = existing.getBaseUrl();
        String newUrl = input.getBaseUrl();
        // 任一侧 BaseUrl 为空则无从比较,维持旧行为(调试路径的更严校验不受影响)
        if (StringUtils.isBlank(oldUrl) || StringUtils.isBlank(newUrl)) {
            return;
        }
        if (!ChatModelConfig.hasSameOrigin(oldUrl, newUrl)) {
            throw new InvalidArgumentException("修改 BaseUrl 后不能沿用原 " + label
                    + " 占位符，请重新填写目标服务的 " + label + " 或清空");
        }
    }

    private static boolean isSecretPlaceholder(String value) {
        return value == null || value.trim().isEmpty()
                || ChatModelConfig.API_KEY_MASK.equals(value);
    }

    private ValidatedConnection validateConnection(String prefix, ChatModel input) {
        if (input == null) {
            throw new InvalidArgumentException(prefix + "配置项不能为空");
        }
        if (input.getId() != null && input.getId() <= 0) {
            throw new InvalidArgumentException(prefix + "id 必须是正整数");
        }
        if (StringUtils.isBlank(input.getName())) {
            throw new InvalidArgumentException(prefix + "name 不能为空");
        }
        String name = input.getName().trim();
        if (name.length() > MAX_NAME_LENGTH) {
            throw new InvalidArgumentException(
                    prefix + "name 长度不能超过 " + MAX_NAME_LENGTH + " 个字符");
        }
        String description = input.getDescription();
        if (description != null && description.length() > MAX_DESCRIPTION_LENGTH) {
            throw new InvalidArgumentException(
                    prefix + "description 长度不能超过 " + MAX_DESCRIPTION_LENGTH + " 个字符");
        }
        ChatModelConfig config = input.getConfig();
        if (config == null) {
            throw new InvalidArgumentException(prefix + "config 不能为空");
        }
        if (StringUtils.isBlank(config.getProvider())
                || !SUPPORTED_PROVIDERS.contains(config.getProvider())) {
            throw new InvalidArgumentException(prefix + "config.provider 不受支持，可选值："
                    + String.join("、", SUPPORTED_PROVIDERS));
        }
        if (StringUtils.isBlank(config.getBaseUrl())) {
            throw new InvalidArgumentException(prefix + "config.baseUrl 不能为空");
        }
        if (StringUtils.isBlank(config.getModelName())) {
            throw new InvalidArgumentException(prefix + "config.modelName 不能为空");
        }
        config.setProvider(config.getProvider().trim());
        config.setBaseUrl(config.getBaseUrl().trim());
        config.setModelName(config.getModelName().trim());
        if (config.getTemperature() == null) {
            throw new InvalidArgumentException(prefix + "config.temperature 不能为 null");
        }
        if (!Double.isFinite(config.getTemperature()) || config.getTemperature() < 0
                || config.getTemperature() > 2) {
            throw new InvalidArgumentException(prefix + "config.temperature 必须在 0 到 2 之间");
        }
        if (config.getTopP() != null
                && (!Double.isFinite(config.getTopP()) || config.getTopP() < 0
                        || config.getTopP() > 1)) {
            throw new InvalidArgumentException(prefix + "config.topP 必须在 0 到 1 之间");
        }
        if (config.getTimeOut() == null) {
            throw new InvalidArgumentException(prefix + "config.timeOut 不能为 null");
        }
        if (config.getTimeOut() <= 0) {
            throw new InvalidArgumentException(prefix + "config.timeOut 必须是正整数");
        }
        if (config.getMaxRetries() == null) {
            throw new InvalidArgumentException(prefix + "config.maxRetries 不能为 null");
        }
        if (config.getMaxRetries() < 0) {
            throw new InvalidArgumentException(prefix + "config.maxRetries 不能为负数");
        }
        if (config.getLogRequests() == null || config.getLogResponses() == null
                || config.getEnableSearch() == null || config.getJsonFormat() == null
                || config.getEnableThinking() == null) {
            throw new InvalidArgumentException(prefix + "config 的布尔开关字段不能为 null");
        }
        if (Boolean.TRUE.equals(config.getJsonFormat())
                && StringUtils.isBlank(config.getJsonFormatType())) {
            throw new InvalidArgumentException(
                    prefix + "config.jsonFormatType 在开启 jsonFormat 时不能为空");
        }
        return new ValidatedConnection(name, description, config);
    }

    private record ValidatedConnection(String name, String description, ChatModelConfig config) {
    }

    private record UpdateOperation(Integer id, String name, String description,
            String configJson) {
    }
}
