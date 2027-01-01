# 实现说明

## 文件地图

| 文件 | 职责 |
| --- | --- |
| [`index.js`](../index.js) | 装配：三个提示词小节、一个运行时上下文、一个查询工具、四个工具调用监听器与导出的 `Config` |
| [`client.js`](../client.js) | 浏览器半：Settings 里的一页与导航图标，直接读写插件行的配置 |
| [`lib/config.js`](../lib/config.js) | `Config` 模式、默认值、按需读取与校验，未知键在加载时抛错 |
| [`lib/probe.js`](../lib/probe.js) | 通过 `ctx.shell` 运行探测命令，按方言依次尝试，缓存快照并定期刷新 |
| [`lib/facts.js`](../lib/facts.js) | 四处模型可见文本的渲染，工具清单取自模型步骤的声明集合，缺省时按作用域查询 |
| [`lib/home-guard.js`](../lib/home-guard.js) | PowerShell 源码的保守词法检查、拒绝规则与 `tools/pre-execute` 监听器 |
| [`lib/inventory.js`](../lib/inventory.js) | 插件清单元数据缓存、分批预热、配置重新组合后的失效与卸载恢复 |
| [`lib/diagnose.js`](../lib/diagnose.js) | 失败判定与手册匹配，命中且版本不足时给出改写 |
| [`lib/cancel.js`](../lib/cancel.js) | 调用完成时暂存结果，取消到达时取回并标注来源 |
| [`lib/tool.js`](../lib/tool.js) | `runtime_facts` 查询工具 |
| [`lib/messages.js`](../lib/messages.js) | 上下文消息构造，来源标记为 `antifriction` |
| [`lib/codes.js`](../lib/codes.js) | 取消相关的两个错误码 |
| [`data/handbook.js`](../data/handbook.js) | 版本差异手册与匹配函数 |
| [`assets/brand/`](../assets/brand/) | 品牌标志，README 与设置页共用 |

## 关键机制

### 工具清单要按当前步骤或作用域取

插件的 `apply` 跑在装载器的全局上下文，工具注册在 agent 作用域。全局上下文里 `ctx.tools.get('pwsh')` 返回 `undefined`，据此判断会得到没有任何工具的结论。

DSH 0.4 在组装上下文中提供模型步骤的声明集合。`assembleContextFor` 把 agent 同时放进 `agent` 与 `scope`，当次步骤把工具声明放在 `context.toolStep`。`toolStep.agent` 与 `context.scope` 相同时，取 `toolStep.declarations` 得到本步真正可见的工具。没有步骤声明时，例如检查性组装，改用 `ctx.tools.getAll(context.scope)` 读取该作用域的条目。

探测不依赖工具名：直接对 `ctx.shell` 依次尝试 PowerShell 与 bash 两种方言，能打印标记的那条即当前运行时。常驻 PTY 组合不挂 `ctx.shell`，此时如实报告未知。

### 取消结果要在替换之前取走

调度分三段，顺序固定。

1. `dispatch` 拿到工具主体的结果后，若调用方已取消且结果不是失败，立即换成 `tool call aborted`。`toolAbortedResult` 只继承 `additionalContexts`，丢弃 `content`。
2. `complete` 再跑 `tools/post-execute` 改写阶段。
3. 改写之后还有一次取消检查，只替换成功且被接受的结果。

第 1 段发生在结果改写之前，所以插件在改写阶段看到的内容已经是 aborted 的一行，真实输出此时已经不存在。

取回输出要挂在 `tools/execute`：它以工具主体为 `next`，返回值是第 1 段要替换的对象。插件在该处把成功结果按调用对象存进 `WeakMap`，改写阶段再取回，转成 `kind: 'block'`，`feedback` 为原内容加取消说明。第 3 段的替换条件是成功且被接受，block 不满足，输出因此落地。调用对象随调用结束被回收，不存在跨调用的残留。

这段暂存只覆盖主体已返回结果、取消在第 1 段替换之前到达的窗口。窗口更早时无法挽回：主体返回之后，`dispatchToolBody` 自己就检查一次融合信号，已取消则立刻换成 aborted，这次替换发生在任何 `tools/execute` 包装之外，`content` 在插件看到之前就没了。窗口更早仍是运行期间时也同理，命令执行工具中断时丢弃已收集的输出，直接抛 aborted。

改写阶段的 `exec.signal` 是调用方自己的信号。超时策略会临时把派生信号换上再换回，正是为了让改写阶段看到调用方的真实状态，因此 `exec.signal.aborted` 可以当作调用方已取消来读。

