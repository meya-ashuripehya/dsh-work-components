# 宿主生命周期与 UI 检查边界

状态日期：2026-12-17。0.5.6 已补充 DSH 0.3.0-rc.3 / 0.3.0-rc.4 的隔离 Web 接口与 JSONL 会话验证，详见 [rc.3 记录](./compatibility-0.5.6-rc3.json)和 [rc.4 记录](./compatibility-0.5.6-rc4.json)。下文 0.5.1 / 0.5.2 记录为历史证据；未重跑的浏览器交互、模型对话、外部通道与 UIA 仍为 not-run。

## 已有证据

- 0.5.1 的 npm 真实 tarball、生产依赖安装、完整性和发布经纪人附件均已在隔离目录检查。它不等于启动了 DSH。
- 本机 Desktop 0.2.2-rc.5 的现用设置页曾显示插件，只能证明当时菜单注册，不是候选版本的隔离安装认证。
- 2026-12-04 再次执行本机 Desktop CLI 的 --help，退出码为 0 但没有输出；不能把这类返回值当成安装或激活成功。

## 已补充的 0.5.2 隔离验证

官方 npm Web CLI 0.2.2-rc.5、Node 24.21.0、临时 DSH_HOME：tarball 安装与配置合成通过；浏览器显示 v0.5.2、1 running；工作组件设置页可用，笔记开关保存后重载仍启用；停用插件后两个插件 API 均返回 404；官方 CLI 移除后依赖和 bundle 条目消失，重新安装并启动后设置 API 返回 200。详见 [verification.json](./verification.json)。

## 仍需独立证据

- 图片卡片、预览与侧栏入口。
- 经纪人启动后的 UI Automation 控件读取、点击与输入。

Windows CI 的编译、完整性测试与包安装不是 UIA 端到端验证。verify-package --host 在没有证据文件时保持 status=not-run、certified=false；不能将其退出码 0 写成通过认证。

## 下载证据

0.5.1 的 Release 附件已公开并实际下载，大小与 SHA-256/SHA-512 均已和发布包清单核对。本记录不再沿用旧候选“附件尚未上传”的结论；下载和校验通过仍不表示 UI Automation 已运行。
