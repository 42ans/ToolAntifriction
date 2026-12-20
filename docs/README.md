# docs 索引

本仓库的草案、分析、实测记录与交接状态都在这里。README.md 面向外部用户，不放这些内容。

| 文件 | 内容 | 状态 |
| --- | --- | --- |
| [intent.md](intent.md) | 项目定位、问题分类、候选手段、未决问题与交接记录 | 记录，随交接追加 |
| [failure-analysis.md](failure-analysis.md) | 五类失败面的成因分析、可介入位置、候选手段与代价 | 已定稿，结论去向见文末 |
| [shell-context.md](shell-context.md) | 环境知识的两种触达方式、常驻事实清单、触发特征与风险 | 已实现为侦察、注入与诊断 |
| [behavior-plan.md](behavior-plan.md) | 取消、来源标注、长任务后台化与开关的方案与代价 | 已实现，内核修复仍待上游 |
| [implementation.md](implementation.md) | 文件地图与四个关键判断：工具清单来源、取消取回窗口、版本判定、用户目录拒绝 | 与代码同步维护 |
| [hot-update.md](hot-update.md) | 宿主半与浏览器半的重载链路、支持范围、卸载清理与边界 | 随 DSH HMR 约定维护 |
| [limitations.md](limitations.md) | 已知限制，包括 `link:` 安装源码修改后无法立即自动重载 | 有新的通用能力时更新 |
| [handbook.md](handbook.md) | 版本差异手册的字段、检测模式写法与新增条目流程 | 与 `data/handbook.js` 同步维护 |
| [lessons.md](lessons.md) | 真实工具调用事故的经过、机制、防护范围与边界 | 与 `lib/home-guard.js` 同步维护 |
| [status.md](status.md) | 六项能力的实测状态、未实测项与下一步 | 每轮收尾时更新 |
| [release.md](release.md) | 发布步骤、已发布版本与校验记录 | 每次发布时更新 |

新增文档时同步补进本表。
