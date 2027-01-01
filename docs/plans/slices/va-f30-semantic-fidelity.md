# VA-F30 语义建模工作区高精度对齐

状态：工作区四页签实施完成（2027-01-01）；已 commit，未 push。编辑器（数据集编辑/模型详情/画布/向导）为下一切片。

## 范围与决策
- 左树：域名完整显示（编辑/删除改悬停浮层不占行宽，无子域不留折叠占位，emoji 图标去底框）；按 Ryan 指示去掉「N集/N模」计数标签。
- 面包屑补「首页」；页头标题「语义建模 / [图标] 域名」+ 统计 pill，主操作移页头右上角随页签变（创建数据集/创建模型/新增术语聚焦快速添加/保存权限，权限 dirty 徽标随迁页头，底部保存条移除）。
- 数据集卡：#ID、英文名下置、关联模型 chips（模型名由 getAllModelByDomainId 关联）、指标/维度数、时间范围与 Limit（queryConfig.aggregateTypeDefaultConfig 真实字段）、页脚设置/删除、整卡可点、开关启停；表格列改为 ID/名称·英文名/关联模型与规模/状态/更新信息/操作。
- 模型表：名称·英文名合并列，去创建人列；数据源名与维度/指标计数后端 ModelResp 无字段，不伪造。
- 术语：去标题与快速添加底框，输入收窄；搜索保留（后端 queryKey 真实能力）。
- 页签计数色固定：数据集 primary、模型/术语 muted。

## 复验（2027-01-01）
- 同条件采集四页签 + Dark + mobile：files/semantic-fidelity-2027-01-01（goal workspace）。
- typecheck 通过；lint 0 errors、8 既有 warnings；domain/model 单测 72 passed；build 通过；size 全部通过；e2e domain + model-directory 18 passed（同步：树行悬停编辑/删除、数据集开关启停、权限页头保存）。
