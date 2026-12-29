package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.ChatModelParameters;
import com.tencent.supersonic.common.pojo.Parameter;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.AppModule;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import com.tencent.supersonic.common.service.ChatModelService;
import com.tencent.supersonic.common.util.ChatAppManager;
import com.tencent.supersonic.headless.server.utils.ModelConfigHelper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping({"/api/chat/model", "/openapi/chat/model"})
public class ChatModelController {
    @Autowired
    private ChatModelService chatModelService;

    @PostMapping
    public ChatModel createModel(@RequestBody ChatModel model,
            HttpServletRequest httpServletRequest, HttpServletResponse httpServletResponse) {
        User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
        return chatModelService.createChatModel(model, user);
    }

    @PutMapping
    public ChatModel updateModel(@RequestBody ChatModel model,
            HttpServletRequest httpServletRequest, HttpServletResponse httpServletResponse) {
        User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
        return chatModelService.updateChatModel(model, user);
    }

    @DeleteMapping("/{id}")
    public boolean deleteModel(@PathVariable("id") Integer id,
            HttpServletRequest httpServletRequest, HttpServletResponse httpServletResponse) {
        User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
        chatModelService.deleteChatModel(id, user);
        return true;
    }

    @RequestMapping("/getModelList")
    public List<ChatModel> getModelList(HttpServletRequest httpServletRequest,
            HttpServletResponse httpServletResponse) {
        User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
        return chatModelService.getChatModels(user);
    }

    @RequestMapping("/getModelAppList")
    public Map<String, Map<String, Object>> getChatAppList() {
        Map<String, Map<String, Object>> apps = new LinkedHashMap<>();
        ChatAppManager.getAllApps(AppModule.CHAT).forEach((key, app) -> {
            Map<String, Object> values = new LinkedHashMap<>();
            if (app.getName() != null) {
                values.put("name", app.getName());
            }
            if (app.getDescription() != null) {
                values.put("description", app.getDescription());
            }
            if (app.getPrompt() != null) {
                values.put("prompt", app.getPrompt());
            }
            values.put("enable", app.isEnable());
            if (app.getIntercept() != null) {
                values.put("intercept", app.getIntercept());
            }
            if (app.getChatModelId() != null) {
                values.put("chatModelId", app.getChatModelId());
            }
            apps.put(key, values);
        });
        return apps;
    }

    @RequestMapping("/getModelParameters")
    public List<Parameter> getModelParameters() {
        return ChatModelParameters.getParameters();
    }

    /** 测试连接:要求真实登录用户。新建或未传 modelId 时拒收密钥占位符;
     * 编辑态传入 modelId 时校验该模型的管理员权限与同源 BaseUrl 守卫后在内存副本中安全沿用库内密钥。 */
    @PostMapping("/testConnection")
    public boolean testConnection(@RequestBody ChatModelConfig modelConfig,
            @RequestParam(value = "modelId", required = false) Integer modelId,
            HttpServletRequest httpServletRequest, HttpServletResponse httpServletResponse) {
        User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
        UserHolder.requireRealUser(user);
        ChatModelConfig resolvedConfig = resolveTestConfig(modelConfig, modelId, user);
        return ModelConfigHelper.testConnection(resolvedConfig);
    }

    ChatModelConfig resolveTestConfig(ChatModelConfig modelConfig, Integer modelId, User user) {
        if (modelConfig == null) {
            throw new InvalidArgumentException("模型配置不能为空");
        }
        ChatModelConfig resolvedConfig = new ChatModelConfig();
        BeanUtils.copyProperties(modelConfig, resolvedConfig);
        if (modelId == null) {
            if (ChatModelConfig.API_KEY_MASK.equals(resolvedConfig.getApiKey())
                    || ChatModelConfig.API_KEY_MASK.equals(resolvedConfig.getSecretKey())) {
                throw new InvalidArgumentException(
                        "测试连接不能使用密钥占位符 " + ChatModelConfig.API_KEY_MASK);
            }
            return resolvedConfig;
        }
        ChatModel saved = chatModelService.getChatModel(modelId);
        if (saved == null) {
            throw new InvalidArgumentException("待测试的模型连接不存在");
        }
        boolean isAdmin = user.isSuperAdmin()
                || StringUtils.equals(saved.getAdmin(), user.getName())
                || StringUtils.equals(saved.getCreatedBy(), user.getName());
        if (!isAdmin) {
            throw new InvalidPermissionException("没有权限测试该大模型连接");
        }
        ChatModelConfig savedConfig = saved.getConfig();
        boolean inheritApiKey = StringUtils.isBlank(resolvedConfig.getApiKey())
                || ChatModelConfig.API_KEY_MASK.equals(resolvedConfig.getApiKey());
        if (inheritApiKey && savedConfig != null && StringUtils.isNotBlank(savedConfig.getApiKey())) {
            if (StringUtils.isNotBlank(savedConfig.getBaseUrl())
                    && StringUtils.isNotBlank(resolvedConfig.getBaseUrl())
                    && !ChatModelConfig.hasSameOrigin(savedConfig.getBaseUrl(),
                            resolvedConfig.getBaseUrl())) {
                throw new InvalidArgumentException(
                        "修改 BaseUrl 后不能沿用原 API Key，请重新填写目标服务的 API Key");
            }
            resolvedConfig.setApiKey(savedConfig.getApiKey());
        }
        boolean inheritSecretKey = StringUtils.isBlank(resolvedConfig.getSecretKey())
                || ChatModelConfig.API_KEY_MASK.equals(resolvedConfig.getSecretKey());
        if (inheritSecretKey && savedConfig != null
                && StringUtils.isNotBlank(savedConfig.getSecretKey())) {
            if (StringUtils.isNotBlank(savedConfig.getBaseUrl())
                    && StringUtils.isNotBlank(resolvedConfig.getBaseUrl())
                    && !ChatModelConfig.hasSameOrigin(savedConfig.getBaseUrl(),
                            resolvedConfig.getBaseUrl())) {
                throw new InvalidArgumentException(
                        "修改 BaseUrl 后不能沿用原 secretKey，请重新填写目标服务的 secretKey");
            }
            resolvedConfig.setSecretKey(savedConfig.getSecretKey());
        }
        return resolvedConfig;
    }
}
