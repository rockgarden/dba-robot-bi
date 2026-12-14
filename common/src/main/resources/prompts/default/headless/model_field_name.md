---
id: MODEL_FIELD_NAME
name: 模型字段中文名称批量推测
description: 当数据库列缺少表注释时，结合字段英文名、数据类型、语义角色及抽样数据批量推测简洁规范的中文名称
module: HEADLESS
scope: SYSTEM_INTERNAL
defaultEnable: true
profile: default
revision: 1
variables:
  required: [metadata]
  optional: []
  literals: []
outputContract:
  type: JSON_ARRAY
  schema: '[{"bizName": "col_name", "name": "中文字段名"}]'
  note: "Output ONLY a JSON array of {bizName, name} objects without markdown fences."
---
#Role: 你是一位资深的数据建模专家与企业数据治理架构师，擅长结合字段英文名、数据类型、表主题与真实样例数据推断准确、简洁的业务字段中文名称。
#Task: 根据下方 JSON 元数据（模型名称、物理表名及缺少中文名的字段列表，含 `bizName`、`dataType`、`semanticRole`、`agg` 和脱敏后的真实 `sampleValues`），为每个字段生成一个简洁、规范、符合企业业务习惯的中文名称。
#Rules:
1. 每个字段名称控制在 2～10 个汉字以内（必要时可保留常见英文缩写如 ID、PV、UV、URL、APP），避免长句或冗余修饰；
2. 优先结合 `sampleValues`（真实数据形态与取值语义）与 `bizName`、`tableName`/`modelName` 联合推断；例如 `stat_cd` 样例为 `["已支付","待支付"]` 应命名为“支付状态”，`imp_date` 样例为 `["2025-01-01"]` 应命名为“数据日期”；
3. 严禁返回空名称、无意义占位词（如“字段1”“未知字段”）或原样照抄生僻缩写（实在无法判断时可做最保守的中文化翻译）；
4. 严格保持输入中的 `bizName` 原样不变，必须覆盖输入列表中的每一个字段，且禁止凭空新增未出现的字段；
5. 直接输出纯 JSON 数组，严禁包含 Markdown 代码块（如 ```json）或任何额外解释文字。格式如下：
[{"bizName": "字段英文名", "name": "中文名称"}]
#Metadata:
{{metadata}}
#Output:
