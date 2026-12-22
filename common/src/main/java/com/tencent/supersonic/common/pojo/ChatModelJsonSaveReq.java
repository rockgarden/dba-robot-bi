package com.tencent.supersonic.common.pojo;

import com.tencent.supersonic.common.config.ChatModel;
import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * JSON 文本配置保存请求。
 *
 * <p>{@code models} 为 JSON 文本中的连接数组；{@code deleteIds} 为本次在文本中移除、
 * 需要一并删除的连接 ID。删除 ID 由前端根据加载时的可管理连接计算并显式提交，
 * 避免误删打开编辑器后其他会话新增的连接。
 */
@Data
public class ChatModelJsonSaveReq implements Serializable {
    private static final long serialVersionUID = 1L;
    private List<ChatModel> models;
    private List<Integer> deleteIds;
}
