package com.tencent.supersonic.headless.server.service.impl;

import com.alibaba.fastjson.JSONObject;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.google.common.collect.Lists;
import com.tencent.supersonic.auth.api.authentication.utils.UserHolder;
import com.tencent.supersonic.common.pojo.QueryColumn;
import com.tencent.supersonic.common.pojo.User;
import com.tencent.supersonic.common.pojo.enums.AuthType;
import com.tencent.supersonic.common.pojo.enums.EngineType;
import com.tencent.supersonic.common.pojo.exception.InvalidArgumentException;
import com.tencent.supersonic.common.pojo.exception.InvalidPermissionException;
import com.tencent.supersonic.headless.api.pojo.DBColumn;
import com.tencent.supersonic.headless.api.pojo.enums.DataType;
import com.tencent.supersonic.headless.api.pojo.request.DatabaseReq;
import com.tencent.supersonic.headless.api.pojo.request.ModelBuildReq;
import com.tencent.supersonic.headless.api.pojo.request.SqlExecuteReq;
import com.tencent.supersonic.headless.api.pojo.response.DatabaseResp;
import com.tencent.supersonic.headless.api.pojo.response.ModelResp;
import com.tencent.supersonic.headless.api.pojo.response.SemanticQueryResp;
import com.tencent.supersonic.headless.core.adaptor.db.DbAdaptor;
import com.tencent.supersonic.headless.core.adaptor.db.DbAdaptorFactory;
import com.tencent.supersonic.headless.core.pojo.ConnectInfo;
import com.tencent.supersonic.headless.core.utils.JdbcDataSourceUtils;
import com.tencent.supersonic.headless.core.utils.ReadOnlySqlValidator;
import com.tencent.supersonic.headless.core.utils.SqlUtils;
import com.tencent.supersonic.headless.core.utils.SqlVariableParseUtils;
import com.tencent.supersonic.headless.server.persistence.dataobject.DatabaseDO;
import com.tencent.supersonic.headless.server.persistence.mapper.DatabaseDOMapper;
import com.tencent.supersonic.headless.server.pojo.*;
import com.tencent.supersonic.headless.server.service.DatabaseService;
import com.tencent.supersonic.headless.server.service.ModelService;
import com.tencent.supersonic.headless.server.utils.DatabaseConverter;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;

