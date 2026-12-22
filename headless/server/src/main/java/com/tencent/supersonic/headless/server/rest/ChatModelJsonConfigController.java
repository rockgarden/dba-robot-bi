package com.tencent.supersonic.headless.server.rest;

import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.pojo.ChatModelJsonSaveReq;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.service.ChatModelService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 「模型配置」页 JSON 文本模式专用接口。
 *
 * <p>仅挂载在需要登录的 {@code /api} 路径下，不暴露到 {@code /openapi}；只读取和保存
 * 当前用户可管理的连接，且不会返回真实 API Key。
 */
@RestController
@RequestMapping("/api/chat/model/json")
public class ChatModelJsonConfigController {

    @Autowired
    private ChatModelService chatModelService;

    @GetMapping
    public List<ChatModel> getModelJsonConfig(HttpServletRequest httpServletRequest,
            HttpServletResponse httpServletResponse) {
        User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
        return chatModelService.getChatModelJsonConfig(user);
    }

    @PutMapping
    public List<ChatModel> saveModelJsonConfig(@RequestBody ChatModelJsonSaveReq req,
            HttpServletRequest httpServletRequest, HttpServletResponse httpServletResponse) {
        User user = UserHolder.findUser(httpServletRequest, httpServletResponse);
        return chatModelService.saveChatModelJsonConfig(req, user);
    }
}
