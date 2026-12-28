package com.tencent.supersonic.common.service.impl;

import com.tencent.supersonic.common.config.EmbeddingModelParameterConfig;
import com.tencent.supersonic.common.config.ParameterConfig;
import com.tencent.supersonic.common.persistence.dataobject.SystemConfigDO;
import com.tencent.supersonic.common.persistence.mapper.SystemConfigMapper;
import com.tencent.supersonic.common.config.SystemConfig;
import com.tencent.supersonic.common.pojo.Parameter;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.util.ContextUtils;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.context.ApplicationContext;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * backend-fix-plan B1-4(审计 #4):提权链切断。
 * 核心回归=通用 save 不得变更 admins(UserHolder 按 SystemConfig.admins 置 isAdmin,
 * 随参数保存即可自助提权);password 型参数占位/空值沿用库内既有值。
 */
class SystemConfigServiceImplPermissionTest {

    private static final String API_KEY_PARAM = "s2.embedding.model.api.key";

    private SystemConfigMapper mapper;
    private SystemConfigServiceImpl service;

    @BeforeEach
    void setUp() {
        mapper = Mockito.mock(SystemConfigMapper.class);
        service = new SystemConfigServiceImpl();
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        // getParameters() 依赖 ContextUtils 下的 ParameterConfig beans,单测注入静态上下文
        ApplicationContext applicationContext = Mockito.mock(ApplicationContext.class);
        Mockito.when(applicationContext.getBeansOfType(ParameterConfig.class))
                .thenReturn(Map.of("embedding", new EmbeddingModelParameterConfig()));
        new ContextUtils().setApplicationContext(applicationContext);
    }

    @AfterEach
    void tearDown() {
        new ContextUtils().setApplicationContext(null);
    }

    private SystemConfigDO storedRow() {
        SystemConfigDO row = new SystemConfigDO();
        row.setId(1);
        row.setAdmin("admin,bob");
        row.setParameters("[{\"name\":\"" + API_KEY_PARAM + "\",\"value\":\"real-embed-key\"}]");
        return row;
    }

    private SystemConfig saveRequest(String apiKeyValue) {
        SystemConfig sysConfig = new SystemConfig();
        sysConfig.setId(1);
        sysConfig.setAdmins(List.of("hacker"));
        Parameter apiKeyParam = new Parameter(API_KEY_PARAM, "", "ApiKey", "", "password",
                "嵌入模型配置", null, null);
        apiKeyParam.setValue(apiKeyValue);
        sysConfig.setParameters(List.of(apiKeyParam));
        return sysConfig;
    }

    @Test
    void saveNeverChangesAdminsAndInheritsStoredPasswordValues() {
        when(mapper.selectList(any())).thenReturn(List.of(storedRow()));
        when(mapper.selectById(1)).thenReturn(storedRow());
        when(mapper.updateById(any(SystemConfigDO.class))).thenReturn(1);
        when(mapper.insert(any(SystemConfigDO.class))).thenReturn(1);

        service.save(saveRequest("******"));

        ArgumentCaptor<SystemConfigDO> captor = ArgumentCaptor.forClass(SystemConfigDO.class);
        verify(mapper).updateById(captor.capture());
        // admins 不随通用保存变更(提权链切断)
        assertEquals("admin,bob", captor.getValue().getAdmin(), "通用 save 不得变更 admins");
        // password 占位沿用库内真实值,不得把 "******" 字面写库
        String parametersJson = captor.getValue().getParameters();
        org.junit.jupiter.api.Assertions.assertTrue(parametersJson.contains("real-embed-key"),
                "password 占位应沿用库内既有值: " + parametersJson);
        assertFalse(parametersJson.contains("******"), "不得把占位符字面写库: " + parametersJson);
    }

    @Test
    void saveKeepsAdminsWhenInputOmitted() {
        when(mapper.selectList(any())).thenReturn(List.of(storedRow()));
        when(mapper.selectById(1)).thenReturn(storedRow());
        when(mapper.updateById(any(SystemConfigDO.class))).thenReturn(1);
        when(mapper.insert(any(SystemConfigDO.class))).thenReturn(1);

        SystemConfig sysConfig = saveRequest("new-plain-key");
        sysConfig.setAdmins(null);
        service.save(sysConfig);

        ArgumentCaptor<SystemConfigDO> captor = ArgumentCaptor.forClass(SystemConfigDO.class);
        verify(mapper).updateById(captor.capture());
        assertEquals("admin,bob", captor.getValue().getAdmin());
    }

    @Test
    void saveAdminsUpdatesListViaDedicatedEntry() {
        when(mapper.selectList(any())).thenReturn(List.of(storedRow()));
        when(mapper.selectById(1)).thenReturn(storedRow());
        when(mapper.updateById(any(SystemConfigDO.class))).thenReturn(1);
        when(mapper.insert(any(SystemConfigDO.class))).thenReturn(1);

        service.saveAdmins(Arrays.asList("admin", "carol"));

        ArgumentCaptor<SystemConfigDO> captor = ArgumentCaptor.forClass(SystemConfigDO.class);
        verify(mapper).updateById(captor.capture());
        assertEquals("admin,carol", captor.getValue().getAdmin());
    }

    @Test
    void saveAdminsRejectsBlankEntries() {
        assertThrows(InvalidArgumentException.class,
                () -> service.saveAdmins(Collections.emptyList()));
        assertThrows(InvalidArgumentException.class,
                () -> service.saveAdmins(Arrays.asList("admin", " ")));
    }
}
