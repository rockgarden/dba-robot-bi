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
  --username admin --password admin \
  --list-agents

# 查看某个智能助理的历史不可变配置版本
python3 evaluation/agent_eval/run_eval.py \
  --base-url http://localhost:9080 \
  --username admin --password admin \
  --agent-name "多数据集查询助手" \
  --list-versions
```

### 2. 批量测试评估「多数据集查询助手」并采集全链路日志

```bash
python3 evaluation/agent_eval/run_eval.py \
  --base-url http://localhost:9080 \
  --username admin --password admin \
  --agent-name "多数据集查询助手" \
  --questions evaluation/agent_eval/questions.multi_dataset.example.json
```

如需针对某个历史/候选配置版本（例如 `v2`）进行固定版本回归评估：

```bash
python3 evaluation/agent_eval/run_eval.py \
  --base-url http://localhost:9080 \
  --username admin --password admin \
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
| `--outdir` | 自定义输出目录 |

> 注意：全链路日志依赖目标智能助理处于调试开启状态（未开启极简模式，且 `showDebugInfo` 未关闭，默认开启）。若检测到目标助理关闭了调试模式，脚本会在启动时给出明确告警。
