package com.tencent.supersonic.headless.server.utils;

import com.tencent.supersonic.headless.api.pojo.request.DatabaseReq;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.core.pojo.ConnectInfo;
import com.tencent.supersonic.headless.server.persistence.dataobject.DatabaseDO;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;

import java.util.Collections;

class DatabaseConverterTest {

    @Test
    void roundTripPreservesHostPortSchemaVersionAndMasksPassword() {
        DatabaseReq req = new DatabaseReq();
        req.setName("pg-prod");
        req.setType("postgresql");
        req.setHost("10.10.0.8");
        req.setPort("5432");
        req.setDatabase("analytics");
        req.setSchema("public");
        req.setVersion("16.2");
        req.setUrl("jdbc:postgresql://10.10.0.8:5432/analytics");
        req.setUsername("bi_reader");
        req.setPassword("secret-pass");
        req.setAdmins(Collections.singletonList("admin"));
        req.setViewers(Collections.singletonList("alice"));

        DatabaseDO entity = DatabaseConverter.convertDO(req);
        DatabaseResp resp = DatabaseConverter.convert(entity);
        DatabaseConverter.maskPassword(resp);

        Assertions.assertEquals("10.10.0.8", resp.getHost());
        Assertions.assertEquals("5432", resp.getPort());
        Assertions.assertEquals("analytics", resp.getDatabase());
        Assertions.assertEquals("public", resp.getSchema());
        Assertions.assertEquals("16.2", resp.getVersion());
        Assertions.assertEquals("bi_reader", resp.getUsername());
        Assertions.assertEquals(DatabaseResp.PASSWORD_MASK, resp.getPassword());
        Assertions.assertNotEquals("secret-pass", resp.getPassword());

        ConnectInfo fromReq = DatabaseConverter.getConnectInfo(req);
        Assertions.assertEquals("10.10.0.8", fromReq.getHost());
        Assertions.assertEquals("5432", fromReq.getPort());
        Assertions.assertEquals("public", fromReq.getSchema());
    }

    @Test
    void legacyConfigJsonWithoutHostPortSchemaDeserializesSafely() {
        DatabaseDO legacy = new DatabaseDO();
        legacy.setId(2L);
        legacy.setName("legacy-mysql");
        legacy.setType("mysql");
        legacy.setConfig("{\"url\":\"jdbc:mysql://127.0.0.1:3306/demo\",\"userName\":\"root\",\"password\":\"enc\"}");

        DatabaseResp resp = DatabaseConverter.convert(legacy);
        Assertions.assertEquals("jdbc:mysql://127.0.0.1:3306/demo", resp.getUrl());
        Assertions.assertEquals("root", resp.getUsername());
        Assertions.assertEquals("127.0.0.1", resp.getHost());
        Assertions.assertEquals("3306", resp.getPort());
        Assertions.assertNull(resp.getSchema());

        DatabaseDO h2Legacy = new DatabaseDO();
        h2Legacy.setId(3L);
        h2Legacy.setName("legacy-h2");
        h2Legacy.setType("h2");
        h2Legacy.setConfig("{\"url\":\"jdbc:h2:mem:test\",\"userName\":\"sa\",\"password\":\"123\"}");

        DatabaseResp h2Resp = DatabaseConverter.convert(h2Legacy);
        Assertions.assertEquals("", h2Resp.getHost());
        Assertions.assertEquals("", h2Resp.getPort());
        Assertions.assertNull(h2Resp.getSchema());
    }
}
