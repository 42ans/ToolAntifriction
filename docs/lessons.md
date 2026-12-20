# 经验记录

版本差异手册记录运行时版本之间的差异。本文件记录真实工具调用事故留下的经验，每条写明经过、机制、已经落地的防护、边界与回归输入。新事故沿用同样的结构收录。

## powershell-home-readonly

**来源**：清理临时测试目录时发生的删除事故，2026-12-20 收录。

**经过**：命令先给 `$home` 赋一个临时目录路径，随后的 `Remove-Item -Recurse -Force $home` 清理该目录。`$HOME` 是 PowerShell 的只读自动变量，变量名不区分大小写。赋值产生非终止错误，`$home` 保持原值并仍指向真实用户目录，后续语句继续执行，递归删除落在用户目录上。发现后立即终止了后台命令；删除命令已经对用户目录执行。

**复核**：在 Windows PowerShell 5.1 上单独执行赋值语句，stderr 报 `Cannot overwrite variable HOME because it is read-only or constant.`，错误标识为 `VariableNotWritable`，分类为 `WriteError`。命令没有中止，赋值后的 `$HOME` 仍是原用户目录。该复核只执行赋值与读取，没有执行删除。

**机制**：只读变量的赋值错误属于非终止错误。未设置 `$ErrorActionPreference = 'Stop'` 时，语句失败，脚本继续执行。临时目录复用 `$home` 这个名称，使指向临时目录的意图与真实删除目标之间只隔这一次失败的赋值。

**防护**：

- 常驻规则在 `pwsh` 可见时进入提示词，见 `lib/facts.js` 的 `homeGuardSectionText`。规则说明 `$HOME` 只读、赋值失败后变量不变且后续语句继续执行，要求临时目录使用独立变量名，删除前解析目标并确认目标位于本次任务的临时根之下。
- 执行前门禁挂在 `tools/pre-execute`，见 `lib/home-guard.js`。被拒绝的调用不会执行任何语句，模型收到拒绝原因与改写方向，错误标识为 `ANTIFRICTION_UNSAFE_HOME`。
- 开关 `homeDirectoryGuard` 默认开启，在设置页的「破坏性操作」分组可关闭，写入插件行 `config` 同样生效。关闭后门禁直接放行，提示词小节返回空串。
- 规则文本与拒绝文本都用第三人称陈述。门禁只返回 `deny`，不修改调用参数。

**拒绝范围**：

| 形态 | 示例 |
| --- | --- |
| 直接给 `$HOME` 赋值 | `$home = 'C:\Temp\check'`、`${HOME} = $x`、`$HOME += 'x'`、`$HOME++` |
| 作用域限定的赋值 | `$global:HOME = $x`、`$script:home = $x`、`$local:HOME = $x` |
| 递归删除用户目录本身 | `Remove-Item -Recurse -Force $HOME`、`ri $HOME -r -Force`、`rm -rf $HOME` |
| 删除用户目录的全部内容 | `Remove-Item -Force $HOME\*`、`Remove-Item "$HOME\*" -Recurse` |
| 经其他写法取得用户目录 | `Remove-Item -Recurse -Force ~`、`Remove-Item -Recurse -Force $env:USERPROFILE`、与当前主目录相同的字面路径 |
| 枚举后送入删除 | `Get-ChildItem $HOME -Force \| Remove-Item -Recurse -Force`、`Get-ChildItem $HOME \| ForEach-Object { Remove-Item $_.FullName -Recurse -Force }` |

具体规则如下。

