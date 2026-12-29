package com.tencent.supersonic.common.service.impl;

import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.persistence.dataobject.ChatModelDO;
import com.tencent.supersonic.common.persistence.mapper.ChatModelMapper;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.AccessException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import com.tencent.supersonic.common.util.JsonUtil;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * backend-fix-plan B1-1(审计 #1):updateChatModel 对象级权限 + 响应脱敏 + 沿用同源守卫。
 * 核心回归=PUT 响应体不得携带库内真实密钥(此前沿用后直接 return 造成回显通道)。
 */
class ChatModelServiceImplPermissionTest {

    private static final String REAL_KEY = "real-key";
    private static final String REAL_SECRET = "real-secret";

    private ChatModelMapper mapper;
    private ChatModelServiceImpl service;
    private User alice;
    private User bob;

    @BeforeEach
    void setUp() {
        mapper = Mockito.mock(ChatModelMapper.class);
        service = new ChatModelServiceImpl();
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        alice = User.get(1L, "alice");
        bob = User.get(2L, "bob");
    }

    private ChatModelDO storedRecord(Integer id, String admin, String createdBy, String baseUrl) {
        ChatModelConfig config = ChatModelConfig.builder().provider("OPEN_AI").baseUrl(baseUrl)
                .apiKey(REAL_KEY).secretKey(REAL_SECRET).build();
        ChatModelDO record = new ChatModelDO();
        record.setId(id);
        record.setAdmin(admin);
        record.setCreatedBy(createdBy);
        record.setConfig(JsonUtil.toString(config));
        return record;
    }

    private ChatModel updateRequest(Integer id, String baseUrl) {
        ChatModelConfig config = ChatModelConfig.builder()
                .provider("OPEN_AI").baseUrl(baseUrl)
                .apiKey(ChatModelConfig.API_KEY_MASK)
                .secretKey(ChatModelConfig.API_KEY_MASK)
                .build();
        ChatModel chatModel = new ChatModel();
        chatModel.setId(id);
        chatModel.setName("conn-1");
        chatModel.setConfig(config);
        return chatModel;
    }

    @Test
    void updateByNonAdminRejectedAndNothingWritten() {
        when(mapper.selectById(1)).thenReturn(storedRecord(1, "bob", "bob", "http://a.com"));

        assertThrows(InvalidPermissionException.class,
                () -> service.updateChatModel(updateRequest(1, "http://a.com"), alice));

        verify(mapper, never()).updateById(any(ChatModelDO.class));
    }

    @Test
    void updateResponseNeverCarriesRealSecrets() {
        when(mapper.selectById(1)).thenReturn(storedRecord(1, "alice", "alice", "http://a.com"));
        when(mapper.updateById(any(ChatModelDO.class))).thenReturn(1);

        ChatModel result = service.updateChatModel(updateRequest(1, "http://a.com"), alice);

        // 库内写真实密钥(沿用语义不破坏)
        ArgumentCaptor<ChatModelDO> captor = ArgumentCaptor.forClass(ChatModelDO.class);
        verify(mapper).updateById(captor.capture());
        ChatModelConfig saved = JsonUtil.toObject(captor.getValue().getConfig(),
                ChatModelConfig.class);
        assertEquals(REAL_KEY, saved.getApiKey(), "沿用语义:库内应保留真实密钥");

        // 响应体必须脱敏(B1-1 核心回归点)
        assertEquals(ChatModelConfig.API_KEY_MASK, result.getConfig().getApiKey(),
                "PUT 响应不得回显真实 apiKey");
        assertEquals(ChatModelConfig.API_KEY_MASK, result.getConfig().getSecretKey(),
                "PUT 响应不得回显真实 secretKey");
    }

    @Test
    void updateByVisitUserRejected() {
        assertThrows(AccessException.class,
                () -> service.updateChatModel(updateRequest(1, "http://a.com"),
                        User.getVisitUser()));
    }

    @Test
    void updateMissingRecordRejected() {
        when(mapper.selectById(9)).thenReturn(null);

        assertThrows(InvalidArgumentException.class,
                () -> service.updateChatModel(updateRequest(9, "http://a.com"), alice));
    }

    @Test
    void crossOriginPlaceholderInheritRejected() {
        when(mapper.selectById(1))
                .thenReturn(storedRecord(1, "alice", "alice", "http://a.com"));

        assertThrows(InvalidArgumentException.class,
                () -> service.updateChatModel(updateRequest(1, "http://b.com"), alice),
                "跨域改 BaseUrl 不允许沿用旧密钥");
        verify(mapper, never()).updateById(any(ChatModelDO.class));
    }

    @Test
    void blankBaseUrlInheritKeepsLegacyBehavior() {
        // 存量数据 BaseUrl 为空无从比较 → 维持沿用旧行为,不得静默拒绝
        when(mapper.selectById(1)).thenReturn(storedRecord(1, "alice", "alice", null));
        when(mapper.updateById(any(ChatModelDO.class))).thenReturn(1);

        ChatModel result = service.updateChatModel(updateRequest(1, null), alice);

        ArgumentCaptor<ChatModelDO> captor = ArgumentCaptor.forClass(ChatModelDO.class);
        verify(mapper).updateById(captor.capture());
        ChatModelConfig saved = JsonUtil.toObject(captor.getValue().getConfig(),
                ChatModelConfig.class);
        assertEquals(REAL_KEY, saved.getApiKey());
        assertEquals(ChatModelConfig.API_KEY_MASK, result.getConfig().getApiKey());
    }

    @Test
    void createByVisitUserRejected() {
        ChatModel createReq = updateRequest(null, "http://a.com");
        assertThrows(AccessException.class,
                () -> service.createChatModel(createReq, User.getVisitUser()));
    }

    @Test
    void updateBySuperAdminAllowed() {
        when(mapper.selectById(1)).thenReturn(storedRecord(1, "bob", "bob", "http://a.com"));
        when(mapper.updateById(any(ChatModelDO.class))).thenReturn(1);

        User superAdmin = User.get(3L, "root");
        superAdmin.setIsAdmin(1);

        ChatModel result = service.updateChatModel(updateRequest(1, "http://a.com"), superAdmin);

        assertEquals(ChatModelConfig.API_KEY_MASK, result.getConfig().getApiKey());
    }

    @Test
    void updateWithoutConfigPreservesStoredConfig() {
        // 轻量改名(PUT 不带 config)不得抹掉库内 LLM 配置:convert 把 null config
        // 序列化成空串,空串绕过 MP NOT_NULL 策略整段覆盖(真机验收发现)
        when(mapper.selectById(1)).thenReturn(storedRecord(1, "alice", "alice", "http://a.com"));
        when(mapper.updateById(any(ChatModelDO.class))).thenReturn(1);

        ChatModel renameOnly = new ChatModel();
        renameOnly.setId(1);
        renameOnly.setName("conn-1-renamed");
        ChatModel result = service.updateChatModel(renameOnly, alice);

        ArgumentCaptor<ChatModelDO> captor = ArgumentCaptor.forClass(ChatModelDO.class);
        verify(mapper).updateById(captor.capture());
        ChatModelConfig saved = JsonUtil.toObject(captor.getValue().getConfig(),
                ChatModelConfig.class);
        assertEquals(REAL_KEY, saved.getApiKey(), "库内配置应原样保留");
        assertEquals("http://a.com", saved.getBaseUrl());
        assertNull(result.getConfig(), "入参未带 config,响应不回显");
    }
}
