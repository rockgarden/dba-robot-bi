-- ============================================================================
-- One-time idempotent migration script (MySQL 8.0+):
-- Consolidate s2_agent + active s2_chat_app_config rows into whole-bundle
-- immutable snapshots inside s2_agent_version.
--
-- Prerequisites:
--   Apply DDL changes in sql-update-mysql.sql (--20261216) first so that
--   s2_agent_version has `snapshot` MEDIUMTEXT, `remark`, `content_hash`,
--   and `active_flag` / `uk_agent_version_active`.
--
-- Notes:
--   1. Strictly idempotent: agents whose active s2_agent_version already
--      contains `chatAppConfig` are completely untouched (including s2_agent).
--   2. On application startup, AgentVersionMigrationRunner will also verify
--      and backfill canonical SHA-256 `content_hash` values across MySQL/PG/H2.
-- ============================================================================

START TRANSACTION;

-- 1. Identify ONLY agents that do NOT yet have a consolidated active snapshot
DROP TEMPORARY TABLE IF EXISTS tmp_agents_to_migrate;
CREATE TEMPORARY TABLE tmp_agents_to_migrate AS
SELECT
    a.id AS agent_id,
    COALESCE((SELECT MAX(v.version) FROM s2_agent_version v WHERE v.agent_id = a.id), 0) + 1 AS next_version,
    CASE
        WHEN a.visual_config IS NOT NULL
             AND JSON_VALID(a.visual_config)
             AND JSON_TYPE(JSON_EXTRACT(a.visual_config, '$.promptProfile')) = 'STRING'
            THEN JSON_UNQUOTE(JSON_EXTRACT(a.visual_config, '$.promptProfile'))
        ELSE ''
    END AS prompt_profile,
    a.tool_config AS tool_config,
    CASE
        WHEN c.active_apps IS NULL THEN
            CASE
                WHEN a.chat_model_config IS NOT NULL AND JSON_VALID(a.chat_model_config)
                    THEN CAST(a.chat_model_config AS JSON)
                ELSE JSON_OBJECT()
            END
        WHEN a.chat_model_config IS NOT NULL AND JSON_VALID(a.chat_model_config) THEN
            JSON_MERGE_PATCH(CAST(a.chat_model_config AS JSON), c.active_apps)
        ELSE c.active_apps
    END AS merged_chat_app_config,
    COALESCE(NULLIF(a.updated_by, ''), NULLIF(a.created_by, ''), 'system') AS operator_name
FROM s2_agent a
LEFT JOIN (
    SELECT
        agent_id,
        JSON_OBJECTAGG(
            app_key,
            JSON_OBJECT(
                'prompt', COALESCE(prompt, ''),
                'chatModelId', chat_model_id,
                'enable', IF(enable = 1, CAST(TRUE AS JSON), CAST(FALSE AS JSON)),
                'intercept', CASE WHEN intercept IS NULL THEN NULL WHEN intercept = 1 THEN CAST(TRUE AS JSON) ELSE CAST(FALSE AS JSON) END,
                'resultCorrectionEnabled', CASE WHEN result_correction_enabled IS NULL THEN NULL WHEN result_correction_enabled = 1 THEN CAST(TRUE AS JSON) ELSE CAST(FALSE AS JSON) END,
                'temperature', temperature,
                'selfConsistencyNumber', self_consistency_number
            )
        ) AS active_apps
    FROM s2_chat_app_config
    WHERE status = 'active'
    GROUP BY agent_id
) c ON c.agent_id = a.id
WHERE NOT EXISTS (
    SELECT 1
    FROM s2_agent_version v
    WHERE v.agent_id = a.id
      AND v.status = 'active'
      AND JSON_VALID(v.snapshot)
      AND JSON_CONTAINS_PATH(v.snapshot, 'one', '$.chatAppConfig')
);

-- 2. Demote legacy active versions (those without chatAppConfig) to snapshot
UPDATE s2_agent_version v
JOIN tmp_agents_to_migrate t ON t.agent_id = v.agent_id
SET v.status = 'snapshot'
WHERE v.status = 'active';

-- 3. Insert consolidated active whole-bundle snapshot for each agent needing migration
INSERT INTO s2_agent_version (agent_id, version, status, snapshot, remark, content_hash, created_by, created_at)
SELECT
    t.agent_id,
    t.next_version,
    'active',
    CAST(
        JSON_OBJECT(
            'promptProfile', t.prompt_profile,
            'toolConfig', t.tool_config,
            'chatAppConfig', t.merged_chat_app_config
        ) AS CHAR
    ) AS snapshot,
    '存量配置归并迁移' AS remark,
    NULL AS content_hash,
    t.operator_name,
    CURRENT_TIMESTAMP
FROM tmp_agents_to_migrate t;

-- 4. Sync merged active chatAppConfig back into s2_agent ONLY for newly migrated agents
UPDATE s2_agent a
JOIN tmp_agents_to_migrate t ON t.agent_id = a.id
SET a.chat_model_config = CAST(t.merged_chat_app_config AS CHAR)
WHERE t.merged_chat_app_config IS NOT NULL;

DROP TEMPORARY TABLE IF EXISTS tmp_agents_to_migrate;

COMMIT;
