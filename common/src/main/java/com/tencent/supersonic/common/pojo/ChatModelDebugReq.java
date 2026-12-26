package com.tencent.supersonic.common.pojo;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

@Data
@Builder
@AllArgsConstructor
@NoArgsConstructor
public class ChatModelDebugReq implements Serializable {
    private static final long serialVersionUID = 1L;

    /** 已保存的模型连接 ID（可选；传此值时优先从库中读取密钥，并校验当前用户权限）。 */
    private Integer modelId;

    /** 表单草稿模型配置（可选；未传时按 modelId 从库中加载）。 */
    private ChatModelConfig config;

    /** 自定义测试提示词（可选；留空时使用默认简短探测词）。 */
    private String prompt;

    /** 本次调试单次超时（秒，可选；默认 min(config.timeOut, 30)，上限 60）。 */
    private Integer timeoutSeconds;
}
