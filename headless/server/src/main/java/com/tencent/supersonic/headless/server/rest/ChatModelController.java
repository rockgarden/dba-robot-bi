package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.ChatModelParameters;
import com.tencent.supersonic.common.pojo.Parameter;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.AppModule;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.service.ChatModelService;
import com.tencent.supersonic.common.util.ChatAppManager;
import com.tencent.supersonic.headless.server.utils.ModelConfigHelper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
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

    /** backend-fix-plan B1-1:测试连接需登录,且拒收密钥占位符(占位符只能沿库内值,
     * 不存在"用占位符直连"场景);连接测试不接受对象沿用语义。 */
    @PostMapping("/testConnection")
    public boolean testConnection(@RequestBody ChatModelConfig modelConfig,
            HttpServletRequest httpServletRequest, HttpServletResponse httpServletResponse) {
        User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
        UserHolder.requireRealUser(user);
        if (modelConfig != null && (ChatModelConfig.API_KEY_MASK.equals(modelConfig.getApiKey())
                || ChatModelConfig.API_KEY_MASK.equals(modelConfig.getSecretKey()))) {
            throw new InvalidArgumentException(
                    "测试连接不能使用密钥占位符 " + ChatModelConfig.API_KEY_MASK);
        }
        return ModelConfigHelper.testConnection(modelConfig);
    }
}
