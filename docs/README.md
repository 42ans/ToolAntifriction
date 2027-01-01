# docs 索引

本目录保存实现说明、维护手册与调查记录。安装与升级说明见仓库根目录 [README](../README.md)，版本变更见 [CHANGELOG](../CHANGELOG.md)。

| 文件 | 内容 | 状态 |
| --- | --- | --- |
| [implementation.md](implementation.md) | 文件地图、关键机制、设置页与验证范围 | 与代码同步维护 |
| [hot-update.md](hot-update.md) | 宿主半与浏览器半的重载链路、支持范围、卸载清理与边界 | 随 DSH HMR 约定维护 |
| [limitations.md](limitations.md) | 兼容范围、已知限制与后续方向 | 有新的通用限制时更新 |
| [handbook.md](handbook.md) | 版本差异手册的字段、检测模式写法与新增条目流程 | 与 `data/handbook.js` 同步维护 |
| [lessons.md](lessons.md) | 真实工具调用事故的经过、机制、防护范围与边界 | 与 `lib/home-guard.js` 同步维护 |
| [dsh-boot-stall.md](dsh-boot-stall.md) | DSH Web 打开或从后台返回时分段加载的根因、实测与插件侧缓解 | 已定位，缓解已通过端到端验证 |
| [release.md](release.md) | 发布步骤与已发布版本记录 | 每次发布时更新 |
