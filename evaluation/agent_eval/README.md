# 智能助理批量测试评估与全链路日志采集（`agent_eval`）

对指定智能助理（如「多数据集查询助手」）按用户自定义问题清单进行端到端批量测试评估，并自动采集每个问题的**全链路调试日志**（`GET /api/chat/query/{queryId}/debugTrace`），生成汇总评估报告与逐题全链路 Trace（JSON + 可读 Markdown）。

- 仅依赖 Python 3 标准库（无需额外安装三方包）。
- 完整走真实 Web 问答链路：`parse` -> `execute` / `executeDecomposed` ->（可选轮询 `getExecuteSummary`）-> `debugTrace`。
- 支持 `--agent-version` 指定 `s2_agent_version` 不可变快照版本进行隔离回归评估（后端固定版本评估自动跳过记忆写入）。

## 快速开始

### 1. 查看可用智能助理与版本

```bash
python3 evaluation/agent_eval/run_eval.py \
  --base-url http://localhost:9080 \
  --username admin --password 123456 \
  --list-agents

# 查看某个智能助理的历史不可变配置版本
python3 evaluation/agent_eval/run_eval.py \
  --base-url http://localhost:9080 \
  --username admin --password 123456 \
  --agent-name "多数据集查询助手" \
  --list-versions
```

### 2. 批量测试评估「多数据集查询助手」并采集全链路日志

```bash
python3 evaluation/agent_eval/run_eval.py \
  --base-url http://localhost:9080 \
  --username admin --password 123456 \
  --agent-name "多数据集查询助手" \
  --questions evaluation/agent_eval/questions.multi_dataset.example.json
```

```powershell
$args = @(
  "evaluation/agent_eval/run_eval.py",
  "--base-url", "http://localhost:9080",
  "--username", "admin",
  "--password", "123456",
  "--agent-name", "多数据集查询助手",
  "--questions", "evaluation/agent_eval/questions.multi_dataset.example.json"
)
python @args
```


如需针对某个历史/候选配置版本（例如 `v2`）进行固定版本回归评估：

```bash
python3 evaluation/agent_eval/run_eval.py \
  --base-url http://localhost:9080 \
  --username admin --password 123456 \
  --agent-name "多数据集查询助手" \
  --agent-version 2 \
  --questions evaluation/agent_eval/questions.multi_dataset.example.json
```

### 3. 离线冒烟检查（不访问服务）

用于验证问题清单格式及查看输出报告结构：

```bash
python3 evaluation/agent_eval/run_eval.py --dry-run \
  --questions evaluation/agent_eval/questions.multi_dataset.example.json
```

## 问题清单配置方式

问题清单由用户根据自己数据集自由配置，支持 **JSON** 和 **纯文本（`.txt` / `.md`）** 两种格式，也支持通过 `--question` 直接在命令行传入。

### 方式 A：JSON 配置（推荐，支持按数据集分组与可选断言）

参考 [questions.multi_dataset.example.json](questions.multi_dataset.example.json)：

```json
{
  "agentName": "多数据集查询助手",
  "datasets": [
    {
      "dataset": "超音数数据集",
      "questions": [
        "近7天超音数各部门的访问次数分别是多少？",
        {
          "id": "S2-02",
          "question": "最近14天 sales 部门的人均访问次数和总停留时长？",
          "tags": ["multi-metric"],
          "expected": {
            "query_state": "SUCCESS",
            "min_rows": 1,
            "sql_contains": ["sales"]
          }
        }
      ]
    },
    {
      "dataset": "企业财报/收入数据集",
      "questions": [
        {
          "id": "BIZ-01",
          "question": "2024年哪些公司的收入超过250亿？按从高到低排序。",
          "expected": {
            "query_state": "SUCCESS",
            "sql_contains": ["ORDER BY"]
          }
        }
      ]
    }
  ]
}
```

可选 `expected` 断言字段（均可选，不写时默认校验 `parse` 完成、`execute` 返回 `SUCCESS` 且 `debugTrace` 无 `FAILED` 阶段）：

