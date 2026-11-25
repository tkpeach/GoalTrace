# 数据与技术架构

## 当前实现和集成决策

运行业务基线为 0.5.0。app/model.js 使用 Goal 与 Plan 两类节点和共享 Action，行动有计划日期、进展、总结和状态历史。app/store.js 在 SQLite 单行 JSON 快照上校验工作区 revision，app/server.js 暴露本机快照、命令与导入预览。public/workspace.js 管理看板和状态确认。0.5 在同一快照中加入 Feedback、Application、Validation、追加事件及命令回执。独立 Session、Calendar、Outcome、Contribution、版本化目标及领域事件总线属于目标设计。

保留目标两层结构。需求参考中的 Milestone 先作为 Plan 的阶段属性或验收条件，升级为目标节点需要独立设计决策。现有归档要有原因，首次归档要有实际结果，再次归档要追加结果。Feedback 为可选扩展，从此主流程取来源并提供管理操作。现有下一轮计划草稿与新修订建议各有用途，前者产生新计划，后者经确认才修改原计划。

## 实体和关键关系

| 对象 | 最小字段及约束 |
| --- | --- |
| Observation | 稳定 ID，行动或执行记录来源，事实，发生时间，证据引用。补正追加记录。 |
| Outcome 与 Contribution | 成果带来源行动、证据和交付状态。贡献单独连接成果、计划或目标及验收项，记录待确认、获确认和验收影响。 |
| Feedback 与 FeedbackVersion | 资产 ID 与当前版本指针。版本号、事实引用、建议、假设、适用与排除条件、成熟度、变化理由。历史版本不可覆盖。 |
| FeedbackSource | 连接反馈或版本与 Observation、Action、Outcome、Session，保留来源版本或证据引用。 |
| Application | 被采用的版本 ID、计划或行动 ID、时间、上下文、实际采用方式和变更前后快照。推荐与采用是独立记录。 |
| Validation | 对一次采用的评价、时间、证据、限制和去向。允许多次观察，保留旧记录。 |
| RevisionProposal | 目标或计划稳定 ID、预期版本、可审阅差异、来源证据、决策与接受时间。 |
| Playbook | 可复用流程、模板或自动化的版本，保留来源反馈版本和使用记录。 |

P0 可把适用条件和来源作为版本内结构字段，无需为每种对象开独立表。过去的行动历史、当时采用的版本、新评价和当下的资产认知各自可查。工作区格式 1 或 2 在事务内迁移到格式 3，历史记录随原对象保存。旧客户端拒绝打开格式 3。采用记录对同一行动与版本唯一，带同一操作 ID 和相同内容的重试从回执返回原结果。

## 命令与领域事件

| 命令或提交时机 | 结果和事件 |
| --- | --- |
| 现有 saveAction、move、addProgress、saveSummary | ActionCreated、ActionStarted、ActionReviewed、ActionArchived 等已提交事实。SessionRecorded 随执行时段扩展。 |
| ProposeFeedback、ConfirmFeedback、ReviseFeedback、SuspendFeedback | 提炼或版本变化，保留 FeedbackProposed、FeedbackConfirmed、FeedbackRevised、FeedbackSuspended。 |
| 有意呈现一组推荐 | FeedbackRecommended，按同一场景批次去重。用户忽略可记录 FeedbackDismissed，普通渲染不记事件。 |
| ApplyFeedback、ValidateFeedback | FeedbackApplied、FeedbackValidated，事务提交时同时保存采用或验证、版本与行动变化。 |
| ProposeRevision、AcceptRevision | 产生提议与接受或更新事件。接受前校验目标版本，提交后添加 Evolution 条目。 |
| 确认成果贡献或固化方法 | OutcomeCreated、ContributionAccepted、PlaybookCreated、PlaybookRevised、AutomationProposed 按阶段接入。 |

建议事件信封记录 eventId、type、occurredAt、aggregateId、version、operationId 和 evidenceRefs。正文及原始日志留在业务数据文件，事件仅存必要引用。P0 用现有事务同时写快照、相关记录和追加事件，成功提交后通知只读统计，失败回滚。未来需要可靠异步分发时可在同一事务加 outbox。无需重放全仓状态。

## 模块职责

Event Core 提供已提交的行动生命周期事件。Extractor 从归档事实生成候选。Store 管反馈、版本和证据。Matcher 检索并排序。Injector 在固定节点给出建议和解释。Evaluator 保存验证并产生修订信号。Distiller 形成流程与模板。Advisor 负责目标与计划修订候选。Analytics 从本地事实及事件生成趋势和样本提示。

沿用 Node.js 和 SQLite。推荐走只读查询，采用、归档和验证走现有命令事务。先分离模型内职责，通过薄接口访问存储。向量库、图数据库、微服务、Agent 和完整 Event Sourcing 都属于按需扩展。

## 规则召回和 AI 边界

先排除停用、明确不适用和无访问权限的资产。按工作类型、标签、具体计划、目标、相似事实与证据质量分层排序。P0 用共享标签或至少两个去除常见词后的标题词触发，随后考虑同计划、已记录的效果和新近版本。保留冲突证据和上下文差异。只显示达到相关性阈值的 1–3 条，说明匹配原因并对忽略结果降噪。近期相似任务估时先做可解释统计，样本不足时显示数量与不确定性。以后可接 SQLite FTS、语义召回、去重与冲突识别。

AI 可辅助提炼候选、提取适用条件、识别重复模式、生成复盘和修订建议。任何建议都带来源，并由人工或清晰的现有规则确认。原始事实、计划改写、经验有效性、成熟度和自动化执行需要独立授权。本地敏感内容进入外部处理前，应先明确授权范围和数据最小化规则。
