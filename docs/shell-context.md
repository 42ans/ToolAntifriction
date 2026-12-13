# 环境知识与渐进披露

## 目标

模型不知道它所在环境的具体事实：PowerShell 的版本、系统代码页、控制台输出编码、各 cmdlet 的默认编码、常用命令在不同版本间的差异。它按训练分布猜，猜错就产生编码损坏与语法错误。

目标是把这些事实变成可查询、可触发的知识，而不是塞进常驻提示。

## 两种触达方式

1. 主动查询。提供一个按主题返回词条的工具。模型对某个命令不确定时查询它，返回短词条而不是整篇文档。
2. 失败触发。命令失败后按失败特征判断是否属于版本或环境差异，命中就随结果附带对应词条。判定失手时只是一条多余提示。

## 常驻上下文

常驻部分只放很少的事实：shell 名称、版本、系统代码页。其余差异放在词条里，靠查询与触发取用。

## 事实清单

- PowerShell 版本：`$PSVersionTable.PSVersion`。
- 系统 ANSI 代码页：`[System.Text.Encoding]::Default.CodePage`，与 `chcp` 互为印证。
- 控制台输出编码与 `$OutputEncoding`。
- cmdlet 默认编码随版本变化：`Get-Content`、`Set-Content`、`Out-File` 在 5.1 与 7 上的默认值不同。
- 常用命令的方言差异：`&&` 与 `||` 的可用性、`curl` 与 `Invoke-WebRequest`、`grep` 与 `Select-String`、变量前缀 `$env:`。
- 本环境特有的约束：沙箱模式、命名管道限制、路径形态。

已有能力可复用的部分：DSH 的 shellEnv 注册表只提供执行环境变量，不进入模型上下文；系统提示的服务与上下文注册才是模型能看到的位置。

## 触发特征（初版）

- 解析错误：ParserError、Unexpected token、Missing closing、缺少右引号。
- 命令未识别：is not recognized as the name of a cmdlet。
- 参数不匹配：A parameter cannot be found that matches parameter name。
- 编码症状：乱码字符模式、U+FFFD 替换符、读写后文件长度异常。

命中后附一条结论与词条标识，不附整篇文档。

## 风险

- 常驻事实占用请求前缀，改动会影响缓存复用。
- 探测本身要执行命令，探测频率与成本需要约束。
- 把真正的语法错误误判成版本差异，会给出错误的修正方向。
- 词条过期：版本升级后文档与行为不一致，比没有文档更糟。
