# 实现记录

## 文件地图

| 文件 | 职责 |
| --- | --- |
| [`index.js`](../index.js) | 装配：两个提示词小节、一个运行时上下文、一个查询工具、三个结果改写监听器，以及导出的 `Config` |
| [`client.js`](../client.js) | 浏览器半：Settings 里的一页与导航图标，直接读写插件行的配置 |
| [`lib/config.js`](../lib/config.js) | `Config` 模式、默认值、按需读取与校验，未知键在加载时抛错 |
| [`lib/probe.js`](../lib/probe.js) | 通过 `ctx.shell` 运行探测命令，按方言依次尝试，缓存快照并定期刷新 |
| [`lib/facts.js`](../lib/facts.js) | 三处模型可见文本的渲染，工具清单取自当次组装的准入集合 |
| [`lib/diagnose.js`](../lib/diagnose.js) | 失败判定与手册匹配，命中且版本不足时给出改写 |
| [`lib/cancel.js`](../lib/cancel.js) | 调用完成时暂存结果，取消到达时取回并标注来源 |
| [`lib/tool.js`](../lib/tool.js) | `runtime_facts` 查询工具 |
| [`lib/messages.js`](../lib/messages.js) | 上下文消息构造，来源标记为 `antifriction` |
| [`lib/codes.js`](../lib/codes.js) | 取消相关的两个错误码 |
| [`data/handbook.js`](../data/handbook.js) | 版本差异手册与匹配函数 |
| [`assets/brand/`](../assets/brand/) | 品牌标志，README 与设置页共用 |


## 三个关键判断

### 工具清单不能在插件上下文里读

插件的 `apply` 跑在装载器的全局上下文，工具注册在 agent 作用域。全局上下文里 `ctx.tools.get('pwsh')` 返回 `undefined`，据此判断会得到「没有任何工具」的结论。

工具清单改从组装上下文取：`assembleContextFor` 把 agent 同时放进 `agent` 与 `scope`，当次准入集合在 `context.toolSet`。调用 `toolSet.view(context.scope)` 得到本步真正可见的工具；`view` 在 scope 不是该 agent 时返回空表，因此 scope 必须原样传回。

探测不依赖工具名：直接对 `ctx.shell` 依次尝试 PowerShell 与 bash 两种方言，能打印标记的那条即当前运行时。常驻 PTY 组合不挂 `ctx.shell`，此时如实报告未知。

### 取消结果要在替换之前取走

调度分三段，顺序固定。

1. `dispatch` 拿到工具主体的结果后，若调用方已取消且结果不是失败，立即换成 `tool call aborted`。`toolAbortedResult` 只继承 `additionalContexts`，丢弃 `content`。
2. `complete` 再跑 `tools/post-execute` 改写阶段。
3. 改写之后还有一次取消检查，只替换「成功且被接受」的结果。

第 1 段发生在结果改写之前，所以插件在改写阶段看到的内容已经是 aborted 的一行，真实输出此时已经不存在。

取回输出要挂在 `tools/execute`：它以工具主体为 `next`，返回值是第 1 段要替换的对象。插件在该处把成功结果按调用对象存进 `WeakMap`，改写阶段再取回，转成 `kind: 'block'`，`feedback` 为原内容加取消说明。第 3 段的替换条件是「成功且被接受」，block 不满足，输出因此落地。调用对象随调用结束被回收，不存在跨调用的残留。

这段暂存只覆盖「主体已返回结果、取消在第 1 段替换之前到达」这一段窗口。窗口更早时无法挽回：主体返回之后，`dispatchToolBody` 自己就检查一次融合信号，已取消则立刻换成 aborted，这次替换发生在任何 `tools/execute` 包装之外，`content` 在插件看到之前就没了。窗口更早仍是运行期间时也同理，命令执行工具中断时丢弃已收集的输出，直接抛 aborted。

实测过一次运行期间的取消：工具返回 `Error: tool call aborted`，标准输出为空，插件注入的来源与相位正确。这一类取消能标注，不能取回。

改写阶段的 `exec.signal` 是调用方自己的信号。超时策略会临时把派生信号换上再换回，正是为了让改写阶段看到调用方的真实状态，因此 `exec.signal.aborted` 可以当作「调用方已取消」来读。

