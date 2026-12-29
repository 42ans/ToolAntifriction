# 发布

npm 包名 `dsh-tool-antifriction`，仓库 `https://github.com/42ans/ToolAntifriction`。两处同时发布：npm 是安装来源，GitHub 是源码、变更说明与附件。

## 每次发布的步骤

1. 升 `package.json` 的版本，同步 `package-lock.json`。
2. 跑 `node --test` 与 `npm pack --dry-run`，核对文件清单与体积。
3. 核对 `git status`、待提交差异与发布文件，确认没有开发机的 profile 补丁、源码绝对路径、用户名、端口或临时文件。开发机配置只保留在本机用户目录，不进入仓库、tag、Release 或 npm 包。
4. 提交并推送到 `main`。
5. `npm publish`。开启双重验证的账号会触发浏览器授权，确认后由 npm 返回一次性 token。
6. 等 registry 落盘：`npm view dsh-tool-antifriction dist-tags.latest` 显示新版本为止。`dist.integrity` 与本地 `npm pack` 的输出逐字比对。受理返回的 `202` 只表示已接收。
7. 从 registry 装回一次：`npm i --prefix <临时目录> dsh-tool-antifriction@<版本>`，确认入口可导入、`Config` 可解析、`locale` 文件可读。
8. 打两个 tag：`v<版本>` 与 `dsh-tool-antifriction@<版本>`，都指向发布所用的提交，一起推送。
9. `gh release create` 建 Release，附件是 npm 的打包产物，说明写在单独的说明文件里。
10. 更新本文件与 `docs/status.md`。

## 已发布版本

| 版本 | 日期 | tag | 打包 | 完整性 |
| --- | --- | --- | --- | --- |
| 0.2.0 | 2026-12-13 | `v0.2.0` | 20 个文件，44.7 kB | `sha512-BwffizKPxSYcKjk9TLifPVQgWvQOx6RvUsyLbwkOs6S7DgD11NbyiH7FWTo+3xRJexMBteFrqclC/0ll95VXXA==` |
| 0.2.1 | 2026-12-13 | `v0.2.1` | 20 个文件，44.7 kB | `sha512-d/qxUeUSps6bwev1RkyR68YnA/I/oWjlr5huLSdtF9l/qe0flWj/4V6k6yedXahdxiBc3RnPs1jk1fmkmF9izQ==` |

0.2.1 只改描述与文案。`package.json` 与 `locale` 的中英文描述、设置页引言统一为「优化工具调用，预防一些可能的常见错误与问题」，没有行为变化。

## 待发布

0.4.0 适配 DSH 0.4：`engines.dsh` 改为 DSH 0.4 系列的兼容范围，`schemastery` 跟到 `~3.21.0`，浏览器半的关联服务键改为 `remote:settings`，周期探测改用注入的 `std:timer`，工具清单改从 `context.toolStep.declarations` 读取并以 `ctx.tools.getAll(context.scope)` 作为回退。它同时包含原 0.3.0 的第六项能力与设置页开关，对应第一条经验 `powershell-home-readonly`，见 [lessons.md](lessons.md)；以及宿主卸载回归测试、[hot-update.md](hot-update.md) 的热更新范围与 [limitations.md](limitations.md) 的已知限制。版本号已在 `package.json` 与 `package-lock.json` 中升好，发布流程尚未执行，上表不收录未发布版本。

## 尚未完成

DSH 插件市场按静态索引收录，条目要求仓库创建满一天。索引 JSON 与索引地址放在发布之后单独处理。