import java.sql.SQLException;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
public class DatabaseServiceImpl extends ServiceImpl<DatabaseDOMapper, DatabaseDO>
        implements DatabaseService {

    @Autowired
    private SqlUtils sqlUtils;

    @Lazy
    @Autowired
    private ModelService datasourceService;

    @Override
    public boolean testConnect(DatabaseReq databaseReq, User user) {
        UserHolder.requireRealUser(user);
        normalizeEngineType(databaseReq);
        if (databaseReq.getId() != null) {
            DatabaseDO databaseDO = getDatabaseDO(databaseReq.getId());
            if (databaseDO == null) {
                throw new InvalidArgumentException("待测试的数据库连接不存在");
            }
            requireDatabaseAdmin(user, databaseDO);
            // 编辑场景留空/占位密码 → 沿用库内既有密文测试(切片 p2-fix-secrets-masking §1)
            if (isSecretPlaceholder(databaseReq.getPassword())) {
                requireSameConnectionTarget(databaseReq, databaseDO);
                databaseReq.setPassword(storedPassword(databaseDO));
            }
        }
        DatabaseResp database = DatabaseConverter.convert(databaseReq);
        return JdbcDataSourceUtils.testDatabase(database);
    }

    @Override
    public DatabaseResp createOrUpdateDatabase(DatabaseReq databaseReq, User user) {
        UserHolder.requireRealUser(user);
        normalizeEngineType(databaseReq);

        DatabaseDO databaseDO = getDatabaseDO(databaseReq.getId());
        if (databaseDO != null) {
            requireDatabaseAdmin(user, databaseDO);
            // 密钥沿用(切片 p2-fix-secrets-masking §1):编辑时 password 缺失/占位符 →
            // 保留库内既有密文,支撑对外脱敏后前端「留空即沿用」的盲输入语义
            if (isSecretPlaceholder(databaseReq.getPassword())) {
                requireSameConnectionTarget(databaseReq, databaseDO);
                databaseReq.setPassword(storedPassword(databaseDO));
            }
            databaseReq.updatedBy(user.getName());
            DatabaseConverter.convert(databaseReq, databaseDO);
            updateById(databaseDO);
            return DatabaseConverter.convertWithPassword(databaseDO);
        }
        if (isSecretPlaceholder(databaseReq.getPassword())) {
            throw new InvalidArgumentException("新建数据库连接必须填写密码");
        }
        databaseReq.createdBy(user.getName());
        databaseDO = DatabaseConverter.convertDO(databaseReq);
        save(databaseDO);
        return DatabaseConverter.convertWithPassword(databaseDO);
    }

    private static void normalizeEngineType(DatabaseReq databaseReq) {
        if (StringUtils.isNotBlank(databaseReq.getDatabaseType())
                && EngineType.OTHER.getName().equalsIgnoreCase(databaseReq.getType())) {
            databaseReq.setType(databaseReq.getDatabaseType());
        }
    }

    /** backend-fix-plan B1-2(审计 #2):带 id 的连接写/测试入口要求对象管理员权限
     * (创建人/admins/超管),防止任意登录者改他人库配置或借沿用机制外带密码。 */
    private void requireDatabaseAdmin(User user, DatabaseDO databaseDO) {
        if (!checkAdminPermission(user, DatabaseConverter.convert(databaseDO))) {
            throw new InvalidPermissionException("没有权限修改该数据库连接");
        }
    }

    /** backend-fix-plan B1-2 一致性守卫:占位/空密码沿用库内密文时,type/url/username
     * 必须与旧记录一致;否则「旧密码+新地址」会把库内真实密码外带给攻击者指定的 JDBC
     * 地址。修改连接信息必须重新输入密码。 */
    private static void requireSameConnectionTarget(DatabaseReq databaseReq,
            DatabaseDO databaseDO) {
        ConnectInfo stored = JSONObject.parseObject(databaseDO.getConfig(), ConnectInfo.class);
        List<String> changed = new ArrayList<>();
        if (stored == null || !StringUtils.equals(databaseReq.getUrl(), stored.getUrl())) {
            changed.add("连接地址");
        }
        if (stored == null || !StringUtils.equals(databaseReq.getUsername(),
                stored.getUserName())) {
            changed.add("用户名");
        }
        if (stored == null || !StringUtils.equalsIgnoreCase(databaseReq.getType(),
                databaseDO.getType())) {
            changed.add("数据库类型");
        }
        if (!changed.isEmpty()) {
            throw new InvalidArgumentException(
                    "修改连接信息(" + String.join("/", changed) + ")需重新输入密码");
        }
    }

    private static boolean isSecretPlaceholder(String password) {
        return StringUtils.isBlank(password) || DatabaseResp.PASSWORD_MASK.equals(password);
    }

    private static String storedPassword(DatabaseDO databaseDO) {
        ConnectInfo connectInfo = JSONObject.parseObject(databaseDO.getConfig(), ConnectInfo.class);
        return connectInfo == null ? null : connectInfo.getPassword();
    }

    @Override
    public List<DatabaseResp> getDatabaseList(User user) {
        List<DatabaseResp> databaseResps = list().stream().map(DatabaseConverter::convert)
                .filter(database -> filterByAuth(database, user, AuthType.VIEWER))
                .sorted(Comparator.comparingLong(DatabaseResp::getId)).collect(Collectors.toList());
        fillPermission(databaseResps, user);
        return databaseResps;
    }

    private void fillPermission(List<DatabaseResp> databaseResps, User user) {
        databaseResps.forEach(databaseResp -> {
            if (databaseResp.getAdmins().contains(user.getName())
                    || user.getName().equalsIgnoreCase(databaseResp.getCreatedBy())
                    || user.isSuperAdmin()) {
                databaseResp.setHasPermission(true);
                databaseResp.setHasEditPermission(true);
                databaseResp.setHasUsePermission(true);
            }
            if (databaseResp.getViewers().contains(user.getName()) || databaseResp.isPublic()) {
                databaseResp.setHasUsePermission(true);
            }
        });
    }

    private boolean filterByAuth(DatabaseResp database, User user, AuthType authType) {
        if (database.isPublic() || user.isSuperAdmin()
                || user.getName().equals(database.getCreatedBy())) {
            return true;
        }
        authType = authType == null ? AuthType.VIEWER : authType;
        switch (authType) {
            case ADMIN:
                return checkAdminPermission(user, database);
            case VIEWER:
            default:
                return checkViewPermission(user, database);
        }
    }

    private boolean checkAdminPermission(User user, DatabaseResp database) {
        List<String> admins = database.getAdmins();
        if (user.isSuperAdmin()) {
            return true;
        }
        if (admins.contains(user.getName()) || database.getCreatedBy().equals(user.getName())) {
            return true;
        }
        return false;
    }

    private boolean checkViewPermission(User user, DatabaseResp database) {
        if (checkAdminPermission(user, database)) {
            return true;
        }
        List<String> viewers = database.getViewers();

        if (viewers.contains(user.getName())) {
            return true;
        }
        return false;
    }

    @Override
    public void deleteDatabase(Long databaseId, User user) {
        DatabaseResp databaseResp = getDatabase(databaseId);
        if (!checkAdminPermission(user, databaseResp)) {
            throw new RuntimeException("没有权限删除该数据库");
        }

        ModelFilter modelFilter = new ModelFilter();
        modelFilter.setDatabaseId(databaseId);
        modelFilter.setIncludesDetail(false);
        List<ModelResp> modelResps = datasourceService.getModelList(modelFilter);
        if (!CollectionUtils.isEmpty(modelResps)) {
            List<String> datasourceNames =
                    modelResps.stream().map(ModelResp::getName).collect(Collectors.toList());
            String message = String.format("该数据库被模型%s使用，无法删除", datasourceNames);
            throw new RuntimeException(message);
        }
        removeById(databaseId);
    }

    @Override
    public DatabaseResp getDatabase(Long id) {
        DatabaseDO databaseDO = getById(id);
        return DatabaseConverter.convertWithPassword(databaseDO);
    }

    @Override
    public DatabaseResp getDatabase(Long id, User user) {
        DatabaseResp databaseResp = getDatabase(id);
        checkPermission(databaseResp, user);
        return databaseResp;
    }

    @Override
    public List<DatabaseResp> getDatabaseByType(DataType dataType) {
        QueryWrapper<DatabaseDO> queryWrapper = new QueryWrapper<>();
        queryWrapper.lambda().eq(DatabaseDO::getType, dataType.getFeature());
        List<DatabaseDO> list = list(queryWrapper);
        return list.stream().map(DatabaseConverter::convertWithPassword)
                .collect(Collectors.toList());
    }

    @Override
    public SemanticQueryResp executeSql(SqlExecuteReq sqlExecuteReq, User user) {
        DatabaseResp databaseResp = getDatabase(sqlExecuteReq.getId());
        if (databaseResp == null) {
            return new SemanticQueryResp();
        }
        checkPermission(databaseResp, user);
        String sql = sqlExecuteReq.getSql();
        sql = SqlVariableParseUtils.parse(sql, sqlExecuteReq.getSqlVariables(),
                Lists.newArrayList());
        return executeSql(sql, databaseResp);
    }

    @Override
    public SemanticQueryResp executeSql(String sql, DatabaseResp databaseResp) {
        ReadOnlySqlValidator.validate(sql, databaseResp.getType());
        return queryWithColumns(sql, databaseResp);
    }

    @Override
    public Map<String, List<DatabaseParameter>> getDatabaseParameters(User user) {
        List<DatabaseResp> databaseList = getDatabaseList(user);

        Map<String, DbParametersBuilder> parametersBuilderMap = DbParameterFactory.getMap();
        Map<String, List<DatabaseParameter>> result = new LinkedHashMap<>();

        // Add all known database parameters
        for (Map.Entry<String, DbParametersBuilder> entry : parametersBuilderMap.entrySet()) {
            if (!entry.getKey().equals(EngineType.OTHER.getName())) {
                result.put(entry.getKey(), entry.getValue().build());
            }
        }
        // Add default parameters for unknown databases
        if (!CollectionUtils.isEmpty(databaseList)) {
            List<String> databaseTypeList = databaseList.stream()
                    .map(databaseResp -> databaseResp.getType()).collect(Collectors.toList());
            DefaultParametersBuilder defaultParametersBuilder = new DefaultParametersBuilder();
            for (String dbType : databaseTypeList) {
                if (!parametersBuilderMap.containsKey(dbType)) {
                    result.put(dbType, defaultParametersBuilder.build());
                }
            }
        }
        // Add the OTHER type at the end
        if (parametersBuilderMap.containsKey(EngineType.OTHER.getName())) {
            result.put(EngineType.OTHER.getName(),
                    parametersBuilderMap.get(EngineType.OTHER.getName()).build());
        }
        return result;
    }

    private SemanticQueryResp queryWithColumns(String sql, DatabaseResp database) {
        SemanticQueryResp queryResultWithColumns = new SemanticQueryResp();
        SqlUtils sqlUtils = this.sqlUtils.init(database);
        log.info("query SQL: {}", StringUtils.normalizeSpace(sql));
        sqlUtils.queryInternal(sql, queryResultWithColumns);
        return queryResultWithColumns;
    }

    private DatabaseDO getDatabaseDO(Long id) {
        return getById(id);
    }

    @Override
    public List<String> getCatalogs(Long id, User user) throws SQLException {
        DatabaseResp databaseResp = getDatabase(id, user);
        DbAdaptor dbAdaptor = DbAdaptorFactory.getEngineAdaptor(databaseResp.getType());
        return dbAdaptor.getCatalogs(DatabaseConverter.getConnectInfo(databaseResp));
    }

    @Override
    public List<String> getDbNames(Long id, String catalog, User user) throws SQLException {
        DatabaseResp databaseResp = getDatabase(id, user);
        DbAdaptor dbAdaptor = DbAdaptorFactory.getEngineAdaptor(databaseResp.getType());
        return dbAdaptor.getDBs(DatabaseConverter.getConnectInfo(databaseResp), catalog);
    }

    @Override
    public List<String> getTables(Long id, String catalog, String db, User user)
            throws SQLException {
        DatabaseResp databaseResp = getDatabase(id, user);
        DbAdaptor dbAdaptor = DbAdaptorFactory.getEngineAdaptor(databaseResp.getType());
        return dbAdaptor.getTables(DatabaseConverter.getConnectInfo(databaseResp), catalog, db);
    }

    @Override
    public Map<String, List<DBColumn>> getDbColumns(ModelBuildReq modelBuildReq)
            throws SQLException {
        Map<String, List<DBColumn>> dbColumnMap = new HashMap<>();
        if (StringUtils.isNotBlank(modelBuildReq.getSql())) {
            List<DBColumn> columns =
                    getColumns(modelBuildReq.getDatabaseId(), modelBuildReq.getSql());
            DatabaseResp databaseResp = getDatabase(modelBuildReq.getDatabaseId());
            DbAdaptor engineAdaptor = DbAdaptorFactory.getEngineAdaptor(databaseResp.getType());
            columns.forEach(c -> c.setFieldType(engineAdaptor.classifyColumnType(c.getDataType())));
            dbColumnMap.put(modelBuildReq.getSql(), columns);
        } else {
            for (String table : modelBuildReq.getTables()) {
                List<DBColumn> columns = getColumns(modelBuildReq.getDatabaseId(),
                        modelBuildReq.getCatalog(), modelBuildReq.getDb(), table);
                dbColumnMap.put(table, columns);
            }
        }
        return dbColumnMap;
    }

    /** 内部服务间调用保留(无对象权限校验,信任链内);REST 入口一律走带 user 变体。 */
    @Override
    public List<DBColumn> getColumns(Long id, String catalog, String db, String table)
            throws SQLException {
        DatabaseResp databaseResp = getDatabase(id);
        catalog = StringUtils.isEmpty(catalog) ? db : catalog;
        return getColumns(databaseResp, catalog, db, table);
    }

    @Override
    public List<DBColumn> getColumns(Long id, String catalog, String db, String table, User user)
            throws SQLException {
        DatabaseResp databaseResp = getDatabase(id, user);
        catalog = StringUtils.isEmpty(catalog) ? db : catalog;
        return getColumns(databaseResp, catalog, db, table);
    }

    public List<DBColumn> getColumns(DatabaseResp databaseResp, String catalog, String db,
            String table) throws SQLException {
        DbAdaptor engineAdaptor = DbAdaptorFactory.getEngineAdaptor(databaseResp.getType());
        return engineAdaptor.getColumns(DatabaseConverter.getConnectInfo(databaseResp), catalog, db,
                table);
    }

    /** 内部服务间调用保留(无对象权限校验,信任链内);REST 入口一律走带 user 变体。 */
    @Override
    public List<DBColumn> getColumns(Long id, String sql) throws SQLException {
        if (sql.endsWith(";")) {
            sql = sql.substring(0, sql.length() - 1);
        }
        String wrapSql = String.format("select * from (%s) a limit 1", sql);
        DatabaseResp databaseResp = getDatabase(id);
        SemanticQueryResp semanticQueryResp = executeSql(wrapSql, databaseResp);
        List<DBColumn> dbColumns = Lists.newArrayList();
        for (QueryColumn queryColumn : semanticQueryResp.getColumns()) {
            DBColumn dbColumn = new DBColumn();
            dbColumn.setColumnName(queryColumn.getBizName());
            dbColumn.setDataType(queryColumn.getType());
            dbColumn.setComment(queryColumn.getComment());
            dbColumns.add(dbColumn);
        }
        return dbColumns;
    }

    @Override
    public List<DBColumn> getColumns(Long id, String sql, User user) throws SQLException {
        if (sql.endsWith(";")) {
            sql = sql.substring(0, sql.length() - 1);
        }
        String wrapSql = String.format("select * from (%s) a limit 1", sql);
        DatabaseResp databaseResp = getDatabase(id, user);
        SemanticQueryResp semanticQueryResp = executeSql(wrapSql, databaseResp);
        List<DBColumn> dbColumns = Lists.newArrayList();
        for (QueryColumn queryColumn : semanticQueryResp.getColumns()) {
            DBColumn dbColumn = new DBColumn();
            dbColumn.setColumnName(queryColumn.getBizName());
            dbColumn.setDataType(queryColumn.getType());
            dbColumn.setComment(queryColumn.getComment());
            dbColumns.add(dbColumn);
        }
        return dbColumns;
    }

    private void checkPermission(DatabaseResp databaseResp, User user) {
        if (databaseResp.isPublic()) {
            return;
        }
        List<String> admins = databaseResp.getAdmins();
        List<String> viewers = databaseResp.getViewers();
        if (!admins.contains(user.getName()) && !viewers.contains(user.getName())
                && !databaseResp.getCreatedBy().equalsIgnoreCase(user.getName())
                && !user.isSuperAdmin()) {
            String message = String.format("您暂无当前数据库%s权限, 请联系数据库创建人:%s开通", databaseResp.getName(),
                    databaseResp.getCreatedBy());
            throw new RuntimeException(message);
        }
    }
}
