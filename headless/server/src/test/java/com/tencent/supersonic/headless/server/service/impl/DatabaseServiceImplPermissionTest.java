package com.tencent.supersonic.headless.server.service.impl;

import com.alibaba.fastjson.JSONObject;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.exception.AccessException;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import com.tencent.supersonic.headless.api.pojo.request.DatabaseReq;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.core.pojo.ConnectInfo;
import com.tencent.supersonic.headless.core.utils.JdbcDataSourceUtils;
import com.tencent.supersonic.headless.server.persistence.dataobject.DatabaseDO;
import com.tencent.supersonic.headless.server.persistence.mapper.DatabaseDOMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.MockedStatic;
import org.mockito.Mockito;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * backend-fix-plan B1-2(审计 #2):Database 沿用权限+一致性守卫+元数据入口收口。
 * 核心回归=带 id 的 testConnect/createOrUpdate 需对象管理员权限;占位密码沿用时
 * type/url/username 必须与库内一致(否则旧密码外带给攻击者 JDBC 地址);
 * 元数据入口走 getDatabase(id,user) 对象权限。
 */
class DatabaseServiceImplPermissionTest {

    private static final String STORED_CIPHER = "stored-cipher";

    private DatabaseDOMapper mapper;
    private DatabaseServiceImpl service;
    private User alice;
    private User bob;

    @BeforeEach
    void setUp() {
        mapper = Mockito.mock(DatabaseDOMapper.class);
        service = new DatabaseServiceImpl();
        ReflectionTestUtils.setField(service, "baseMapper", mapper);
        alice = User.get(1L, "alice");
        bob = User.get(2L, "bob");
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

    private DatabaseReq editReq(String password) {
        DatabaseReq req = new DatabaseReq();
        req.setId(1L);
        req.setName("demo");
        req.setType("H2");
        req.setUrl("jdbc:h2:mem:demo");
        req.setUsername("sa");
        req.setPassword(password);
        return req;
    }

    @Test
    void testConnectRejectsForeignDatabase() {
        when(mapper.selectById(1L)).thenReturn(storedDatabase(1L));
        DatabaseReq req = editReq(DatabaseResp.PASSWORD_MASK);
        assertThrows(InvalidPermissionException.class, () -> service.testConnect(req, bob));
    }

    @Test
    void testConnectRejectsVisitUser() {
        assertThrows(AccessException.class,
                () -> service.testConnect(editReq("x"), User.getVisitUser()));
    }

    @Test
    void testConnectInheritRejectsChangedUrl() {
        when(mapper.selectById(1L)).thenReturn(storedDatabase(1L));
        DatabaseReq req = editReq(DatabaseResp.PASSWORD_MASK);
        req.setUrl("jdbc:h2:mem:attacker");
        InvalidArgumentException ex = assertThrows(InvalidArgumentException.class,
                () -> service.testConnect(req, alice));
        assertTrue(ex.getMessage().contains("连接地址"), ex.getMessage());
        assertTrue(ex.getMessage().contains("重新输入密码"), ex.getMessage());
    }

    @Test
    void testConnectInheritRejectsChangedUsername() {
        when(mapper.selectById(1L)).thenReturn(storedDatabase(1L));
        DatabaseReq req = editReq(DatabaseResp.PASSWORD_MASK);
        req.setUsername("attacker");
        InvalidArgumentException ex = assertThrows(InvalidArgumentException.class,
                () -> service.testConnect(req, alice));
        assertTrue(ex.getMessage().contains("用户名"), ex.getMessage());
    }

    @Test
    void testConnectInheritAllowsSameTargetAndInheritsCipher() {
        when(mapper.selectById(1L)).thenReturn(storedDatabase(1L));
        DatabaseReq req = editReq(DatabaseResp.PASSWORD_MASK);
        try (MockedStatic<JdbcDataSourceUtils> mocked =
                Mockito.mockStatic(JdbcDataSourceUtils.class)) {
            mocked.when(() -> JdbcDataSourceUtils.testDatabase(any(DatabaseResp.class)))
                    .thenReturn(true);
            assertTrue(service.testConnect(req, alice));
            ArgumentCaptor<DatabaseResp> captor = ArgumentCaptor.forClass(DatabaseResp.class);
            mocked.verify(() -> JdbcDataSourceUtils.testDatabase(captor.capture()));
            assertEquals(STORED_CIPHER, captor.getValue().getPassword(),
                    "同目标沿用必须以库内真实密文测试");
        }
    }

    @Test
    void testConnectWithRealPasswordAllowsChangedTarget() {
        when(mapper.selectById(1L)).thenReturn(storedDatabase(1L));
        DatabaseReq req = editReq("new-real-password");
        req.setUrl("jdbc:h2:mem:migrated");
        try (MockedStatic<JdbcDataSourceUtils> mocked =
                Mockito.mockStatic(JdbcDataSourceUtils.class)) {
            mocked.when(() -> JdbcDataSourceUtils.testDatabase(any(DatabaseResp.class)))
                    .thenReturn(true);
            assertTrue(service.testConnect(req, alice),
                    "显式重输新密码时允许改连接信息(一致性守卫只约束沿用路径)");
        }
    }

    @Test
    void createOrUpdateRejectsForeignEdit() {
        when(mapper.selectById(1L)).thenReturn(storedDatabase(1L));
        DatabaseReq req = editReq("whatever");
        assertThrows(InvalidPermissionException.class,
                () -> service.createOrUpdateDatabase(req, bob));
        verify(mapper, never()).updateById(any(DatabaseDO.class));
    }

    @Test
    void createOrUpdateInheritRejectsChangedUrl() {
        when(mapper.selectById(1L)).thenReturn(storedDatabase(1L));
        DatabaseReq req = editReq(DatabaseResp.PASSWORD_MASK);
        req.setUrl("jdbc:h2:mem:attacker");
        assertThrows(InvalidArgumentException.class,
                () -> service.createOrUpdateDatabase(req, alice));
        verify(mapper, never()).updateById(any(DatabaseDO.class));
    }

    @Test
    void createOrUpdateRejectsMaskOnCreate() {
        DatabaseReq req = new DatabaseReq();
        req.setName("new-db");
        req.setType("H2");
        req.setUrl("jdbc:h2:mem:new");
        req.setPassword(DatabaseResp.PASSWORD_MASK);
        assertThrows(InvalidArgumentException.class,
                () -> service.createOrUpdateDatabase(req, alice));
        verify(mapper, never()).insert(any(DatabaseDO.class));
    }

    @Test
    void metadataEndpointsRequireViewPermission() {
        when(mapper.selectById(1L)).thenReturn(storedDatabase(1L));
        assertThrows(RuntimeException.class, () -> service.getTables(1L, "", "public", bob),
                "非 viewer/admin 访问他人库元数据必须被 checkPermission 拦截");
    }
}
