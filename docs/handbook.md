# 版本差异手册

`data/handbook.js` 是本仓库唯一的手册数据源。运行时事实注入、失败诊断、`runtime_facts` 工具都读同一份数据。

## 一条记录回答三个问题

| 字段 | 作用 |
| --- | --- |
| `requires` | 该特性需要的最低版本；`any` 表示与版本无关、只与构建相关 |
| `detect` | 失败文本里能证明是这条差异出现的模式 |
| `fix` | 在当前低版本上可用的最小改写 |

`kind` 区分失败类别，决定报错长什么样：

- `syntax`：解析期失败，整段脚本不执行，报错带 `ParserError`。
- `parameter`：参数绑定失败，命令本身可能存在，报错带 `ParameterBindingException`。
- `missing-command`：命令不存在，报错带 `CommandNotFoundException`。
- `encoding`：编码参数取值不被接受。
- `behavior`：不报错，行为不同。这类记录 `detect` 为空，只进入注入的事实，不参与失败诊断。

`form` 区分事实的写法：`gap` 说明当前版本没有该特性，`default` 说明当前版本的默认行为。

`hot` 标记会主动注入的条目，控制常驻上下文的长度。非 `hot` 的条目只在失败诊断与工具查询时出现。

## 检测模式为什么这样写

优先锚定不随语言变化的标识：

- 错误码 `FullyQualifiedErrorId` 与异常类型名不随系统语言变化。
- 命令名、参数名、枚举值嵌在消息里，本身不被翻译。
- 纯英文句子只在 UI 语言为英文时出现。

Windows PowerShell 5.1 的错误消息随系统 UI 语言本地化，PowerShell 7 基本只有英文。同一段英文模式在两代之间不可移植，因此 `detect` 里同时保留可翻译的句子与不可翻译的标识。

`behavior` 类差异在没有 `Set-StrictMode` 时不报错，无法从失败文本判断，只能靠注入的事实提前说明。

## 已核实的条目

PowerShell 条目中的错误文本来自在对应版本上实际运行命令后捕获的 stderr，覆盖 `&&`、`||`、三元、`??`、`??=`、`-AsHashtable`、`-Parallel`、`Get-Error`、`Test-Json`、`Join-String`、`clean`、`utf8BOM`/`utf8NoBOM` 这类枚举取值，以及 `$IsWindows` 在 5.1 上取值为 `$null` 的静默差异。

其余条目按权威文档补齐，逐条带来源。尚未核实的条目在补录时先跑一遍对应版本的命令。

## 维护

新增条目时确认三件事：

1. `requires` 是第一个支持该特性的版本，不是当前最新版本。
2. `detect` 至少包含一个能在低版本上复现的片段，而且该片段出现在模型可见的工具结果里。
3. `fix` 直接可用，不需要读者再查文档。

`test/handbook.test.js` 用捕获到的 5.1 报错校验每条 `detect` 都指向自己的条目，并校验版本比较与字段完整性。新增条目后同步补一条捕获文本。