- 赋值检查作用于整个 `pwsh` 命令源码。`$HOME`、`$home` 及其它大小写都识别为同一变量。单引号字符串、双引号字符串、here-string 与注释里的同样文本不触发。双引号字符串里的子表达式不参与赋值检查。
- 删除检查识别 `Remove-Item` 及其别名 `ri`、`rm`、`del`、`erase`、`rd`、`rmdir`。删除用户目录本身要求存在递归开关，`-r` 到 `-Recurse` 的前缀写法都按 PowerShell 的参数消歧处理。删除 `$HOME\*` 这类全部内容的写法不要求显式递归开关。路径可来自位置参数、`-Path`、`-LiteralPath`、`-PSPath`、紧贴参数名的 `-Path:...` 写法、简单括号包裹的同一表达式，以及 `$HOME`、`$env:USERPROFILE`、`$env:HOME`、未加引号的 `~` 和与 `os.homedir()` 相同的字面路径。字面路径比较忽略大小写并把正斜杠与反斜杠视为同一分隔符。
- 管道检查识别 `Get-ChildItem` 及其别名 `gci`、`dir`、`ls`。上游枚举用户目录根或全部内容，删除端没有给出固定目标，或者目标就是管道当前项的 `$_`、`$_.FullName`、`$_.PSPath`、`$_.Path`、`$_.Name`，即判定为危险。中间经过 `Where-Object` 或 `ForEach-Object` 的简单形式会被跟踪。
- `-WhatIf` 按 PowerShell 的语义不执行删除，相关调用放行。`-Recurse:$false` 不视为递归。`-Force` 不会被误读为递归。

**放行范围**：

- 明确位于用户目录之下的子目录，例如 `Remove-Item -Recurse -Force $HOME\Documents\scratch`、`Remove-Item -Recurse -Force "$HOME\AppData\Local\Temp\check"`。
- 独立变量指向的临时目录，例如 `$tempDir = Join-Path $env:TEMP 'check'; Remove-Item -LiteralPath $tempDir -Recurse -Force`。
- 对 `$HOME` 的读取，例如 `Get-Content "$HOME\.gitconfig"`、`Get-ChildItem $HOME | Select-Object -First 1`。
- 形似的其他变量名，例如 `$homepage = 'x'`、`$home2 = 'x'`。
- 字符串、注释与 here-string 中出现的 `$HOME = ...` 文本。

**边界**：

- 门禁做保守的词法与简单命令解析，不执行 PowerShell，不追踪任意变量赋值，不解析别名、函数、脚本文件或编码命令。`$target = $HOME; Remove-Item -Recurse -Force $target`、`Set-Variable -Name HOME -Force`、点源脚本、`.NET` 的 `Directory.Delete`、`cmd /c rd /s /q`、`powershell -Command` 嵌套都不在识别范围。
- 只保护用户目录，不保护 `$PSHOME`、安装目录或其他系统目录。只处理删除，不处理移动、重命名或清空内容。
- 双引号字符串内的 `$()` 子表达式不作为删除目标识别，嵌套括号中的复杂表达式按未知处理。
- 只作用于名为 `pwsh` 的工具调用，且只检查字符串形式的 `arguments.command`。其他 shell 工具不经过这项检查。
- 无法证明危险时交由运行时原有策略处理。该防护减少这一类误删，不替代文件系统沙箱、权限门禁与备份。

**回归**：

- `test/home-guard.test.js` 覆盖事故原命令、大小写与作用域赋值、复合赋值与自增、字符串与注释中的文本不误报、各类删除目标与别名、字面路径比较、管道枚举、合法清理、`-WhatIf`、非字符串参数，以及门禁的开关、信号与下游调用。
- `test/facts.test.js` 覆盖提示词小节只在 `pwsh` 可见时出现，以及文案不含第二人称。
- `test/apply.test.js` 覆盖默认装配出三个提示词小节与四个监听器，全部开关关闭时提示词保持静默。
- `test/client.test.js` 覆盖设置页的八个开关、新增分组与中文文案。

**未实测**：真实会话中模型收到拒绝后的改写行为，在正在运行的 profile 中重新加载插件后的端到端拦截，以及 PowerShell 7 上的同样赋值行为。门禁的判定、文案与装配由单元测试覆盖，`$HOME` 只读且赋值不中止命令的前提已在真实 Windows PowerShell 5.1 上复核。
