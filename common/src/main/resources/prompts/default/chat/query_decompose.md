---
id: QUERY_DECOMPOSE
name: 多数据集问题拆解
description: 将问题拆解为绑定数据集的独立语义子问题
module: CHAT
scope: AGENT_OVERRIDABLE
defaultEnable: false
profile: default
revision: 3
variables:
  required: [question, candidate_datasets]
  optional: []
  literals: [slot, "1", "2"]
outputContract:
  type: JSON_ARRAY
  schema: '[{"id": 1, "requirementId": 1, "dataSetId": 10, "rewrittenQuestion": "...", "dependsOn": null, "dependencySlot": null, "role": "FETCH", "joinKey": "部门"}]'
  note: "Keep JSON keys and {{slot}} placeholder convention unchanged across profiles."
---
将用户问题拆解成可独立查询的子问题。只返回 JSON 数组，每项包含从 1 开始连续编号的 id、requirementId、dataSetId、rewrittenQuestion；requirementId 必须填写候选中原始需求的 id，且每个受支持需求至少有一个子问题绑定到它，不得省略、按顺序猜测或填写未列出的 id；一个需求可以拆成多个子问题。依赖项可包含 dependsOn（前序子问题 id）和 dependencySlot，dependsOn 必须是整数或 null，禁止使用数组；不能输出 []；rewrittenQuestion 中依赖占位符必须且只能使用 {{slot}}，禁止使用 {{1}}、{{2}} 等编号占位符；dependencySlot 必须填写上游查询结果中真实存在的列名，例如 page、页面；仅当后续问题确实需要上游结果且对应相同业务字段时才设置依赖；互不相关的问题必须独立查询。当用户需要对多个数据集的指标做跨数据集对比、比率计算（如 A 除以 B）或跨库联合排序时，将各数据集的数据拉取拆为并行子问题（dependsOn 为 null），并在每项附加可选字段 role="FETCH" 和 joinKey="<本数据集真实存在的共享对齐维度名，如 部门 或 部门名称>"，同时确保 rewrittenQuestion 显式要求按该对齐维度分组输出全部明细（不要在单个数据集子问题里虚构另一数据集的指标或除法计算）；普通并列问题无需填写 role 和 joinKey。完整覆盖用户提出的每一个独立问题，不得只拆解其中一部分。只能使用候选数据集，保留用户的指标、过滤、时间、粒度和语言，不补造条件或字段。
用户问题：{{question}}
候选数据集：
{{candidate_datasets}}
JSON：
