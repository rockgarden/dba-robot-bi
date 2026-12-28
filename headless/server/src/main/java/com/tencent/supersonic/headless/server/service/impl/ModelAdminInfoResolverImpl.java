package com.tencent.supersonic.headless.server.service.impl;

import com.tencent.supersonic.auth.api.authorization.pojo.ModelAdminInfo;
import com.tencent.supersonic.auth.api.authorization.service.ModelAdminInfoResolver;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.server.service.ModelService;
import org.springframework.stereotype.Service;

/** backend-fix-plan B3-3 S3：为 auth 模块提供语义 model 管理面解析（AuthGroup 写路径校验）。 */
@Service
public class ModelAdminInfoResolverImpl implements ModelAdminInfoResolver {

    private final ModelService modelService;

    public ModelAdminInfoResolverImpl(ModelService modelService) {
        this.modelService = modelService;
    }

    @Override
    public ModelAdminInfo getModelAdminInfo(Long modelId) {
        ModelResp model = modelService.getModel(modelId);
        if (model == null) {
            return null;
        }
        ModelAdminInfo info = new ModelAdminInfo();
        info.setCreatedBy(model.getCreatedBy());
        info.setAdmins(model.getAdmins());
        info.setAdminOrgs(model.getAdminOrgs());
        return info;
    }
}
