package com.tencent.supersonic.common.pojo;

import com.tencent.supersonic.common.util.AESEncryptionUtil;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

import java.io.Serializable;

@Data
@Builder
@AllArgsConstructor
@NoArgsConstructor
public class ChatModelConfig implements Serializable {
    private static final long serialVersionUID = 1L;
    /** 在 JSON 文本配置中用于占位已有密钥，保存时表示沿用原值。 */
    public static final String API_KEY_MASK = "******";
    private String provider;
    private String baseUrl;
    private String apiKey;
    private String modelName;
    private String apiVersion;
    private Double temperature = 0.0d;
    private Long timeOut = 60L;
    private String endpoint;
    private String secretKey;
    private Double topP;
    private Integer maxRetries = 3;
    private Boolean logRequests = false;
    private Boolean logResponses = false;
    private Boolean enableSearch = false;
    private Boolean jsonFormat = false;
    private String jsonFormatType = "json_schema";
    private Boolean enableThinking = false;
    private String reasoningEffort;

    public String keyDecrypt() {
        return AESEncryptionUtil.aesDecryptECB(getApiKey());
    }

    /** 对外脱敏(切片 p2-fix-secrets-masking):apiKey/secretKey 非空则替换为占位符。
     * 只准在对外读路径调用;内部消费链(keyDecrypt 建模型客户端等)必须保持真实值。 */
    public void maskSecrets() {
        if (StringUtils.isNotBlank(apiKey)) {
            apiKey = API_KEY_MASK;
        }
        if (StringUtils.isNotBlank(secretKey)) {
            secretKey = API_KEY_MASK;
        }
    }
}
