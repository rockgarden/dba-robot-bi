package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.ChatModelDebugReq;
import com.tencent.supersonic.common.pojo.ChatModelDebugResp;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import com.tencent.supersonic.common.service.ChatModelService;
import com.tencent.supersonic.headless.server.utils.ModelConfigHelper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.Locale;
import java.util.Objects;

/**
 * 「模型配置」连接调试专用接口。
 *
 * <p>仅挂载在需要登录鉴权的 {@code /api/chat/model} 路径下，绝不暴露到 {@code /openapi}；
 * 并严格区分“查看者调试已保存连接”与“管理员调试草稿配置”，防止已保存 API Key 被越权外带到任意地址。
 */
@RestController
@RequestMapping("/api/chat/model")
public class ChatModelDebugController {

    private final ChatModelService chatModelService;

    @Autowired
    public ChatModelDebugController(ChatModelService chatModelService) {
        this.chatModelService = chatModelService;
    }

    @PostMapping("/debugConnection")
    public ChatModelDebugResp debugConnection(@RequestBody ChatModelDebugReq req,
            HttpServletRequest httpServletRequest, HttpServletResponse httpServletResponse) {
        User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
        ChatModelConfig resolvedConfig = resolveDebugConfig(req, user);
        return ModelConfigHelper.debugConnection(
                resolvedConfig, req.getPrompt(), req.getTimeoutSeconds());
    }

    ChatModelConfig resolveDebugConfig(ChatModelDebugReq req, User user) {
        if (user == null) {
            throw new InvalidPermissionException("请先登录后再调试模型连接");
        }
        if (req == null) {
            throw new InvalidArgumentException("调试请求不能为空");
        }

        ChatModel saved = null;
        if (req.getModelId() != null) {
            saved = chatModelService.getChatModels(user).stream()
                    .filter(item -> req.getModelId().equals(item.getId()))
                    .findFirst()
                    .orElse(null);
            if (saved == null) {
                throw new InvalidPermissionException("未找到该模型连接或无权访问");
            }
            // getChatModels 已对外脱敏(切片 p2-fix-secrets-masking):可见性判定走列表趟,
            // 密钥沿用需要原始 config,通过可见性校验后按 id 直取内部值(不新增暴露面)。
            saved = chatModelService.getChatModel(req.getModelId());
            if (saved == null) {
                throw new InvalidPermissionException("未找到该模型连接或无权访问");
            }
        }

        if (req.getConfig() == null) {
            if (saved == null || saved.getConfig() == null) {
                throw new InvalidArgumentException("模型配置不能为空");
            }
            return saved.getConfig();
        }

        ChatModelConfig resolvedConfig = new ChatModelConfig();
        BeanUtils.copyProperties(req.getConfig(), resolvedConfig);

        if (saved != null) {
            if (!hasAdminPermission(user, saved)) {
                throw new InvalidPermissionException("没有权限修改或调试该模型连接的草稿配置");
            }
            ChatModelConfig savedConfig = saved.getConfig();
            boolean shouldInheritApiKey = resolvedConfig.getApiKey() == null
                    || ChatModelConfig.API_KEY_MASK.equals(resolvedConfig.getApiKey());
            if (shouldInheritApiKey && savedConfig != null
                    && StringUtils.isNotBlank(savedConfig.getApiKey())) {
                if (!hasSameOrigin(savedConfig.getBaseUrl(), resolvedConfig.getBaseUrl())) {
                    throw new InvalidArgumentException(
                            "修改 BaseUrl 后不能沿用原 API Key 占位符，请重新填写目标服务的 API Key 或清空");
                }
                resolvedConfig.setApiKey(savedConfig.getApiKey());
            }
            // secretKey 与 apiKey 同语义(切片 p2-fix-secrets-masking 签字点 2)
            boolean shouldInheritSecretKey = resolvedConfig.getSecretKey() == null
                    || ChatModelConfig.API_KEY_MASK.equals(resolvedConfig.getSecretKey());
            if (shouldInheritSecretKey && savedConfig != null
                    && StringUtils.isNotBlank(savedConfig.getSecretKey())) {
                if (!hasSameOrigin(savedConfig.getBaseUrl(), resolvedConfig.getBaseUrl())) {
                    throw new InvalidArgumentException(
                            "修改 BaseUrl 后不能沿用原 secretKey 占位符，请重新填写目标服务的 secretKey 或清空");
                }
                resolvedConfig.setSecretKey(savedConfig.getSecretKey());
            }
        } else if (ChatModelConfig.API_KEY_MASK.equals(resolvedConfig.getApiKey())
                || ChatModelConfig.API_KEY_MASK.equals(resolvedConfig.getSecretKey())) {
            throw new InvalidArgumentException(
                    "新增连接调试不能使用密钥占位符 " + ChatModelConfig.API_KEY_MASK);
        }

        return resolvedConfig;
    }

    private static boolean hasAdminPermission(User user, ChatModel chatModel) {
        if (user == null || chatModel == null) {
            return false;
        }
        if (user.isSuperAdmin()) {
            return true;
        }
        return StringUtils.equals(chatModel.getAdmin(), user.getName())
                || StringUtils.equals(chatModel.getCreatedBy(), user.getName());
    }

    static boolean hasSameOrigin(String urlA, String urlB) {
        if (StringUtils.isBlank(urlA) || StringUtils.isBlank(urlB)) {
            return false;
        }
        try {
            URI a = URI.create(urlA.trim());
            URI b = URI.create(urlB.trim());
            if (a.getScheme() == null || b.getScheme() == null
                    || a.getHost() == null || b.getHost() == null) {
                return false;
            }
            return a.getScheme().equalsIgnoreCase(b.getScheme())
                    && a.getHost().equalsIgnoreCase(b.getHost())
                    && effectivePort(a) == effectivePort(b);
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static int effectivePort(URI uri) {
        if (uri.getPort() != -1) {
            return uri.getPort();
        }
        String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
        if ("https".equals(scheme)) {
            return 443;
        }
        if ("http".equals(scheme)) {
            return 80;
        }
        return Objects.hashCode(scheme);
    }
}
