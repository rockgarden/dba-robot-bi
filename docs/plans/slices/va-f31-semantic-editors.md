# VA-F31 语义建模编辑器对齐

状态：实施完成（2027-01-01）；未 commit、未 push。

## 已确认决策
1. 画布按 mockup 重做为模型关系卡片（240x104 卡、join 虚线边+条件标签、右侧选中详情、默认选首模型、下线虚线半透明）；字段级节点不再展示，新建关系/边点击编辑保留。
2. 数据集/模型编辑器保持独立路由页，只对齐版式密度，不嵌回工作区右栏。
3. 数据集查询设置保留真实三件套（模式/数值/单位+Limit），不照抄 mockup 假下拉。
4. 模型向导保留「构建方式」一步（SQL 脚本真实能力）。

## 其他
- 模型详情去掉工具栏重复「创建指标」，保留页头主操作。
- 画布检查器补模型描述。

## 复验
- 同条件采集：dataset-editor/model-detail/canvas/wizard（goal workspace semantic-fidelity-2027-01-01）。
- typecheck 通过；lint 0 errors、8 既有 warnings；e2e model-directory+domain+dataset-editor 26 passed（画布断言同步为关系卡片）。
