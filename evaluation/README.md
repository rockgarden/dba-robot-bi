# 评测流程

## 1. 智能助理批量测试评估与全链路日志采集（推荐）

详见 [agent_eval/README.md](agent_eval/README.md)。支持针对指定智能助理（如「多数据集查询助手」）及可选不可变配置版本，按用户自定义数据集问题清单批量执行并采集每题全链路调试日志（`debugTrace`）：

```bash
python3 evaluation/agent_eval/run_eval.py \
  --base-url http://localhost:9080 \
  --username admin --password 123456 \
  --agent-name "多数据集查询助手" \
  --questions evaluation/agent_eval/questions.multi_dataset.example.json
```

## 2. DuSQL 经典 SQL 准确率评测

1. 正常启动项目(必须包括LLM服务)
2. 执行evalution.sh脚本，主要包括构建表数据、数据建模、获取模型预测结果，执行对比逻辑。可以在命令行看到执行准确率，错误case会写到同目录的error_case.json文件中。

# 评测意义

制定评测工具方便supersonic快速对接其他大模型、更改参数配置，对于评估提示词、代码更改所带来的影响至关重要，可以帮助我们了解这些变化是否会提高或降低准确率、响应速度。
