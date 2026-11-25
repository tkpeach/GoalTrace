# GoalTrace Feedback Engine 设计索引

0.5 已实现本地 P0 反馈闭环。用历史证据改善下一次工作。已有行动从计划推进到归档，反馈引擎在归档时提炼可复用经验，在相似行动开始前召回，并在行动结束后验证效果。

[离线设计报告与原型](feedback-design.html)可直接在浏览器打开。所有演示使用模拟数据，各视图共享同一份会话内存，刷新或点击「重置演示」可恢复初始数据。

| 材料 | 阅读内容 |
| --- | --- |
| [反馈机制](feedback-engine.md) | 三层闭环、反馈生命周期、证据、成熟度和飞轮评价 |
| [界面与交互](feedback-interaction.md) | 工作台、行动创建和归档、演进、日程、Feedback Lab 与仪表盘 |
| [数据与架构](feedback-data-model.md) | 数据、命令、事件、事务、召回和 AI 边界 |
| [实施与验收](feedback-roadmap.md) | P0 至 P2、八项验收、风险和待定设计 |

设计规范以这四份 Markdown 为准。报告由布局、图示和共享原型组成，正文摘取同一份规范。修改设计内容或原型后，在仓库根目录运行以下命令更新可离线使用的成品。

```sh
node design/feedback/build-report.mjs
```

浏览器仅需要生成的 HTML。构建脚本使用 Node.js 内置模块。产品当前实现见 [GoalTrace 项目设计](../goaltrace-design.md)。
