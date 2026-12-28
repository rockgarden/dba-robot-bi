package com.tencent.supersonic.common.pojo;

import com.tencent.supersonic.common.util.AESEncryptionUtil;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

import java.io.Serializable;
import java.net.URI;
import java.util.Locale;
import java.util.Objects;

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

    /** 密钥沿用的同源守卫(backend-fix-plan B1-1):两 URL 协议+host+有效端口一致才算同源;
     * 改 BaseUrl 后不允许沿用旧密钥。单条写路径与调试路径(ChatModelDebugController)共用。 */
    public static boolean hasSameOrigin(String urlA, String urlB) {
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