| 字段 | 说明 |
| --- | --- |
| `query_state` | 期望执行状态，如 `SUCCESS` 或 `SHORT_CIRCUIT`（前置拦截短路） |
| `biz_status` | 期望业务状态：`NONE` / `NON_DATA_QUERY` / `OUT_OF_SCOPE` / `NEED_CLARIFICATION` |
| `query_mode` | 期望查询模式，如 `LLM_S2SQL` / `PLAIN_TEXT` |
| `decomposed` | 布尔值，是否期望触发多数据集拆解 |
| `dataset_id` / `dataset_contains` | 期望命中的数据集 ID 或名称关键字 |
| `min_rows` / `max_rows` | 期望返回行数的下界 / 上界 |
| `sql_contains` | 期望生成 SQL 包含的关键字列表（忽略大小写） |
| `text_contains` | 期望文本回复 / 数据解读包含的关键字列表（忽略大小写） |
| `rows` | **Layer 2** 静态标准结果行（`List[Dict]`） |
| `gold_s2sql` / `gold_dataset_id` | **Layer 2** 标准语义 SQL（调用 `POST /api/semantic/query/sql` 获取标准结果集） |
| `gold_sql` / `gold_database_id` | **Layer 2** 标准物理 SQL（调用 `POST /api/semantic/database/executeSql` 获取标准结果集） |
| `compare` | **Layer 2** 结果集比对选项（`mode`、`ordered`、`subset`、`allow_extra_columns`、`abs_tol`、`rel_tol`、`case_sensitive`、`column_mapping`、`ignore_columns`） |
| `semantic_rubric` | **Layer 3** 业务语义评分要点，注入 LLM-as-a-Judge 提示词中作为核验依据 |

### 三层自动正确性评估口径

评估管线采用三层正交判定（综合 `passed`、各层状态独立记录与汇总）：

1. **Layer 1 · 链路健康与规则断言（`exec_passed`）**：校验 parse/execute/executeDecomposed/debugTrace 无报错、无非预期前置拦截、拆解非 `PARTIAL`，以及可选规则断言。
2. **Layer 2 · 确定性结果集与数值校验（`gt_eval`）**：零 LLM 成本，按优先级读取 `expected.rows`、`expected.gold_s2sql`、`expected.gold_sql`，做类型/千分位/百分比/午夜日期归一化、浮点容差与列对齐（`auto` / `exact_columns` / `values_only`）。
3. **Layer 3 · LLM-as-a-Judge 语义裁判（`judge_eval`）**：从 `intent_and_dataset`、`sql_semantics`、`numerical_and_result`、`answer_faithfulness` 4 个维度给出 `PASS | PARTIAL | FAIL | UNCERTAIN` 与 `0-100` 分。

#### Ground Truth 数值校验配置示例

```json
{
  "id": "BIZ-01",
  "question": "2024年哪些公司的收入超过250亿？按从高到低排序。",
  "expected": {
    "query_state": "SUCCESS",
    "gold_sql": "SELECT company_name, revenue FROM company_revenue WHERE year = 2024 AND revenue > 25000000000 ORDER BY revenue DESC",
    "gold_database_id": 1,
    "compare": {
      "mode": "auto",
      "ordered": true,
      "abs_tol": 0.01,
      "rel_tol": 0.001
    },
    "semantic_rubric": "需筛选 2024 年收入 > 250 亿并按收入从高到低排序。"
  }
}
```

#### 启用 LLM-as-a-Judge 语义裁判

```bash
# 1. 复制模板并填写密钥（judge_config.local.json 已加入 .gitignore）
cp evaluation/agent_eval/judge_config.example.json evaluation/agent_eval/judge_config.local.json

# 2. 运行评估并启用语义裁判
python3 evaluation/agent_eval/run_eval.py \
  --base-url http://localhost:9080 \
  --username admin --password 123456 \
  --agent-name "多数据集查询助手" \
  --questions evaluation/agent_eval/questions.multi_dataset.example.json \
  --judge-config evaluation/agent_eval/judge_config.local.json \
  --judge-mode on

# 3. 离线 dry-run 冒烟（自动使用本地 StubJudgeClient）
python3 evaluation/agent_eval/run_eval.py \
  --dry-run --judge-mode on \
  --questions evaluation/agent_eval/questions.multi_dataset.example.json
```

也支持通过环境变量配置裁判模型：`EVAL_JUDGE_BASE_URL`、`EVAL_JUDGE_API_KEY`、`EVAL_JUDGE_MODEL`。

### 多轮对话（`turns` / `session`）与按标签子集筛选

在 JSON 问题清单中，可通过 `"turns"` 数组定义同一会话内的多轮对话（展开为 `<id>-T1`、`<id>-T2`...，自动共享同一临时会话并按序串行执行，即便 `--concurrency > 1` 也不会打乱轮次或污染其他用例）：