block 会丢弃工具主体 deferred 的上下文，插件需要把 `result.additionalContexts`、暂存的 `completed.additionalContexts` 与下游决定的上下文自己并回。

### 版本差异只在版本确实不足时成立

匹配到手册条目不代表是版本问题：同一段文本在高版本上出现，说明命令本身有错。诊断同时要求探测到的版本低于条目要求的版本，否则不介入。

失败判定不能只看错误位。命令执行工具把跑起来但退出码非零的调用当作成功返回，退出码在结果值里，错误文本在内容里，`isError` 为假。判定因此取三处：错误位、结果值里的退出码、内容里的稳定标记，包括非零退出码标记、超时标记、信号标记与 `FullyQualifiedErrorId`。

版本未探测到时不作判定，改为请求一次刷新。无 `ctx.shell` 的组合永远探测不到，诊断也就永远不介入，这比按未知版本下结论更安全。

同一条目对同一会话只解释一次，避免连续失败刷屏。

### 用户目录风险在执行前整条拒绝

`$HOME` 是只读自动变量。直接赋值产生非终止错误，变量保持原值，同一条命令里后面的语句照常执行。一旦后面的递归删除开始，再给失败补诊断已经来不及，所以这一项挂在 `tools/pre-execute`，在工具主体运行之前拒绝整条调用。

`tools/pre-execute` 不能改写参数，DSH 有意不允许，否则日志与呈现的参数会和实际运行的内容脱节。门禁因此只返回 `deny`，附带失败原因与改写方向。被拒绝的调用不执行任何语句，模型拿到的是一条失败的 `pwsh` 结果。

检查分两层。赋值检查在屏蔽字符串与注释后的源码上进行，`$HOME` 的大小写和作用域限定形式都命中；字符串、here-string 与注释里的相同文本不命中。删除检查先做词法切分，只在命令位置识别删除命令及其别名，再收窄到能证明指向用户目录根的参数形状：`$HOME`、`$env:USERPROFILE`、`$env:HOME`、未加引号的 `~`、与 `os.homedir()` 相同的字面路径，以及这些路径的全部内容。管道检查只在枚举源是用户目录根或全部内容时成立。证明不了的一律放行，误拒合法清理的代价高于漏掉经过间接写法的危险命令。

这项经验来自 PowerShell 自动变量本身的行为，与版本差异手册收录的语法、参数、命令与编码差异不同，所以没有进入手册，单独记录在 [lessons.md](lessons.md)。

### 插件清单元数据按组合周期缓存

DSH 的插件清单投影逐条调用 `pluginPackages.metaOf` 读取每个装载器条目与预设行的本地化元数据，默认不跨清单调用复用。每次读取都会解析语言文件并读取图标，整轮扫描同步占用宿主事件循环。

`lib/inventory.js` 在 `pluginInventory` 与 `pluginPackages` 可用时包装 `metaOf` 与 `list`。`metaOf` 按模块标识与解析基址缓存结果。缓存填充先收集装载器条目与预设行，再逐条读取元数据；每读取一项让出一次事件循环，使其他请求能在扫描期间继续处理。并发清单请求共享同一次填充。

`pluginInventory/list` 等待当前组合周期的填充完成后调用原生投影，清单的状态、预设行与响应内容仍由原生实现生成。缓存只保存显示元数据。`app-boot/config-reload` 触发缓存失效与自动重新预热，覆盖插件启停、更新与 profile 重新组合。开关关闭时两条服务方法直接走原生路径；插件卸载时恢复原方法。

首次清单响应的总耗时仍包含完整元数据扫描，未预热时不会进入毫秒级。缓存降低的是扫描期间其他请求的等待。

## 设置页怎样改到运行中的插件

三个约束决定了这条路径。

一是写入通道只有一个。浏览器半没有直接写 profile 的手段，能让设置改动落盘的入口是设置文档：`ctx.remote.settings.describe()` 读回条目，`update(namespace, patch, revision)` 写回，中间带着读到的 revision，冲突时服务端拒绝而不是覆盖。

二是设置文档只收 volatile 字段。`dsh-settings` 用 `volatileForm(schema)` 从 `Config` 里挑出可编辑字段，写回时再用 `isVolatilePath` 挡住非 volatile 字段。所以 `Config` 的十三个字段全部声明 `.volatile()`，否则设置页没有可写的东西。

