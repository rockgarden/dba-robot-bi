package com.tencent.supersonic.auth.api.authorization.pojo;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 语义 model 的管理面信息（backend-fix-plan B3-3 S3：AuthGroup 写路径校验用）。 */
@Data
public class ModelAdminInfo {

    private String createdBy;

    private List<String> admins = new ArrayList<>();

    private List<String> adminOrgs = new ArrayList<>();
}
