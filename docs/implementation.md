# 实现记录

## 文件地图

| 文件 | 职责 |
| --- | --- |
| [`index.js`](../index.js) | 装配：注册两个提示词小节、一个运行时上下文、一个查询工具、两个结果改写监听器 |
| [`lib/config.js`](../lib/config.js) | 默认值与校验，未知键与错误类型在加载时抛错 |
| [`lib/probe.js`](../lib/probe.js) | 通过 `ctx.shell` 运行探测命令，按方言依次尝试，缓存快照并定期刷新 |
| [`lib/facts.js`](../lib/facts.js) | 三处模型可见文本的渲染，工具清单取自当次组装的准入集合 |
| [`lib/diagnose.js`](../lib/diagnose.js) | 失败文本与手册匹配，命中且版本不足时给出改写 |
| [`lib/cancel.js`](../lib/cancel.js) | 取消竞态的结果保留与来源标注 |
| [`lib/tool.js`](../lib/tool.js) | `runtime_facts` 查询工具 |
| [`lib/messages.js`](../lib/messages.js) | 上下文消息构造，来源标记为 `antifriction` |
| [`lib/codes.js`](../lib/codes.js) | 取消相关的两个错误码 |
| [`data/handbook.js`](../data/handbook.js) | 版本差异手册与匹配函数 |

## 三个关键判断

### 工具清单不能在插件上下文里读

插件的 `apply` 跑在装载器的全局上下文，工具注册在 agent 作用域。全局上下文里 `ctx.tools.get('pwsh')` 返回 `undefined`，据此判断会得到「没有任何工具」的结论。

工具清单改从组装上下文取：`assembleContextFor` 把 agent 同时放进 `agent` 与 `scope`，当次准入集合在 `context.toolSet`。调用 `toolSet.view(context.scope)` 得到本步真正可见的工具；`view` 在 scope 不是该 agent 时返回空表，因此 scope 必须原样传回。

探测不依赖工具名：直接对 `ctx.shell` 依次尝试 PowerShell 与 bash 两种方言，能打印标记的那条即当前运行时。常驻 PTY 组合不挂 `ctx.shell`，此时如实报告未知。

### 取消结果只能转成 block

调度层在结果改写阶段之后，把「成功且被接受」的结果替换成 `tool call aborted`，并保留该结果携带的 `additionalContexts`。失败结果不参与替换。

因此保留输出的唯一路径是把成功结果改成失败决定：`kind: 'block'`，`feedback` 为原内容加一行取消说明。这样替换条件不再成立。代价是这次调用在会话里记为失败，内容是真实输出。

block 会丢弃工具主体 deferred 的上下文，插件需要把 `result.additionalContexts` 自己并回决定。

### 版本差异只在版本确实不足时成立

匹配到手册条目不代表是版本问题：同一段文本在高版本上出现，说明命令本身有错。诊断同时要求探测到的版本低于条目要求的版本，否则不介入。

同一条目对同一会话只解释一次，避免连续失败刷屏。

## 验证

单元测试 `node --test` 共 36 项，覆盖配置校验、手册匹配、文本渲染、取消来源、工具查询与装配，全部通过。

手册中 PowerShell 条目引用的报错文本，是在 Windows PowerShell 5.1 上实际运行对应命令后捕获的 stderr，写入 `test/handbook.test.js` 作为回归输入。

在当前 profile 中实测：

- 探测得到 `pwsh` 背后的运行时版本与版本代次，运行时上下文出现在会话提示中。
- 文件编码小节与长任务小节出现在会话提示中。
- `runtime_facts` 已注册并可调用。

未实测：

- 取消竞态下的结果保留与来源标注。触发需要真实的用户取消，无法在自检中构造。
- 后台任务与子代理规则的长期效果。

## 尚未完成

- DSH 设置页表单。生成表单需要导出 schemastery 的 `Config`，而本包按无依赖方式发布，插件无法在运行目录解析 `@deepseek-ai/*`。两条路：把 `@deepseek-ai/schemastery` 列为依赖，或在客户端半注册独立设置页签。当前用插件行 `config` 提供开关，改动后需停用再启用。
- bash 与 ripgrep 条目的触发文本尚未逐条实测，先按权威文档录入。
