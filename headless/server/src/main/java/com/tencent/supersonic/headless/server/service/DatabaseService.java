package com.tencent.supersonic.headless.server.service;

import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.headless.api.pojo.DBColumn;
import com.tencent.supersonic.headless.api.pojo.enums.DataType;
import com.tencent.supersonic.headless.api.pojo.request.DatabaseReq;
import com.tencent.supersonic.headless.api.pojo.request.ModelBuildReq;
import com.tencent.supersonic.headless.api.pojo.request.SqlExecuteReq;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.api.pojo.response.SemanticQueryResp;
import com.tencent.supersonic.headless.server.pojo.DatabaseParameter;

import java.sql.SQLException;
import java.util.List;
import java.util.Map;

public interface DatabaseService {

    SemanticQueryResp executeSql(String sql, DatabaseResp databaseResp);

    List<DatabaseResp> getDatabaseByType(DataType dataType);

    SemanticQueryResp executeSql(SqlExecuteReq sqlExecuteReq, User user);

    DatabaseResp getDatabase(Long id, User user);

    DatabaseResp getDatabase(Long id);

    Map<String, List<DatabaseParameter>> getDatabaseParameters(User user);

    boolean testConnect(DatabaseReq databaseReq, User user);

    DatabaseResp createOrUpdateDatabase(DatabaseReq databaseReq, User user);

    List<DatabaseResp> getDatabaseList(User user);

    void deleteDatabase(Long databaseId, User user);

    List<String> getCatalogs(Long id, User user) throws SQLException;

    List<String> getDbNames(Long id, String catalog, User user) throws SQLException;

    List<String> getTables(Long id, String catalog, String db, User user) throws SQLException;

    Map<String, List<DBColumn>> getDbColumns(ModelBuildReq modelBuildReq) throws SQLException;

    /** 内部服务间调用保留(无对象权限校验);REST 入口一律走带 user 变体(B1-2)。 */
    List<DBColumn> getColumns(Long id, String catalog, String db, String table) throws SQLException;

    /** 内部服务间调用保留(无对象权限校验);REST 入口一律走带 user 变体(B1-2)。 */
    List<DBColumn> getColumns(Long id, String sql) throws SQLException;

    List<DBColumn> getColumns(Long id, String catalog, String db, String table, User user)
            throws SQLException;

    List<DBColumn> getColumns(Long id, String sql, User user) throws SQLException;
}
