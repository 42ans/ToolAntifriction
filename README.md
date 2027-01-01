![42ANS Workshop](assets/brand/logo-horizontal-small.svg)

# DSH Tool Antifriction

DeepSeek Harness 插件，优化工具调用，预防一些可能的常见错误与问题。

## 问题

模型的工具调用失败集中在四处。

- 运行时身份不可知。名为 `pwsh` 的工具背后可能是 PowerShell 7、Windows PowerShell 5.1，也可能是常驻会话；`bash` 可能是 3.2 或 5.x。语法、参数取值与默认编码随版本变化，工具名与工具描述都不写版本。
- 文本编码靠猜。文件工具固定使用 UTF-8，命令执行工具继承各自 shell 的默认编码，同一个 `-Encoding` 取值在两代 PowerShell 上含义相反。
- 等待与取消。同步等待长任务占住整轮，等待越久被取消的概率越高；取消一旦到达，已完成的调用结果被替换成一行 aborted，副作用留在磁盘上。
- 破坏性清理落在错误路径。PowerShell 的 `$HOME` 是只读自动变量，赋值失败只产生非终止错误，变量仍指向真实用户目录，同一条命令里随后的递归删除照常执行。

## 能力

### 运行时侦察

插件通过已挂载的 shell 执行器运行一条探测命令，读取运行时的版本、版本代次与进程模型。探测不经过工具调用，不写入磁盘。

结果以快照形式进入会话上下文，配置改动或探测周期到期后刷新，下一次组装自动带上新值。模型也可以调用 `runtime_facts` 主动查询，或就某个语法给出单点结论。

### 编码标注

文件工具的文本契约声明为 UTF-8：非法字节读取失败而不做有损解码，写入产出无 BOM 的 UTF-8。命令执行工具的默认编码随运行时的版本给出，`Get-Content`、`Out-File`、`Set-Content` 一类默认值分别说明。

### 版本差异手册

`data/handbook.js` 记录各运行时主要版本之间的语法、参数、命令与编码差异，每条包含触发文本、最低版本与可用于低版本的改写。

工具失败时按触发文本判定是否由版本差异引起。命中且当前版本低于要求时，给出改写而不是重试；版本已支持该特性时不作此判定，避免把命令自身的错误归给运行时。

失败既看错误位，也看内容：命令执行工具对退出码非零的调用返回成功结果，退出码放在结果值里，只读错误位会漏掉这一类失败。版本未知时不作判定，改为请求一次新的探测。

### 取消结果保留

调度层在取消到达时把已完成的成功结果替换成 aborted，替换丢弃该次调用的输出。插件在工具主体外层暂存成功结果，替换之后的阶段再取回，附一行取消说明。

暂存只覆盖「调用已完成、取消随后到达」这一段窗口。命令运行期间被中断时，工具自身丢弃已收集的输出，插件拿到的是 aborted 错误结果，此时能标注来源与相位，输出无从取回。

取消来源标明为：用户停止、父代理中断、运行时卸载、钩子取消。相位区分为命令开始前、运行期间、调用完成之后。

### 长任务后台化

注入的规则要求：预计超时的命令以 `run_in_background` 运行，读取任务不阻塞，子代理结果由运行时送达而不靠等待。每条规则都只在对应工具与参数实际挂载时出现。

### 用户目录保护

`$HOME` 是 PowerShell 的只读自动变量，变量名不区分大小写。赋值产生非终止错误，变量保持原值，后续语句继续执行。一次清理临时目录的事故中，命令先给 `$home` 赋临时目录路径，随后的 `Remove-Item -Recurse -Force $home` 指向了真实用户目录。

`pwsh` 挂载时，插件注入一条常驻规则，说明这一行为与临时目录清理的做法。命令执行前再检查一次：直接给 `$HOME` 赋值、递归删除用户目录、删除用户目录的全部内容，或把用户目录的枚举结果送入删除，都会被拒绝，并返回失败原因与改写提示。目标写成 `$HOME`、`$env:USERPROFILE`、`~` 或与当前主目录相同的字面路径时都能识别。

