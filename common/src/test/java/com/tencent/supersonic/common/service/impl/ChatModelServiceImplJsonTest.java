package com.tencent.supersonic.common.service.impl;

import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.tencent.supersonic.common.config.ChatModel;
import com.tencent.supersonic.common.persistence.dataobject.ChatModelDO;
import com.tencent.supersonic.common.persistence.mapper.ChatModelMapper;
import com.tencent.supersonic.common.pojo.ChatModelConfig;
import com.tencent.supersonic.common.pojo.ChatModelJsonSaveReq;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import com.tencent.supersonic.common.util.JsonUtil;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Date;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ChatModelServiceImplJsonTest {

    private ChatModelMapper mapper;
    private ChatModelServiceImpl service;
    private User alice;

    @BeforeEach
    void setUp() {
        mapper = Mockito.mock(ChatModelMapper.class);
        service = new ChatModelServiceImpl();
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        alice = User.get(1L, "alice");
    }

    @Test
    void getChatModelJsonConfigOnlyReturnsManageableConnectionsAndMasksSecrets() {
        List<ChatModelDO> records = Arrays.asList(record(1, "alice", "bob",
                "OPEN_AI", "secret-1"), record(2, "bob", "alice", "OPEN_AI", "secret-2"),
                record(3, "bob", "bob", "OPEN_AI", "secret-3"));
        records.get(2).setIsOpen(1);
        when(mapper.selectList(any())).thenReturn(records);

        List<ChatModel> result = service.getChatModelJsonConfig(alice);

        assertEquals(2, result.size(), result.stream().map(ChatModel::getId).toList().toString());
        assertEquals(1, result.get(0).getId());
        assertEquals(2, result.get(1).getId());
        assertEquals(ChatModelConfig.API_KEY_MASK, result.get(0).getConfig().getApiKey());
        assertEquals(ChatModelConfig.API_KEY_MASK, result.get(1).getConfig().getApiKey());
    }

    @Test
    void saveUpdatesExistingConnectionPreservesSecretAndOwnership() {
        ChatModelDO existing = record(1, "bob", "alice", "OPEN_AI", "old-key");
        existing.setViewer("[\"viewer-1\"]");
        existing.setIsOpen(1);
        List<ChatModelDO> records = new ArrayList<>();
        records.add(existing);
        when(mapper.selectList(any())).thenReturn(records);
        when(mapper.update(isNull(), any())).thenReturn(1);
        when(mapper.insert(any(ChatModelDO.class))).thenReturn(1);
        when(mapper.delete(any())).thenReturn(1);

        ChatModelConfig updatedConfig = config("OPEN_AI", "secret-in-json");
        updatedConfig.setApiKey(ChatModelConfig.API_KEY_MASK);
        updatedConfig.setTemperature(0.3d);
        updatedConfig.setEnableThinking(true);
        ChatModel input = new ChatModel();
        input.setId(1);
        input.setName("  Updated name  ");
        input.setConfig(updatedConfig);

        ChatModelJsonSaveReq req = new ChatModelJsonSaveReq();
        req.setModels(List.of(input));
        req.setDeleteIds(List.of());

        service.saveChatModelJsonConfig(req, alice);

        ArgumentCaptor<Wrapper<ChatModelDO>> wrapperCaptor = ArgumentCaptor.forClass(Wrapper.class);
        verify(mapper).update(isNull(), wrapperCaptor.capture());
        UpdateWrapper<ChatModelDO> wrapper = (UpdateWrapper<ChatModelDO>) wrapperCaptor.getValue();
        Collection<Object> values = wrapper.getParamNameValuePairs().values();
        assertTrue(values.contains("Updated name"));
        assertTrue(values.stream().anyMatch(value -> String.valueOf(value).contains("old-key")));
        assertFalse(values.stream().anyMatch(value -> String.valueOf(value).contains("secret-in-json")));
        assertTrue(values.contains("alice"));
        verify(mapper, never()).delete(any());
    }

    @Test
    void saveInsertsNewConnectionAndDeletesExplicitIdsInOneRequest() {
        ChatModelDO existing = record(1, "alice", "alice", "OPEN_AI", "old-key");
        when(mapper.selectList(any())).thenReturn(new ArrayList<>(List.of(existing)));
        when(mapper.update(isNull(), any())).thenReturn(1);
        when(mapper.insert(any(ChatModelDO.class))).thenReturn(1);
        when(mapper.delete(any())).thenReturn(1);

        ChatModel newConnection = new ChatModel();
        newConnection.setName("New connection");
        newConnection.setDescription("desc");
        newConnection.setConfig(config("OLLAMA", ""));
        ChatModelJsonSaveReq req = new ChatModelJsonSaveReq();
        req.setModels(List.of(newConnection));
        req.setDeleteIds(List.of(1));

        service.saveChatModelJsonConfig(req, alice);

        ArgumentCaptor<ChatModelDO> insertCaptor = ArgumentCaptor.forClass(ChatModelDO.class);
        verify(mapper).insert(insertCaptor.capture());
        ChatModelDO inserted = insertCaptor.getValue();
        assertEquals("New connection", inserted.getName());
        assertEquals("desc", inserted.getDescription());
        assertEquals("alice", inserted.getCreatedBy());
        assertEquals("alice", inserted.getUpdatedBy());
        assertEquals("alice", inserted.getAdmin());
        assertEquals("[]", inserted.getViewer());
        assertEquals(0, inserted.getIsOpen());
        assertEquals("", JsonUtil.toObject(inserted.getConfig(), ChatModelConfig.class).getApiKey());

        verify(mapper).delete(any());
        verify(mapper, never()).update(isNull(), any());
    }

    @Test
    void newConnectionCannotUseApiKeyPlaceholder() {
        when(mapper.selectList(any())).thenReturn(new ArrayList<>());
        ChatModel input = new ChatModel();
        input.setName("bad");
        ChatModelConfig config = config("OPEN_AI", ChatModelConfig.API_KEY_MASK);
        input.setConfig(config);
        ChatModelJsonSaveReq req = new ChatModelJsonSaveReq();
        req.setModels(List.of(input));

        InvalidArgumentException error = assertThrows(InvalidArgumentException.class,
                () -> service.saveChatModelJsonConfig(req, alice));

        assertTrue(error.getMessage().contains("占位符"));
        verify(mapper, never()).insert(any(ChatModelDO.class));
    }

    @Test
    void cannotModifyOrDeleteConnectionWithoutManagePermission() {
        ChatModelDO othersRecord = record(1, "bob", "bob", "OPEN_AI", "other-key");
        when(mapper.selectList(any())).thenReturn(new ArrayList<>(List.of(othersRecord)));
        ChatModel input = new ChatModel();
        input.setId(1);
        input.setName("hijack");
        input.setConfig(config("OPEN_AI", ""));
        ChatModelJsonSaveReq updateReq = new ChatModelJsonSaveReq();
        updateReq.setModels(List.of(input));

        assertThrows(InvalidPermissionException.class,
                () -> service.saveChatModelJsonConfig(updateReq, alice));

        ChatModelJsonSaveReq deleteReq = new ChatModelJsonSaveReq();
        deleteReq.setModels(List.of());
        deleteReq.setDeleteIds(List.of(1));
        assertThrows(InvalidPermissionException.class,
                () -> service.saveChatModelJsonConfig(deleteReq, alice));
        verify(mapper, never()).update(isNull(), any());
        verify(mapper, never()).delete(any());
    }

    @Test
    void validatesDuplicateIdsOverlapAndUnsupportedProvider() {
        ChatModelDO existing = record(1, "alice", "alice", "OPEN_AI", "key");
        when(mapper.selectList(any())).thenReturn(new ArrayList<>(List.of(existing)));

        ChatModel first = new ChatModel();
        first.setId(1);
        first.setName("one");
        first.setConfig(config("OPEN_AI", ""));
        ChatModel duplicate = new ChatModel();
        duplicate.setId(1);
        duplicate.setName("duplicate");
        duplicate.setConfig(config("OPEN_AI", ""));
        ChatModelJsonSaveReq duplicateReq = new ChatModelJsonSaveReq();
        duplicateReq.setModels(List.of(first, duplicate));
        assertThrows(InvalidArgumentException.class,
                () -> service.saveChatModelJsonConfig(duplicateReq, alice));

        ChatModel badProvider = new ChatModel();
        badProvider.setName("bad provider");
        badProvider.setConfig(config("customendpoint", ""));
        ChatModelJsonSaveReq providerReq = new ChatModelJsonSaveReq();
        providerReq.setModels(List.of(badProvider));
        assertThrows(InvalidArgumentException.class,
                () -> service.saveChatModelJsonConfig(providerReq, alice));

        ChatModelJsonSaveReq overlapReq = new ChatModelJsonSaveReq();
        overlapReq.setModels(List.of(first));
        overlapReq.setDeleteIds(List.of(1));
        assertThrows(InvalidArgumentException.class,
                () -> service.saveChatModelJsonConfig(overlapReq, alice));
        verify(mapper, never()).update(isNull(), any());
        verify(mapper, never()).insert(any(ChatModelDO.class));
        verify(mapper, never()).delete(any());
    }

    @Test
    void getChatModelsMasksApiKeyAndSecretKey() {
        ChatModelDO record = record(1, "alice", "alice", "OPEN_AI", "real-key");
        ChatModelConfig config = JsonUtil.toObject(record.getConfig(), ChatModelConfig.class);
        config.setSecretKey("real-secret");
        record.setConfig(JsonUtil.toString(config));
        when(mapper.selectList(any())).thenReturn(new ArrayList<>(List.of(record)));

        List<ChatModel> result = service.getChatModels(alice);

        assertEquals(1, result.size());
        assertEquals(ChatModelConfig.API_KEY_MASK, result.get(0).getConfig().getApiKey());
        assertEquals(ChatModelConfig.API_KEY_MASK, result.get(0).getConfig().getSecretKey());
    }

    @Test
    void getChatModelJsonConfigMasksSecretKeyToo() {
        ChatModelDO record = record(1, "alice", "alice", "OPEN_AI", "real-key");
        ChatModelConfig config = JsonUtil.toObject(record.getConfig(), ChatModelConfig.class);
        config.setSecretKey("real-secret");
        record.setConfig(JsonUtil.toString(config));
        when(mapper.selectList(any())).thenReturn(new ArrayList<>(List.of(record)));

        List<ChatModel> result = service.getChatModelJsonConfig(alice);

        assertEquals(1, result.size());
        assertEquals(ChatModelConfig.API_KEY_MASK, result.get(0).getConfig().getApiKey());
        assertEquals(ChatModelConfig.API_KEY_MASK, result.get(0).getConfig().getSecretKey());
    }

    @Test
    void updateChatModelInheritsSecretKeysWhenMaskedOrMissing() {
        ChatModelDO existing = record(1, "alice", "alice", "OPEN_AI", "old-key");
        ChatModelConfig existingConfig =
                JsonUtil.toObject(existing.getConfig(), ChatModelConfig.class);
        existingConfig.setSecretKey("old-secret");
        existing.setConfig(JsonUtil.toString(existingConfig));
        when(mapper.selectById(1)).thenReturn(existing);

        ChatModelConfig inputConfig = config("OPEN_AI", ChatModelConfig.API_KEY_MASK);
        ChatModel input = new ChatModel();
        input.setId(1);
        input.setName("updated");
        input.setConfig(inputConfig);

        service.updateChatModel(input, alice);

        ArgumentCaptor<ChatModelDO> captor = ArgumentCaptor.forClass(ChatModelDO.class);
        verify(mapper).updateById(captor.capture());
        ChatModelConfig saved =
                JsonUtil.toObject(captor.getValue().getConfig(), ChatModelConfig.class);
        assertEquals("old-key", saved.getApiKey(), "apiKey 占位符必须沿用库内旧值");
        assertEquals("old-secret", saved.getSecretKey(), "secretKey 缺失时必须沿用库内旧值");
    }

    @Test
    void updateChatModelOverwritesSecretsWithRealValues() {
        ChatModelDO existing = record(1, "alice", "alice", "OPEN_AI", "old-key");
        when(mapper.selectById(1)).thenReturn(existing);

        ChatModelConfig inputConfig = config("OPEN_AI", "new-key");
        inputConfig.setSecretKey("new-secret");
        ChatModel input = new ChatModel();
        input.setId(1);
        input.setName("updated");
        input.setConfig(inputConfig);

        service.updateChatModel(input, alice);

        ArgumentCaptor<ChatModelDO> captor = ArgumentCaptor.forClass(ChatModelDO.class);
        verify(mapper).updateById(captor.capture());
        ChatModelConfig saved =
                JsonUtil.toObject(captor.getValue().getConfig(), ChatModelConfig.class);
        assertEquals("new-key", saved.getApiKey());
        assertEquals("new-secret", saved.getSecretKey());
    }

    @Test
    void createChatModelRejectsSecretPlaceholder() {
        ChatModel apiKeyMask = new ChatModel();
        apiKeyMask.setName("bad-1");
        apiKeyMask.setConfig(config("OPEN_AI", ChatModelConfig.API_KEY_MASK));
        assertThrows(InvalidArgumentException.class,
                () -> service.createChatModel(apiKeyMask, alice));

        ChatModel secretKeyMask = new ChatModel();
        secretKeyMask.setName("bad-2");
        ChatModelConfig config = config("OPEN_AI", "real-key");
        config.setSecretKey(ChatModelConfig.API_KEY_MASK);
        secretKeyMask.setConfig(config);
        assertThrows(InvalidArgumentException.class,
                () -> service.createChatModel(secretKeyMask, alice));
        verify(mapper, never()).insert(any(ChatModelDO.class));
    }

    private ChatModelDO record(int id, String createdBy, String admin, String provider,
            String apiKey) {
        ChatModelDO record = new ChatModelDO();
        record.setId(id);
        record.setName("connection-" + id);
        record.setDescription("description");
        record.setConfig(JsonUtil.toString(config(provider, apiKey)));
        record.setCreatedAt(new Date());
        record.setCreatedBy(createdBy);
        record.setUpdatedAt(new Date());
        record.setUpdatedBy(createdBy);
        record.setAdmin(admin);
        record.setViewer("[]");
        record.setIsOpen(0);
        return record;
    }

    private ChatModelConfig config(String provider, String apiKey) {
        return ChatModelConfig.builder().provider(provider)
                .baseUrl("http://localhost:8000/v1").modelName("test-model").apiKey(apiKey)
                .temperature(0.0d).timeOut(60L).maxRetries(3).logRequests(false)
                .logResponses(false).enableSearch(false).jsonFormat(false)
                .jsonFormatType("json_schema").enableThinking(false)
                .build();
    }
}
