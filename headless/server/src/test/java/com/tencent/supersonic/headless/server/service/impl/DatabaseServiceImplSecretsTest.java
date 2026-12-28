package com.tencent.supersonic.headless.server.service.impl;

import com.alibaba.fastjson.JSONObject;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.headless.api.pojo.request.DatabaseReq;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.core.pojo.ConnectInfo;
import com.tencent.supersonic.headless.server.persistence.dataobject.DatabaseDO;
import com.tencent.supersonic.headless.server.persistence.mapper.DatabaseDOMapper;
import com.tencent.supersonic.headless.server.utils.DatabaseConverter;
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
 * 切片 p2-fix-secrets-masking:Database 链密钥脱敏与写沿用语义(任务包 §5 用例 5/6)。
 * 分层约定——对外 REST 返回点 mask;service 内部链(getDatabase/executeSql→SqlUtils)保持真实密文。
 */
class DatabaseServiceImplSecretsTest {

    private static final String STORED_CIPHER = "stored-cipher";

    private DatabaseDOMapper mapper;
    private DatabaseServiceImpl service;
    private User alice;

    @BeforeEach
    void setUp() {
        mapper = Mockito.mock(DatabaseDOMapper.class);
        service = new DatabaseServiceImpl();
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        alice = User.get(1L, "alice");
    }

    private DatabaseDO storedDatabase(Long id) {
        ConnectInfo connectInfo = new ConnectInfo();
        connectInfo.setUserName("sa");
        connectInfo.setPassword(STORED_CIPHER);
        connectInfo.setUrl("jdbc:h2:mem:demo");
        DatabaseDO databaseDO = new DatabaseDO();
        databaseDO.setId(id);
        databaseDO.setName("demo");
        databaseDO.setType("H2");
        databaseDO.setCreatedBy("alice");
        databaseDO.setConfig(JSONObject.toJSONString(connectInfo));
        return databaseDO;
    }

    @Test
    void updatePathInheritsStoredPasswordWhenMasked() {
        DatabaseDO existing = storedDatabase(1L);
        when(mapper.selectById(1L)).thenReturn(existing);

        DatabaseReq req = new DatabaseReq();
        req.setId(1L);
        req.setName("demo-renamed");
        req.setType("H2");
        req.setUrl("jdbc:h2:mem:demo");
        req.setUsername("sa");
        req.setPassword(DatabaseResp.PASSWORD_MASK);

        service.createOrUpdateDatabase(req, alice);

        ArgumentCaptor<DatabaseDO> captor = ArgumentCaptor.forClass(DatabaseDO.class);
        verify(mapper).updateById(captor.capture());
        ConnectInfo saved = JSONObject.parseObject(captor.getValue().getConfig(),
                ConnectInfo.class);
        assertEquals(STORED_CIPHER, saved.getPassword(), "编辑留空/占位密码必须沿用库内密文");
    }

    @Test
    void updatePathInheritsStoredPasswordWhenBlank() {
        when(mapper.selectById(1L)).thenReturn(storedDatabase(1L));

        DatabaseReq req = new DatabaseReq();
        req.setId(1L);
        req.setName("demo");
        req.setType("H2");
        req.setUrl("jdbc:h2:mem:demo");
        req.setUsername("sa");
        req.setPassword("");

        service.createOrUpdateDatabase(req, alice);

        ArgumentCaptor<DatabaseDO> captor = ArgumentCaptor.forClass(DatabaseDO.class);
        verify(mapper).updateById(captor.capture());
        ConnectInfo saved = JSONObject.parseObject(captor.getValue().getConfig(),
                ConnectInfo.class);
        assertEquals(STORED_CIPHER, saved.getPassword());
    }

    @Test
    void createPathRejectsBlankPassword() {
        DatabaseReq blankPassword = new DatabaseReq();
        blankPassword.setName("new-db");
        blankPassword.setType("H2");
        blankPassword.setUrl("jdbc:h2:mem:new");
        blankPassword.setPassword("");
        assertThrows(InvalidArgumentException.class,
                () -> service.createOrUpdateDatabase(blankPassword, alice));

        DatabaseReq nullPassword = new DatabaseReq();
        nullPassword.setName("new-db-2");
        nullPassword.setType("H2");
        nullPassword.setUrl("jdbc:h2:mem:new");
        assertThrows(InvalidArgumentException.class,
                () -> service.createOrUpdateDatabase(nullPassword, alice));
        verify(mapper, never()).insert(any(DatabaseDO.class));
    }

    @Test
    void internalChainKeepsRealCipherWhileMaskHelperMasks() {
        when(mapper.selectById(1L)).thenReturn(storedDatabase(1L));

        // 内部消费链(executeSql→SqlUtils 建连走 getDatabase)必须拿到真实密文
        DatabaseResp internal = service.getDatabase(1L);
        assertEquals(STORED_CIPHER, internal.getPassword());

        // 对外 REST 返回点经 maskPassword 后为占位符
        DatabaseResp masked = DatabaseConverter.maskPassword(service.getDatabase(1L));
        assertEquals(DatabaseResp.PASSWORD_MASK, masked.getPassword());
        assertNull(DatabaseConverter.maskPassword(null));
    }
}
