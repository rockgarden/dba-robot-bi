package com.tencent.supersonic.auth.api.authorization.service;

import com.tencent.supersonic.auth.api.authorization.pojo.ModelAdminInfo;

/**
 * backend-fix-plan B3-3 S3：语义 model 管理面解析桥。auth 模块不依赖 headless，
 * 实现由 headless/server 提供为 Spring bean；model 不存在返回 null。
 */
public interface ModelAdminInfoResolver {

    ModelAdminInfo getModelAdminInfo(Long modelId);
}