三是 volatile 字段不重启插件。`apply` 只跑一次，字段值在原地更新，读取要显式调用 `field.get()`。因此 `index.js` 把配置读成一个函数 `current()`，每个渲染与每个监听器都重新读一次：开关关掉时提示词小节返回空串，被 `renderPrompt` 过滤掉；诊断与取消的监听器常驻，进入时先看开关；探测器的定时器按当前开关与结果年龄决定是否重探。

代价是每处使用都多一次十三个字段的合并，与一次提示词组装或一次工具结果相比可以忽略。

`runtime_facts` 在关闭探测后仍然注册，调用时返回一句本次会话没有开启探测。这样开关对一个已经在会话里的模型也说得清楚，不必让它等一次插件重载。

## 热更新交给 DSH 的模块替换

进程不重启时，插件更新走 DSH Web profile 自带的 `@deepseek-ai/dsh-hmr`。package 文件变化、插件启停或 profile 补丁变化触发重新组合，运行时移出已变化的模块，停止旧插件条目并导入新文件。浏览器半由 `@deepseek-ai/dsh-client-hmr` 轮询 `client.js` 的元数据，重建帧到达后替换模块并重新挂载设置页，不需要页面刷新。

插件代码按可卸载编写。宿主半的提示词小节、运行时上下文、查询工具、四个监听器与 `Config` 都通过所属上下文持有；探测器的周期任务在注入 `std:timer` 的子上下文中由 `ctx.interval` 绑定，随所属插件卸载而清除。插件清单缓存在注入 `pluginInventory` 与 `pluginPackages` 的子上下文里包装两个服务方法，卸载时还原原方法并清除缓存；`app-boot/config-reload` 使缓存失效并重新预热。浏览器半的设置页与导航图标通过 `ctx.slots.inject` 注册，随插件释放。快照、去重表与暂存结果只存在于实例闭包中，新实例从空状态启动。`test/reload.test.js` 用返回注销函数的上下文模拟卸载与再次装载，核对每类注册先归零后恢复为一份。

插件以链接源码安装时无法在保存后立即自动重载宿主半。DSH 只在 profile 重新组合时比较链接目标下的已加载模块，保存源码本身不产生这次重新组合。浏览器入口可能先被客户端 HMR 单独替换，形成两侧版本不一致。完整限制见 [limitations.md](limitations.md)。

## 验证

单元测试 `node --test` 共 99 项，覆盖配置校验、手册匹配、文本渲染、失败判定、取消来源与相位、用户目录保护的判定与门禁、插件清单缓存、工具查询、装配、步骤声明与作用域回退、卸载清理、设置页组件与包元数据，全部通过。

手册中 PowerShell 条目引用的报错文本，是在 Windows PowerShell 5.1 上实际运行对应命令后捕获的 stderr，写入 `test/handbook.test.js` 作为回归输入。

已实测：

- 探测得到 `pwsh` 背后的运行时版本与版本代次，运行时上下文出现在会话提示中。
- 文件编码小节、长任务小节与用户目录保护小节出现在会话提示中，`runtime_facts` 注册并可调用。
- 用需要 PowerShell 7 的语法触发真实失败，诊断消息在失败结果之后进入会话，写明所需版本、本次版本与改写命令。
- 普通命令在 `tools/execute` 监听挂载后照常成功，监听不改写结果。
- 运行期间取消一次：工具返回 `Error: tool call aborted`，插件写明命令运行期间取消与用户停止本轮。
- 设置页在浏览器中打开：横向标志、标题、七组九个开关与中英文案按预期出现，开关可点击。
- 隔离 profile 中页面重载后，`pluginInventory/list` 两次调用为 35 ms 与 176 ms，重载最慢的 fetch 低于 300 ms，界面约 1 秒完成可见组件挂载。
- 升级路径在隔离 profile 中通过 DSH Plugin Manager 的 `updateBundle` 验证：从已发布的 0.2.1 更新到本地打包的 0.4.0，DSH 0.4 保持运行，插件重新激活，profile 补丁中的已有设置保留，新增开关取默认值。

验证边界：

- 调用已完成、取消随后到达时的输出取回由单元测试覆盖，运行期间的取消已实测，输出由工具自身丢弃。
- 后台任务与子代理规则的长期效果需要在多轮会话中观察。
- 用户目录保护在真实会话中模型收到拒绝后的改写行为未逐项观察；`$HOME` 只读且赋值不中止命令的前提已在 Windows PowerShell 5.1 上复核。
- `bash` 与 `ripgrep` 条目的触发文本按权威文档与发行版源码录入，未逐条实测。
- 插件要求 DSH 0.4 系列，其他 DSH 版本的兼容性未验证。
