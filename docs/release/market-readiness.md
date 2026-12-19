> 2026-12-18：0.5.7 发布检查通过。包含席位与通道路由修复及实验性联机桌面；完整检查、生产安装、rc.3/rc.4 官方门控与隔离 Web API 通过。证据见 [verification-0.5.7.json](./verification-0.5.7.json)。真实通道、公网联机和交互界面未实测。社区目录按各自规则自动同步或由维护者审核，不代表官方认证。

> 2026-12-17：0.5.6 发布记录，增加精确的 DSH 0.3.0-rc.3 / 0.3.0-rc.4 兼容及生产默认配置检查。验证范围见 [兼容性说明](../compatibility.md)；下文保留 0.5.1 / 0.5.2 历史整改记录，不代表当前 npm 可用版本或新的全面认证。

# 市场就绪说明

状态日期：2026-12-04。已发布版本为 **0.5.1**；当前整改候选为 **0.5.2**，尚未发布。目录收录、官方加载契约、依赖审计与真实宿主运行是不同的结论。

## 已发布的 0.5.1

- npm latest 在发布核对时为 0.5.1；[发布流水线](https://github.com/meya-ashuripehya/dsh-work-components/actions/runs/47461077683)成功，附带 provenance。
- [v0.5.1 Release](https://github.com/meya-ashuripehya/dsh-work-components/releases/tag/v0.5.1) 已公开；经纪人附件已实际下载，大小 79,435,943 字节，SHA-256 与发布包清单一致。
- 实际 npm 包 2,924,772 字节、186 个成员，SHA-512、入口、清单及经纪人绑定校验通过。
- 禁用安装脚本的隔离生产安装成功，但发现 QQ 源包间接安装旧版宿主包；0.5.1 的发布检查未覆盖此依赖树问题。该版本缺少机器可读 disclosure。

## 0.5.2 整改

- QQ 运行时已自包含在 lib/channel-qq.mjs，QQ 源包改为开发依赖。
- package.json disclosure 描述网络、可配置端点、凭据来源、权限和保留范围；不声称 Windows 文件具有 POSIX 0600 权限或已加密。
- verify-package 同时检查源码与 tarball 的披露和生产依赖声明。
- verify-production-install 在临时目录禁用脚本安装真实 tarball，扫描嵌套依赖中的宿主包，并加载三个服务端入口；CI 的 Linux、Windows 和发布前均执行。
- 当前宿主声明仍精确限定 0.2.2-rc.5。已完成该版本的隔离 Web 基本生命周期和浏览器设置验证；未以更宽版本范围替代兼容测试。

## 验收边界

- tarball 预算 47,185,920 字节，市场大小门槛 52,428,800 字节；经纪人 exe 不放进 npm 包。
- 仓库经纪人清单是无哈希模板。正式发布流水线使用同次构建的 exe 填充暂存清单、上传并回读核验，再发布 npm。
- npm 安装不执行 prepare；Git 安装保留自包含 prepare，用户仍需按宿主要求授权构建。
- 无交互的 CI 不代表浏览器或 UI Automation 已验证；生命周期实测以 [机器可读验证记录](./verification.json) 和 [宿主检查边界](./host-not-run.md) 为准。
- 未申请或声称官方认证。社区目录的 Manifest 检查不等于运行或安全认证。

规则来源：[DSH 官方打包说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.zh.md)、[社区目录收录规则](https://plugin.dshdesk.com/policy)、[社区市场 STANDARD](https://github.com/bradeGithub/DSH-Plugins-Marketplace/blob/main/STANDARD.md)。
