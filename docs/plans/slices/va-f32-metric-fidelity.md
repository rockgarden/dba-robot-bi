# VA-F32 指标管理对齐

状态：实施完成（2027-01-01）；已 commit，未 push。

- 页头计数补已发布数；筛选 segmented 去 sm 密度对齐。
- 表格去 ID 列（英文名后 · #ID），描述列补所属模型，状态改发布态徽标（● 已发布/已下架，真实 isPublish），更新时间去秒。
- 行操作按 mockup 顺序：下架/发布 · 探索 · 编辑 · 删除（探索全员可见，其余管理员门控保留）。
- 复验：typecheck、lint 0 errors、metric 单测 42、e2e metric-editor 10 + p5-market-explore 通过；同条件采集 metric-fidelity-2027-01-01。
