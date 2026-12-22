package com.tencent.supersonic.common.service;


import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.pojo.ChatModelJsonSaveReq;
import com.tencent.supersonic.common.pojo.User;

import java.util.List;

public interface ChatModelService {
    List<ChatModel> getChatModels(User user);

    ChatModel getChatModel(Integer id);

    ChatModel createChatModel(ChatModel chatModel, User user);

    ChatModel updateChatModel(ChatModel chatModel, User user);

    void deleteChatModel(Integer id, User user);

    /**
     * 返回当前用户可管理的模型连接（用于 JSON 文本配置），其中 API Key 已做掩码处理。
     */
    List<ChatModel> getChatModelJsonConfig(User user);

    /**
     * 以 JSON 文本配置为数据源，原子地保存当前用户可管理的模型连接。
     */
    List<ChatModel> saveChatModelJsonConfig(ChatModelJsonSaveReq req, User user);
}
