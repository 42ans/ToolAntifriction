# 发布

npm 包名 `dsh-tool-antifriction`，仓库 `https://github.com/42ans/ToolAntifriction`。两处同时发布：npm 是安装来源，GitHub 是源码、变更说明与附件。

## 每次发布的步骤

1. 升 `package.json` 的版本，同步 `package-lock.json`。
2. 跑 `node --test` 与 `npm pack --dry-run`，核对文件清单与体积。
3. 核对 `git status`、待提交差异与发布文件，确认没有 profile 补丁、源码绝对路径、用户名、端口或临时文件。开发环境配置不进入仓库、tag、Release 或 npm 包。
4. 提交并推送到 `main`。
5. `npm publish`。开启双重验证的账号会触发浏览器授权，确认后由 npm 返回一次性 token。
6. 等 registry 落盘：`npm view dsh-tool-antifriction dist-tags.latest` 显示新版本为止。`dist.integrity` 与本地 `npm pack` 的输出逐字比对。受理返回的 `202` 只表示已接收。
7. 从 registry 装回一次：`npm i --prefix <临时目录> dsh-tool-antifriction@<版本>`，确认入口可导入、`Config` 可解析、`locale` 文件可读。
8. 打两个 tag：`v<版本>` 与 `dsh-tool-antifriction@<版本>`，都指向发布所用的提交，一起推送。
9. `gh release create` 建 Release，附件是 npm 的打包产物，说明写在单独的说明文件里。
10. 更新本文件的已发布版本表与 [CHANGELOG](../CHANGELOG.md)。

## 已发布版本

| 版本 | 日期 | tag | 打包 | 完整性 |
| --- | --- | --- | --- | --- |
| 0.2.0 | 2026-12-13 | `v0.2.0` | 20 个文件，44.7 kB | `sha512-BwffizKPxSYcKjk9TLifPVQgWvQOx6RvUsyLbwkOs6S7DgD11NbyiH7FWTo+3xRJexMBteFrqclC/0ll95VXXA==` |
| 0.2.1 | 2026-12-13 | `v0.2.1` | 20 个文件，44.7 kB | `sha512-d/qxUeUSps6bwev1RkyR68YnA/I/oWjlr5huLSdtF9l/qe0flWj/4V6k6yedXahdxiBc3RnPs1jk1fmkmF9izQ==` |
| 0.4.0 | 2027-01-01 | `v0.4.0` | 22 个文件，57.6 kB | `sha512-47cfqkOd40AuD+4nBTQMhZR7loj6bkX4L8OPVZ3D7+inrPjjawwv5DrUcN9AspZT3CzY5QTz61VMhlOlT8xnYw==` |

0.2.1 只改描述与文案。`package.json` 与 `locale` 的中英文描述、设置页引言统一为「优化工具调用，预防一些可能的常见错误与问题」，没有行为变化。

0.4.0 适配 DSH 0.4，新增用户目录保护与插件清单缓存。已安装 0.2.1 的 profile 需要先把 DSH 核心更新到 0.4 系列，再更新插件。

已发布版本记录只列公开发布过的版本，后续版本的变化写入 [CHANGELOG](../CHANGELOG.md)。