block 会丢弃工具主体 deferred 的上下文，插件需要把 `result.additionalContexts`、暂存的 `completed.additionalContexts` 与下游决定的上下文自己并回。

### 版本差异只在版本确实不足时成立

匹配到手册条目不代表是版本问题：同一段文本在高版本上出现，说明命令本身有错。诊断同时要求探测到的版本低于条目要求的版本，否则不介入。

失败判定不能只看错误位。命令执行工具把「跑起来但退出码非零」当作成功返回，退出码在结果值里，错误文本在内容里，`isError` 为假。判定因此取三处：错误位、结果值里的退出码、内容里的稳定标记，包括非零退出码标记、超时标记、信号标记与 `FullyQualifiedErrorId`。

版本未探测到时不作判定，改为请求一次刷新。无 `ctx.shell` 的组合永远探测不到，诊断也就永远不介入，这比按未知版本下结论更安全。

同一条目对同一会话只解释一次，避免连续失败刷屏。

## 设置页怎样改到运行中的插件

三个约束决定了这条路径。

一是写入通道只有一个。浏览器半没有直接写 profile 的手段，能让设置改动落盘的入口是设置文档：`ctx.remote.settings.describe()` 读回条目，`update(namespace, patch, revision)` 写回，中间带着读到的 revision，冲突时服务端拒绝而不是覆盖。

二是设置文档只收 volatile 字段。`dsh-settings` 用 `volatileForm(schema)` 从 `Config` 里挑出可编辑字段，写回时再用 `isVolatilePath` 挡住非 volatile 字段。所以 `Config` 的十一个字段全部声明 `.volatile()`，否则设置页没有可写的东西。

三是 volatile 字段不重启插件。`apply` 只跑一次，字段值在原地更新，读取要显式调用 `field.get()`。因此 `index.js` 把配置读成一个函数 `current()`，每个渲染与每个监听器都重新读一次：开关关掉时提示词小节返回空串，被 `renderPrompt` 过滤掉；诊断与取消的监听器常驻，进入时先看开关；探测器的定时器按当前开关与结果年龄决定是否重探。

代价是每处使用都多一次十一个字段的合并，与一次提示词组装或一次工具结果相比可以忽略。

`runtime_facts` 在关闭探测后仍然注册，调用时返回一句「本次会话没有开启探测」。这样开关对一个已经在会话里的模型也说得清楚，不必让它等一次插件重载。

## 验证

单元测试 `node --test` 共 66 项，覆盖配置校验、手册匹配、文本渲染、失败判定、取消来源与相位、工具查询、装配与设置页组件，全部通过。

手册中 PowerShell 条目引用的报错文本，是在 Windows PowerShell 5.1 上实际运行对应命令后捕获的 stderr，写入 `test/handbook.test.js` 作为回归输入。

在当前 profile 中实测：

- 探测得到 `pwsh` 背后的运行时版本与版本代次，运行时上下文出现在会话提示中。
- 文件编码小节与长任务小节出现在会话提示中。
- `runtime_facts` 已注册并可调用。
- 用需要 PowerShell 7 的语法触发真实失败，诊断消息在失败结果之后进入会话，写明所需版本、本次版本与改写命令。
- 普通命令在 `tools/execute` 监听挂载后照常成功，监听不改写结果。
- 运行期间取消一次：工具返回 `Error: tool call aborted`，插件写明「命令运行期间取消」与「用户停止本轮」，并给出等待而非立即重试的建议。
- `Config` 生效：检查提供方列出该行的模式状态为 `schema`，十一个字段都带 `x-cordis.volatile`。
- 设置页注册进当前页面的 `settings.section` 与 `settings.section.icon`，两条占用记录均为 `active`。

未实测：

- 调用已完成、取消随后到达时的输出取回。窗口在工具主体返回与调度层替换之间，自检无法精确落点；该接缝按源码语义单独测试。
- 后台任务与子代理规则的长期效果。
- 设置页的实际渲染。`127.0.0.1` 的页面需要启动时打印的令牌，自检拿不到；组件结构、读写流程与中英文案由 `test/client.test.js` 在无浏览器环境下驱动验证。

## 尚未完成

- bash 与 ripgrep 条目的触发文本尚未逐条实测，先按权威文档录入。