```json
{
  "id": "MT-01",
  "session": "MT-01",
  "tags": ["multi-turn", "rewrite"],
  "turns": [
    { "question": "2024年各公司的营收和利润是多少？" },
    { "question": "只看总部在加州的" },
    { "question": "再对比一下它们2023年的数据" }
  ]
}
```

[questions.multi_dataset.example.json](questions.multi_dataset.example.json) 已内置 20 个场景（共 22 条评估项），可通过 `--tags` 按场景定向回归：

```bash
# 仅跑核心冒烟子集
python3 evaluation/agent_eval/run_eval.py --username admin --password 123456 --agent-name "多数据集查询助手" --questions evaluation/agent_eval/questions.multi_dataset.example.json --tags smoke

# 专项测试多候选分歧 / 异常自愈与防误纠 / 多轮改写 / 跨数据集拆解 / 边界拒答
python3 evaluation/agent_eval/run_eval.py ... --tags multi-candidate
python3 evaluation/agent_eval/run_eval.py ... --tags self-heal
python3 evaluation/agent_eval/run_eval.py ... --tags multi-turn
python3 evaluation/agent_eval/run_eval.py ... --tags decompose
python3 evaluation/agent_eval/run_eval.py ... --tags edge
```

### 方式 B：纯文本配置（`.txt` / `.md`，最简写法）

每行一个问题，`# 数据集名` 作为数据集分组标题：

```text
# 超音数数据集
近7天超音数各部门的访问次数分别是多少？
最近14天 sales 部门的人均访问次数和总停留时长？

# 企业财报/收入数据集
2024年哪些公司的收入超过250亿？按从高到低排序。
```

## 输出产物

每次运行默认输出到 `evaluation/agent_eval/outputs/run_<助理名>_<时间戳>/`（已加入 `.gitignore`）：

```text
outputs/run_多数据集查询助手_20261216_230000/
├── summary.md          # 汇总评估报告（通过率、耗时分布、逐题表与全链路日志跳转链接）
├── summary.json        # 机器可读汇总数据
└── traces/
    ├── S2-01.md        # 人类可读全链路调试日志（树状阶段、耗时、SQL、LLM I/O、错误节点）
    ├── S2-01.json      # 完整原始 JSON（parse + execute + QueryDebugTraceResp 全量节点）
    ├── S2-02.md
    ├── S2-02.json
    ├── BIZ-01.md
    └── BIZ-01.json
```

## 常用参数

| 参数 | 说明 |
| --- | --- |
| `--base-url` | 服务地址（默认读取 `evaluation/config/config.yaml`） |
| `--username` / `--password` / `--token` | 鉴权方式（支持 `SUPERSONIC_USERNAME` / `SUPERSONIC_PASSWORD` / `SUPERSONIC_TOKEN` 环境变量） |
| `--agent-name` / `--agent-id` | 目标智能助理名称或 ID |
| `--agent-version` | 固定评估的不可变配置版本号（留空使用当前激活版本） |
| `--questions` / `--question` | 问题清单文件或命令行单题追加 |
| `--cases` / `--datasets` / `--tags` | 按用例 ID、数据集或标签过滤执行 |
| `--concurrency` | 并发度（默认 `1`） |
| `--shared-chat` | 所有问题复用同一会话（默认每题独立临时会话，结束后自动删除） |
| `--keep-chat` | 保留临时会话，方便在 Web 界面继续查看 |
| `--omit-llm-io` | 在 Markdown 日志中省略超长 LLM Prompt/Response（JSON 中仍完整保留） |
| `--skip-gt` | 跳过 Layer 2 Ground Truth 结果集与数值比对 |
| `--judge-config` | LLM-as-a-Judge 配置文件 JSON（格式同 `model_eval`） |
| `--judge-mode` | 语义裁判模式：`auto`（默认，有配置则开启）/ `on` / `missing_gt` / `off` |
| `--judge-min-score` | 语义裁判通过最低分（默认 `80`） |
| `--judge-advisory` | 仅记录裁判结果与分数，不影响用例 `passed` 和退出码 |
| `--outdir` | 自定义输出目录 |

> 注意：全链路日志依赖目标智能助理处于调试开启状态（未开启极简模式，且 `showDebugInfo` 未关闭，默认开启）。若检测到目标助理关闭了调试模式，脚本会在启动时给出明确告警。
