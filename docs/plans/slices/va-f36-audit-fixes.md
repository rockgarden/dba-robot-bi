# VA-F36 审核修复（高+中）

2027-01-01 对 VA-F28~F35 全量审核后修复：

已修：
- database/llm 默认编辑台一次性守卫（关闭/保存后不重开）
- 画布默认选中一次性、搜索过滤生效
- 指标已发布计数去掉当前页冒充全量
- 恢复 s2-view-toggle 选中态 CSS
- 数据集时间范围按 period/unit 正确生成
- 记忆 ENABLED 锁定只看原状态（不可同表单绕过）
- 数据集卡片点击仅 editable
- 删除 @antv/g6 依赖与 vite 分包规则（lock 待 pnpm install 同步）
- 后端 visualConfig 整体缺失时保留既有配置；H2/PG 加 agent_id 索引

记录未修（低/后续）：
- MySQL agent_id 索引需迁移脚本（CREATE INDEX 无 IF NOT EXISTS）
- 聚合 SQL 真实方言集成测试、memoryCount OpenAPI readOnly、categoryLabel 长度校验
- global.css 覆盖层合并、CSS size 门禁、buildCanvasData 死代码收缩
- 画布链式拓扑分层、边键盘可达；权限 chip 回车精确匹配；CustomEvent 改 props
- MSW fixture 计数一致性、断言补强（画布/启停/记忆保存）
