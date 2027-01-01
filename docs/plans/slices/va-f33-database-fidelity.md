# VA-F33 数据源配置对齐

状态：实施完成（2027-01-01）；未 commit、未 push。

- 去 s2-wide-page；默认选中首个可编辑连接并打开编辑台（mockup 形态）。
- 类型徽标大写+语义色（MYSQL primary/CLICKHOUSE warning/STARROCKS success/POSTGRESQL accent）。
- 副标题/创建按钮文案对齐 mockup；更新时间去秒。
- 测试同步：时间形状、默认编辑台导致的定位收窄（unit+e2e）。
- 复验：typecheck、lint 0 errors、e2e database-list 5 passed；database 单测并行跑偶发 1 项时序失败，单独跑通过。
