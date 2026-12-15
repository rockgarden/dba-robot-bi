package com.tencent.supersonic.headless.core.adaptor.db;

import com.google.common.collect.Lists;
import com.tencent.supersonic.common.pojo.Constants;
import com.tencent.supersonic.common.pojo.enums.TimeDimensionEnum;
import com.tencent.supersonic.headless.api.pojo.DBColumn;
import com.tencent.supersonic.headless.api.pojo.enums.FieldType;
import com.tencent.supersonic.headless.core.pojo.ConnectInfo;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;

import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;

@Slf4j
public class H2Adaptor extends BaseDbAdaptor {

    @Override
    public String getDateFormat(String dateType, String dateFormat, String column) {
        if (dateFormat.equalsIgnoreCase(Constants.DAY_FORMAT_INT)) {
            if (TimeDimensionEnum.MONTH.name().equalsIgnoreCase(dateType)) {
                return "FORMATDATETIME(PARSEDATETIME(%s, 'yyyyMMdd'),'yyyy-MM')".replace("%s",
                        column);
            } else if (TimeDimensionEnum.WEEK.name().equalsIgnoreCase(dateType)) {
                return "DATE_TRUNC('week',%s)".replace("%s", column);
            } else {
                return "FORMATDATETIME(PARSEDATETIME(%s, 'yyyyMMdd'),'yyyy-MM-dd')".replace("%s",
                        column);
            }
        } else if (dateFormat.equalsIgnoreCase(Constants.DAY_FORMAT)) {
            if (TimeDimensionEnum.MONTH.name().equalsIgnoreCase(dateType)) {
                return "FORMATDATETIME(PARSEDATETIME(%s, 'yyyy-MM-dd'),'yyyy-MM') ".replace("%s",
                        column);
            } else if (TimeDimensionEnum.WEEK.name().equalsIgnoreCase(dateType)) {
                return "DATE_TRUNC('week',%s)".replace("%s", column);
            } else {
                return column;
            }
        }
        return column;
    }

    @Override
    protected List<String> getDBs(ConnectInfo connectionInfo) throws SQLException {
        List<String> schemas = Lists.newArrayList();
        try (Connection connection = getConnection(connectionInfo);
                ResultSet schemaSet = connection.getMetaData().getSchemas()) {
            while (schemaSet.next()) {
                String schema = schemaSet.getString("TABLE_SCHEM");
                if (StringUtils.isNotBlank(schema)
                        && !"INFORMATION_SCHEMA".equalsIgnoreCase(schema)) {
                    schemas.add(schema);
                }
            }
        }
        return schemas;
    }

    @Override
    protected List<String> getTables(ConnectInfo connectionInfo, String schemaName)
            throws SQLException {
        List<String> tablesAndViews = Lists.newArrayList();
        String effectiveSchema = StringUtils.isBlank(schemaName) ? null : schemaName.trim();
        try (Connection connection = getConnection(connectionInfo)) {
            DatabaseMetaData metaData = connection.getMetaData();
            collectTables(metaData, null, effectiveSchema, tablesAndViews);
            // Backward compatibility: if caller passed H2 catalog name (e.g. "semantic"), fallback
            // to querying by catalog.
            if (tablesAndViews.isEmpty() && effectiveSchema != null) {
                collectTables(metaData, effectiveSchema, null, tablesAndViews);
            }
        } catch (SQLException e) {
            log.error("Failed to get H2 tables and views for schema={}", schemaName, e);
        }
        return tablesAndViews;
    }

    private void collectTables(DatabaseMetaData metaData, String catalog, String schemaPattern,
            List<String> out) throws SQLException {
        try (ResultSet resultSet =
                metaData.getTables(catalog, schemaPattern, null, new String[] {"TABLE", "VIEW"})) {
            while (resultSet.next()) {
                String tableSchem = resultSet.getString("TABLE_SCHEM");
                if (schemaPattern == null && "INFORMATION_SCHEMA".equalsIgnoreCase(tableSchem)) {
                    continue;
                }
                String name = resultSet.getString("TABLE_NAME");
                if (StringUtils.isNotBlank(name)) {
                    out.add(name);
                }
            }
        }
    }

    @Override
    protected ResultSet getResultSet(String schemaName, DatabaseMetaData metaData)
            throws SQLException {
        String effectiveSchema = StringUtils.isBlank(schemaName) ? null : schemaName.trim();
        return metaData.getTables(null, effectiveSchema, null, new String[] {"TABLE", "VIEW"});
    }

    @Override
    public List<DBColumn> getColumns(ConnectInfo connectInfo, String catalog, String schemaName,
            String tableName) throws SQLException {
        List<DBColumn> dbColumns = Lists.newArrayList();
        String effectiveSchema = StringUtils.isBlank(schemaName) ? null : schemaName.trim();
        try (Connection connection = getConnection(connectInfo)) {
            DatabaseMetaData metaData = connection.getMetaData();
            // DatabaseServiceImpl defaults empty catalog to db/schemaName; only pass catalog when
            // it explicitly differs from schemaName (e.g. 3-part catalog.schema.table).
            String effectiveCatalog = StringUtils.isNotBlank(catalog)
                    && (effectiveSchema == null || !catalog.trim().equalsIgnoreCase(effectiveSchema))
                            ? catalog.trim()
                            : null;
            collectColumns(metaData, effectiveCatalog, effectiveSchema, tableName, dbColumns);
            // Backward compatibility: if caller passed H2 catalog name as schemaName (e.g.
            // "semantic.singer"), fallback to catalog lookup.
            if (dbColumns.isEmpty() && effectiveSchema != null) {
                collectColumns(metaData, effectiveSchema, null, tableName, dbColumns);
            }
        }
        return dbColumns;
    }

    private void collectColumns(DatabaseMetaData metaData, String catalog, String schemaPattern,
            String tableName, List<DBColumn> out) throws SQLException {
        try (ResultSet columns = metaData.getColumns(catalog, schemaPattern, tableName, null)) {
            while (columns.next()) {
                String tableSchem = columns.getString("TABLE_SCHEM");
                if (schemaPattern == null && "INFORMATION_SCHEMA".equalsIgnoreCase(tableSchem)) {
                    continue;
                }
                String columnName = columns.getString("COLUMN_NAME");
                String dataType = columns.getString("TYPE_NAME");
                String remarks = columns.getString("REMARKS");
                FieldType fieldType = classifyColumnType(dataType);
                out.add(new DBColumn(columnName, dataType, remarks, fieldType));
            }
        }
    }

    @Override
    public String rewriteSql(String sql) {
        return sql;
    }
}
