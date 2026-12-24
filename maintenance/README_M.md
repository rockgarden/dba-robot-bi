# 代码库维护

## 冗余库分析

### 使用方式

```bash
# 基本使用
python audit_deps.py /path/to/supersonic

# 加 JSON 报告
python audit_deps.py /path/to/supersonic --json audit.json

# 只跑 S1+S2+S4（跳过 jdeps，快一点）
python audit_deps.py /path/to/supersonic --no-jdeps

# 只做 class 归属（跳过 mvn analyze，极快，但少了官方字节码信号）
python audit_deps.py /path/to/supersonic --no-analyze --no-jdeps
```

### 已知边界

| 边界                                      | 说明                                                                                                                                                  |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **反射 / `Class.forName` / SPI**          | `dependency:analyze` 和 `jdeps` 都基于字节码，无法识别字符串反射。命中 `C` 级时要人工看是否是 JDBC 驱动或 SPI 提供者                                  |
| **多模块聚合**                            | `mvn dependency:analyze` 在聚合根跑时输出是 reactor 聚合结果。要**精确到单模块**，需对每个子模块单独跑（或改用 `dependency:analyze-report` 输出 XML） |
| **`jdeps` 需要已编译**                    | 脚本假设 `target/classes` 存在；没编译时 S3 信号缺失，不影响 S1/S2/S4                                                                                 |
| **pom 打包的空壳（starter/BOM）**         | `dependency:analyze` 通常能正确标为 `unused declared`；BOM 类依赖在 `dependencyManagement` 里的不该删，需人工结合 `packaging == pom` 过滤             |
| **jar 无 `pom.properties`（shade 重打）** | 会被 `build_class_index` 跳过并打 WARN，避免 g:a 被猜测污染                                                                                           |

### 落地建议

1. **看 A 级**：三信号一致为“未使用”，逐条对照 `mvn dependency:analyze` 原始输出确认后删除
2. **看 B 级**：`used undeclared` 是最高价值修复——补显式声明，消除传递依赖脆弱性
3. **看 C 级**：官方说未用但 import/jdeps 有命中，重点检查反射、SPI、starter 传递
4. **看“声明 ≠ 使用”清单**：传递依赖隐患，直接反映“模块 A 声明的依赖被模块 B 拿来用”的结构性问题
5. **删依赖后**：`mvn test` 兜底，不要跳过验证