清理用户目录下的具体子目录、清理独立变量指向的临时目录、读取 `$HOME` 以及 `-WhatIf` 预览不受影响。命令检查只依据文本，不替代文件系统沙箱与备份。经过、机制与边界见 [docs/lessons.md](https://github.com/42ans/ToolAntifriction/blob/main/docs/lessons.md)。

### 插件清单缓存

DSH 的清单投影会逐条读取装载器条目与预设行的本地化元数据，解析语言文件与图标，跨清单调用没有复用。元数据扫描同步占用宿主事件循环，页面启动时的多次清单请求会使其他请求一起等待。

插件在宿主侧缓存元数据读取结果，按条目分批预热，每读取一项让出一次事件循环。清单内容与状态仍由 DSH 原生投影生成。配置组合变化时缓存失效并重新预热，插件卸载时恢复服务原方法。

缓存尚未预热时，首次清单请求仍需等待全部元数据就绪，响应时间不会降到毫秒级。改善的是其他请求的首字节等待。关闭 `pluginInventoryCache` 后恢复原生调用路径。

## 安装

插件要求 DSH 0.4 系列。安装入口在 Plugins 页面的添加插件操作，目标填包名 `dsh-tool-antifriction`。在 profile 目录执行 `dsh plugin --profile <profile> add dsh-tool-antifriction` 得到同样的结果。

从本地仓库目录安装时，先在仓库里执行 `npm install`，设置页依赖的 `@deepseek-ai/schemastery` 才能解析。

## 更新

已安装 0.2.1 的 profile 需要先更新 DSH 核心。0.2.1 仅声明兼容 DSH 0.2 系列，0.4.0 声明兼容 DSH 0.4 系列。DSH 核心按所用发行渠道更新到 0.4 系列；npm CLI 通过 `npx @deepseek-ai/dsh@latest` 启动新版本，桌面应用随应用更新。

核心更新后，旧插件在启动时会被标记为不兼容并跳过，profile 保留插件依赖、启用选择与设置。插件更新入口在 Plugins 页面，更新到 0.4.0 后插件重新激活。0.3.0 没有单独发布，其功能并入 0.4.0。更新保留 profile 补丁中的插件行与已有设置，新增开关按默认值开启。完整变更见 [CHANGELOG.md](https://github.com/42ans/ToolAntifriction/blob/main/CHANGELOG.md)。

启用 HMR 的 DSH Web profile 在运行期间完成模块替换，进程保持运行；未启用 HMR 的 profile 在下次启动时加载新版本。平台支持的更新范围见 [docs/hot-update.md](https://github.com/42ans/ToolAntifriction/blob/main/docs/hot-update.md)。

使用 `link:` 安装的源码在修改后无法立即自动重载宿主半。插件不监视源码目录，不携带 profile 配置，该限制记录在 [docs/limitations.md](https://github.com/42ans/ToolAntifriction/blob/main/docs/limitations.md)。

## 开关

设置页在 Settings 的侧栏里，九个布尔开关分属七组，改动作用于下一次使用。同样的值也可以写在插件行的 `config` 下，全部可选。

| 键 | 默认 | 作用 |
| --- | --- | --- |
| `encodingFacts` | `true` | 注入文件工具的编码契约 |
| `probeRuntimes` | `true` | 侦察运行时并刷新快照 |
| `probeTimeoutMs` | `15000` | 单次探测的超时 |
| `probeRefreshMs` | `900000` | 探测结果的保持时长，`0` 表示每次加载只探测一次 |
| `versionFactsInPrompt` | `true` | 把运行时快照注入上下文 |
| `versionDiagnosis` | `true` | 按手册解释版本差异导致的失败 |
| `cancelPreserveResult` | `true` | 取消竞态时保留已完成调用的输出 |
| `cancelExplainCause` | `true` | 标注取消来源与相位 |
| `backgroundLongTasks` | `true` | 注入长任务后台化规则 |
| `backgroundThresholdMs` | `120000` | 判定为长任务的时长阈值 |
| `homeDirectoryGuard` | `true` | 拦截给 `$HOME` 的赋值与对用户目录的删除 |
| `pluginInventoryCache` | `true` | 缓存插件清单元数据并分批读取，降低打开 Web 界面时的宿主阻塞 |
| `maxFactChars` | `2400` | 运行时快照的字符上限 |

未知键与错误类型在加载时抛错，不做静默回退。数值型字段通过插件行配置设置。

## 验证

`node --test` 覆盖配置校验、手册匹配、文本渲染、失败判定、取消来源、用户目录保护、插件清单缓存、包元数据、`apply` 装配与卸载清理共 99 项，全部通过。手册中的 PowerShell 触发文本来自在各代运行时上实际运行对应命令后捕获的报错。

## 开发

实现说明、维护手册与调查记录在 [docs](https://github.com/42ans/ToolAntifriction/tree/main/docs) 下，版本差异手册的维护方式见 [docs/handbook.md](https://github.com/42ans/ToolAntifriction/blob/main/docs/handbook.md)。

## 许可

GPL-3.0-or-later，见 [LICENSE](LICENSE)。
