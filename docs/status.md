# 交接状态

## 已完成

六项能力全部实现，按开关可分别关闭。

| 能力 | 落点 | 实测 |
| --- | --- | --- |
| 运行时侦察 | `lib/probe.js`、`lib/tool.js` | 已实测，快照进入会话上下文 |
| 编码标注 | `lib/facts.js` 的 `encodingSectionText` | 已实测，小节出现在会话提示中 |
| 版本差异手册 | `data/handbook.js`、`lib/diagnose.js` | 已实测，真实失败后诊断消息进入会话 |
| 取消结果保留 | `lib/cancel.js` | 已实测来源与相位；输出取回窗口由单元测试覆盖 |
| 长任务后台化 | `lib/facts.js` 的 `longCallSectionText` | 已实测，小节出现在会话提示中 |
| 用户目录保护 | `lib/home-guard.js`、`lib/facts.js` 的 `homeGuardSectionText` | 前提已在真实 PowerShell 复核；判定、门禁与装配由单元测试覆盖 |
| 设置页 | `client.js`、`lib/config.js` 的 `Config` | 已实测，注册、外观与交互在浏览器中确认 |

单元测试 90 项通过，`node --test` 可重跑。

## 上一轮修掉的两个判断

`lib/diagnose.js` 原先要求 `result.isError === true`。命令执行工具把「跑起来但退出码非零」当作成功返回，退出码在结果值里，因此真实失败一律被挡在判定之外。现在判定取三处：错误位、结果值里的退出码、内容里的稳定失败标记。版本未知时不再按未知版本下结论，改为请求一次刷新。

`lib/cancel.js` 原先只在改写阶段处理取消。调度层在 `dispatch` 阶段就把成功结果换成 aborted，并在 `toolAbortedResult` 里丢掉 `content`，改写阶段拿到的已经是空壳。现在挂在 `tools/execute` 上按调用对象暂存成功结果，改写阶段取回，输出的取回不再依赖竞态窗口。

## 收尾记录

- 补 `LICENSE`。
- `package.json` 补上 `icon`、`keywords` 与 `./package.json` 导出，与 DSH 自带的 bundle 包字段对齐；`package-lock.json` 的版本号同步为 `0.1.0`。
- 删除 `.tmp` 下的临时截图与预览文件，仓库只保留项目文件。
- `lib/cancel.js` 去掉一处走不到的分支：暂存按调用对象取结果，取消前未执行的调用没有暂存，因此保留分支里不再需要「更早一次运行」的说明。
- 新增 `docs/README.md` 索引，说明每份文档的用途与状态。

## 设置页与国际化

- 许可证改为 GPL-3.0-or-later，`LICENSE` 换成 GPLv3 正文。
- 品牌标志放进 `assets/brand/`，README 顶部与设置页顶部共用横向版。
- 插件名国际化：`DSH Tool Antifriction` / `DSH 工具润滑剂`。
- 加了设置页。`Config` 成为唯一的配置来源，十一个字段全部 volatile；`index.js` 改成每次使用都读当前值，开关不再决定注册与否。
- 依赖 `@deepseek-ai/schemastery` 3.21 系。本地目录安装需要先在仓库里执行 `npm install`，设置页才拿得到模式。

## 本轮改动

- 收录清理临时目录时 `$home` 赋值失败、递归删除落到真实用户目录的事故，作为第一条经验写入 [lessons.md](lessons.md)。该行为与 PowerShell 版本无关，不进入版本差异手册。
- 新增第六项能力「用户目录保护」。`pwsh` 可见时注入常驻规则；`tools/pre-execute` 在命令执行前拒绝给 `$HOME` 的赋值、对用户目录及其内容的删除、把用户目录枚举结果送入删除的调用，返回原因与改写提示。判定与边界见 [lessons.md](lessons.md)。
- `Config` 新增 `homeDirectoryGuard`，默认开启，十二个字段全部 volatile。设置页新增「破坏性操作」分组与第八个开关，说明文案见 `client.js` 的中英文表。
- README、`locale/en.json`、`locale/zh.json` 与 `cordis.patch.yml` 同步描述新能力。版本号升到 0.3.0，尚未发布。
- 测试由 66 项增至 87 项，新增 `test/home-guard.test.js`、`test/reload.test.js`，并扩充提示词、装配、设置页与配置覆盖。
- 新增 [hot-update.md](hot-update.md) 与 [limitations.md](limitations.md)，记录 DSH 宿主半与浏览器半的重载链路、插件的卸载清理与边界，并明确记录 `link:` 安装源码修改后无法立即自动重载宿主半。README、文档索引与发布待办同步说明。
- 插件宿主半的全部注册依赖所属上下文注销，周期任务通过注入 `std:timer` 的子上下文使用 `ctx.interval`。`test/reload.test.js` 验证注销函数执行后小节、上下文、监听器、查询工具与周期任务全部归零，再次调用 `apply` 后每类注册只有一份。
- 适配 DSH 0.4：`engines.dsh` 改为 DSH 0.4 系列的兼容范围，`schemastery` 跟到 `~3.21.0`；浏览器半的设置命名空间改用 `remote:settings`，周期探测改为动态注入 `std:timer`；工具清单改从组装上下文的 `context.toolStep.declarations` 读取，`toolStep.agent` 与 `context.scope` 不同时改读 `ctx.tools.getAll(context.scope)`。版本号升到 0.4.0，尚未发布。
- 步骤声明与作用域回退由 `test/facts.test.js` 覆盖；测试由 87 项增至 90 项。重新组合后插件在当前 profile 中激活，三个提示词小节、运行时上下文与 `runtime_facts` 均可见。
- 开发机曾为观察 DSH 的替换链路临时调整本机 profile。该调整仅用于单机验证，不属于插件能力，不进入仓库、文档模板或发行物。保存链接源码可立即重载宿主半仅在调整过的机器上成立，产品范围以 [limitations.md](limitations.md) 为准。
- 浏览器入口轮询替换在本机验证中观察到已连接页面执行新入口；临时探针与测试写入均已还原。

