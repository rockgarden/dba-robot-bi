package com.tencent.supersonic.headless.api.pojo.response;

import com.google.common.collect.Lists;
import com.tencent.supersonic.common.pojo.RecordInfo;
import com.tencent.supersonic.common.util.AESEncryptionUtil;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Data
@AllArgsConstructor
@NoArgsConstructor
@Builder
public class DatabaseResp extends RecordInfo {

    /** 对外 REST 返回点的密码占位(切片 p2-fix-secrets-masking);内部消费链必须用真实密文。 */
    public static final String PASSWORD_MASK = "******";

    private Long id;

    private String name;

    private String description;

    private List<String> admins = Lists.newArrayList();

    private List<String> viewers = Lists.newArrayList();

    private Integer isOpen = 0;

    private String type;

    private String url;

    private String username;

    private String password;

    private String database;

    private String version;

    private String schema;

    private String host;

    private String port;

    private boolean hasPermission = false;

    private boolean hasUsePermission = false;

    private boolean hasEditPermission = false;

    public boolean isPublic() {
        return isOpen != null && isOpen == 1;
    }

    public String getHost() {
        if (host != null && !host.isEmpty()) {
            return host;
        }
        if (url == null) {
            return "";
        }
        Pattern p = Pattern.compile("jdbc:(?<db>\\w+):.*((//)|@)(?<host>.+):(?<port>\\d+).*");
        Matcher m = p.matcher(url);
        if (m.find()) {
            return m.group("host");
        }
        return "";
    }

    public String getPort() {
        if (port != null && !port.isEmpty()) {
            return port;
        }
        if (url == null) {
            return "";
        }
        Pattern p = Pattern.compile("jdbc:(?<db>\\w+):.*((//)|@)(?<host>.+):(?<port>\\d+).*");
        Matcher m = p.matcher(url);
        if (m.find()) {
            return m.group("port");
        }
        return "";
    }

    public String passwordDecrypt() {
        return AESEncryptionUtil.aesDecryptECB(password);
    }
}