## 发布

0.2.0 是首个公开版本，npm 与 GitHub 同日发布，tag `v0.2.0` 指向发布所用的提交。发布步骤与校验记录在 [release.md](release.md)。

0.2.1 更正描述与设置页文案，措辞统一为「优化工具调用，预防一些可能的常见错误与问题」，没有行为变化。

发布前补齐的字段：`repository`、`homepage`、`bugs`、`author`，以及声明兼容范围的 `engines.dsh`。README 的文档链接改成 GitHub 绝对地址，`.gitignore` 加上 `*.tgz`，提交作者统一为工作坊的 noreply 地址，分支名改为 `main`。

## 未实测

- 调用已完成、取消随后到达时的输出取回。窗口落在工具主体返回与调度层替换之间，自检无法精确落点，由单元测试覆盖。运行期间的取消已经实测：工具返回 aborted，插件写出来源与相位，输出由工具自身丢弃，插件层无从取回。
- `bash` 与 `ripgrep` 条目的触发文本。目前按权威文档与发行版源码录入，未逐条实测。测量需要对应版本的可执行文件，当前环境只有 5.x 的 bash，没有独立的 ripgrep 二进制。
- 后台任务与子代理规则的长期效果。规则是否改变模型的实际排程，需要多轮会话观察。
- 用户目录保护在已重新加载的 profile 中的端到端拦截，以及真实会话中模型收到拒绝后的改写行为。前提已在真实 Windows PowerShell 5.1 上复核，门禁的判定、文案与装配由单元测试覆盖。
- 从 npm 注册表更新到新版本的完整流程。该路径沿用 DSH Plugin Manager 与 HMR 的模块替换机制，本次未实际发布新版本进行验证。

## 下一步

发布 0.4.0，步骤见 [release.md](release.md)。发布前在已重载的 profile 中确认设置页第八个开关与一次真实的执行前拒绝。

逐条实测 `bash` 与 `ripgrep` 的手册条目，测量需要对应版本的可执行文件。

仓库创建满一天后投 DSH 插件市场的静态索引，索引 JSON 与地址单独处理。

## 容易再踩的八点

- `apply` 跑在装载器的全局上下文，工具注册在 agent 作用域。全局上下文里 `ctx.tools.get('pwsh')` 恒为 `undefined`，工具清单必须从组装上下文的 `context.toolStep.declarations` 取，并先确认 `toolStep.agent` 与 `context.scope` 相同；没有步骤声明时改用 `ctx.tools.getAll(context.scope)`，否则得到空表。
- 命令执行工具里「成功」不等于「命令成功」。失败要看结果值里的退出码与内容里的标记，只看错误位会漏掉绝大多数失败。
- 取消的替换发生在结果改写之前。需要在 `tools/execute` 里取结果，改写阶段已经晚了。
- DSH Web profile 自带 HMR，负责已安装插件包的更新、停用与启用，进程无需重启。`link:` 安装的源码在保存后无法立即自动重载宿主半，属于已知限制，见 [limitations.md](limitations.md)。插件不内置源码监视、自动安装或常驻更新进程。
- volatile 字段不重启插件，`apply` 不会重跑。凡是「加载时判断一次」的写法都会停在旧值上，必须在使用处重新读。
- 设置文档只写 volatile 字段。非 volatile 的字段在 `isVolatilePath` 处被拒，设置页上没有可写的东西。
- `tools/pre-execute` 不能改写参数，只返回允许、拒绝、取消或询问。需要阻止危险调用时返回 `deny` 并说明改写方向；靠失败后再诊断救不了已经执行完的破坏性命令。
- 定时器 helper 混在 `ctx` 上，调用前必须在作用域内声明注入 `std:timer`；未注入的上下文直接调用会失败。客户端关联服务键在 `inject` 中使用 `remote:settings`，属性访问保持 `ctx.remote.settings`。
