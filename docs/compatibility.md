> 2026-12-18：0.5.7 沿用五个精确版本声明，已重新验证 rc.3 与 rc.4 的官方门控、50 轮会话撤回、上下文、工具限制、通道回复恢复及生产安装包的隔离 Web 加载。记录见 [rc.3](./release/compatibility-0.5.7-rc3.json)、[rc.4](./release/compatibility-0.5.7-rc4.json)。未复测旧三个宿主的完整生命周期，未验证真实通道或交互界面。

# 兼容性

本页只记录已经对照过的规则和明确没有运行的项目。没有出现在「已对照」里的版本，都不能写成兼容。

## 已对照的门控

规则来自官方 `@deepseek-ai/dsh-app-boot` 的 `evaluatePluginCompatibility`，已对照 0.2.2-rc.5、0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4、0.3.0-rc.5 和 0.4.0-rc.1，移植在 `src/plugin-compatibility.mjs`。单测在 `src/plugin-compatibility.test.mjs`。这七个版本的门控规则一致：有 `engines.dsh` 时只看它。

- 自身有 `engines.dsh` 时只看这一条，忽略 peer。
- 否则只检查名为 `@deepseek-ai/dsh` 或以 `@deepseek-ai/dsh-` 开头的 peer。
- peer 上的 `workspace:^`、`workspace:~`、`workspace:*` 表示当前运行时。写在 `engines.dsh` 里的 `workspace:` 不改写，算不匹配。
- 用 `semver.satisfies(runtime, range, { includePrerelease: true })`。
- 没有 `engines.dsh` 也没有 `peerDependencies` 时返回跳过。跳过不是兼容。
- 不读取 `peerDependenciesMeta.optional`。写成 optional 也不会放过不匹配的运行时。
- 测试不使用 allow-version 豁免。

0.5.6 的 `engines.dsh` 与可选 peer 均为 `0.2.2-rc.5 || 0.3.0-rc.1 || 0.3.0-rc.2 || 0.3.0-rc.3 || 0.3.0-rc.4`，仅包含这五个精确版本。已发布 0.5.5 的声明仍为前三个版本，0.5.3、0.5.4 仍仅支持 0.2.2-rc.5；完整版本表见 [README](../README.md#dsh-版本兼容表)。门控匹配与宿主实测分别记录。

| 运行时 | 门控 | 实机 |
| --- | --- | --- |
| `0.4.0-rc.1` | 0.5.10声明匹配 | 官方门控、50 轮 JSONL 撤回后续写、预设上下文过滤、工具限制及通道回复恢复通过；完整检查、冒烟、生产安装与实际安装包 Web 接口验证通过，见下方记录 |
| `0.4.1-alpha.1` | 0.5.10现有范围已覆盖 | 已适配 `ctx.use()`；官方门控、50 轮撤回后续写、预设上下文过滤、工具限制、MCP 生命周期及模拟通道回复恢复通过；10 个本机自定义预设在隔离 profile 中均正常加载 |
| `0.3.0-rc.5` | 0.5.9声明匹配 | 官方门控、50 轮 JSONL 撤回后续写、预设上下文、工具发现及会话限制、Telegram/QQ 回复恢复通过；完整检查、冒烟、生产安装和实际安装包的隔离 Web API 验证通过，详见下方记录 |
| `0.3.0-rc.4` | 0.5.6 的声明匹配 | 官方门控、隔离 Web 启动、设置/组件 API 200、50 轮 JSONL 撤回后续写、预设上下文、工具发现与会话限制及 Telegram/QQ 回复恢复通过 |
| `0.3.0-rc.3` | 0.5.6 的声明匹配 | 官方门控、隔离 Web 启动、设置/组件 API 200、50 轮 JSONL 撤回后续写、预设上下文、工具发现与会话限制及 Telegram/QQ 回复恢复通过 |
| `0.3.0-rc.2` | 0.5.5 的声明匹配 | 官方门控、隔离 Web 启动、设置/组件 API 200、50 轮 JSONL 撤回后续写、预设上下文、工具发现及 Telegram/QQ 回复恢复通过 |
| `0.3.0-rc.1` | 0.5.5 的声明匹配 | 独立官方 Web CLI 安装、启动、设置与组件 API、笔记启停与设置保存通过；官方 Session / JSONL 后端的 50 轮撤回、重开、继续写入通过 |
| `0.2.2-rc.5` | `engines.dsh` 匹配 | 2026-11-25 重启本机 Desktop 后，设置页左侧有「工作组件」，页内能看到组件列表 |
| `0.2.1-rc.5` | 不匹配，不再宣称 | 上一轮对照过门控，没有完成隔离安装 |
| `0.2.0-rc.2` | 不匹配，未验证 | 未运行 |
| `0.2.0` | 不匹配，不宣称兼容 | 未运行 |
| 后续 0.3.x（如 `0.3.0-rc.6`、`0.3.0`、`0.3.1`） | 0.5.9 策略允许加载，以保持自动更新可用 | 未运行，不记为实测通过 |
| `0.3.0-alpha.1`、`0.4.0-alpha.1`、0.5.x（含 alpha / RC）及其他未覆盖版本 | 不匹配 | 未运行 |
| 2026-11-25 本机 Desktop | 当时 `%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app.asar` 是 `@deepseek-ai/dsh-desktop` `0.2.2-rc.5` | 历史验证记录，不代表当前安装版本 |

捆绑进 `devDependencies` 的宿主包没有抄进 `peerDependencies`。

## 0.4.1-alpha.1 验证

0.4.1-alpha.1 的增量验证见 [compatibility-0.5.10-041alpha1.json](./release/compatibility-0.5.10-041alpha1.json)。同一版本保留原有加载范围，新增对 Cordis `ctx.use()` 的兼容调用；旧宿主读取未知 `use` 属性可能抛错，已通过受保护的能力探测回退到 `ctx.plugin()`。新版本官方预设注册表验证了 10 个本机自定义声明，均无加载失败；没有修改用户 profile，也没有自动启用电脑操作。新版本将电脑操作改为预设级 `tool-cua` 插件，未声明它的自定义预设不会自动获得 `cua_run_code`。Desktop 交互、真实模型回合与外部通道收发不在本次验证范围内。上游变更见 [官方发布说明](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.1)。

## 0.4.0-rc.1 验证

0.5.10新增 `>=0.4.0-rc.1 <0.5.0-0`，保持已覆盖的 0.2/0.3 范围。后续 0.4.x 获准加载不代表逐个实测，0.5 的预发布与正式版仍被拒绝。官方隔离宿主使用 Node 24.22.3，验证数据均为新建测试会话，不读取或修改用户会话。记录见 [compatibility-0.5.10-04rc1.json](./release/compatibility-0.5.10-04rc1.json)。Desktop UI、更新重启、真实模型对话、外部通道收发和 SQLite 物理撤回未实测。

MCP 连接另用官方 0.4.0-rc.1 和 0.3.0-rc.5 客户端验证了旧式 stdio 握手、工具列举与调用、清理及同名重挂（`scripts/verify-dsh-mcp.mjs --host-dir <隔离宿主>`）。新版托管接口使用独立服务作用域，避免与内置 MCP 管理器冲突；stdio 兼容网关明确拒绝 `server/discover`，让客户端采用 `initialize`，解决旧 FastMCP 静默忽略新探测的问题。HTTP 连接保持宿主原有协商。隔离宿主对本机 OfficeMCP、Chrome 安装进行了额外连接测试：两者完成 MCP 工具注册，Office 工具能返回结果；Office COM 应用识别及 Chrome 浏览器调试连接仍有独立限制，不据此宣称所有工作软件均已连通。

## rc.5 验证

0.5.9采用 `0.2.2-rc.5 || >=0.3.0-rc.1 <0.4.0-0`：允许从 rc.1 起的后续 0.3.x 加载，使插件自身的自动更新保持可用；0.4 的预发布与正式版本均被拒绝。实测证据仍只覆盖列出的具体版本，未验证版本不因此记为通过。已经发布的 0.5.8 包不会因此自动兼容 rc.5。验证使用独立官方宿主与 Node 24.22.3，不访问本机配置、预设或会话。机器记录见 [compatibility-0.5.9-rc5.json](./release/compatibility-0.5.9-rc5.json)。真实模型对话、外部 QQ/Telegram 收发、Desktop 更新退出确认、交互界面和 SQLite 物理撤回仍未实测。

## rc.3 / rc.4 验证

2026-12-17：[DSH 0.3.0-rc.4](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.4) 已用同一套官方隔离宿主验证，覆盖会话撤回后续写、预设上下文、工具禁用限制、通道回复恢复和实际安装包的 Web 加载。记录见 [compatibility-0.5.6-rc4.json](./release/compatibility-0.5.6-rc4.json)。Desktop 更新退出确认、完整模型对话与真实通道收发仍未实测。

2026-12-17：[DSH 0.3.0-rc.3](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.3) 已用 Node 24.22.3 和独立宿主验证。除了 50 轮会话撤回、上下文过滤和通道回复恢复，还验证了会话禁用全部工具时，目录查询及此前钉选的工具不会扩大可用范围。机器记录见 [compatibility-0.5.6-rc3.json](./release/compatibility-0.5.6-rc3.json)。未验证真实模型对话、真实通道收发、Desktop 更新退出确认或 UIA。

## 三层 inject

| 层 | 位置 | 值 |
| --- | --- | --- |
| 包级客户端 | `package.json` `dsh.client.inject` | `@deepseek-ai/dsh-client-ui-renderer`（`super(ctx, "slots")`）、`@deepseek-ai/dsh-client-ui-conversation`。`0.2.2-rc.5` 里没有 `@deepseek-ai/dsh-client-runtime`，也没有独立的 `@deepseek-ai/dsh-client-ui-slots` 包 |
| 浏览器客户端 | `lib/client.js` | 服务名 `slots`、`sessions`、`uiConversation`；`sessions` 是宿主服务名，不是客户端包名。0.3.0-rc.1 的宿主 Session Store 实现在 `@deepseek-ai/dsh-session-store` |
| 服务 | `src/index.mjs` | `tools`、`agents`、`sessions`、`sessionController`、`schedule` |

`exports["./client"]` 指向 `lib/client.js`，给浏览器加载。不要用 Node 的 import 结果判断这个入口。

## 生命周期证据

2026-12-13：0.5.5 候选已在 Node 24.22.3、官方 DSH 0.3.0-rc.1、独立 DSH_HOME 下完成 tarball 安装、配置合成、Web 启动、设置与组件 API 200，以及笔记启停、预设配置保存后读回。直接使用官方 Session 和 JSONL 后端验证了 50 轮记录、物理撤回最后一轮、官方后端重开以及继续追加，序号保持连续。另有预设上下文与无工具模式回归测试。机器记录见 [compatibility-0.5.5.json](./release/compatibility-0.5.5.json)。浏览器交互、完整模型对话、QQ/Telegram 外部收发和 Desktop UIA 未在此新宿主上实测。

0.3.0-rc.1 自身要求 Node `^24.22.3 || >=26.13.1`。默认存储仍为 JSONL；SQLite 是可选后端，插件暂不支持其物理撤回。撤回与自动回撤前会核对 `sessionPersistence.stat()` 的后端类型和文件位置，非 JSONL 或文件不一致则拒绝修改；不能通过改写迁移前的旧 JSONL 实现数据库撤回。其他依赖磁盘 JSONL 的实验性功能亦未声明支持 SQLite。

重现会话验证（`--host-dir` 指向隔离安装了官方 0.3.0-rc.1 及其 peer 的目录；用符合宿主要求的 Node 执行，`--home` 必须是新目录）：

```sh
node scripts/verify-dsh-0.3.mjs --host-dir <isolated-host> --home <new-test-home> --report <report.json>
node scripts/verify-dsh-context.mjs --host-dir <isolated-host> --report <context-report.json>
node scripts/verify-dsh-tools.mjs --host-dir <isolated-host> --report <tools-report.json>
node scripts/verify-dsh-channel-replies.mjs --host-dir <isolated-host> --report <replies-report.json>
```

2026-12-14：针对 [DSH 0.3.0-rc.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.2)，在 Node 24.22.3 和独立 DSH_HOME 下验证官方门控、50 轮 JSONL 撤回后重开与续写、预设上下文过滤、工具发现和 Telegram/QQ 回合结束及退出时回复恢复。以实际 tarball 的生产安装验证隔离 Web 启动、设置和组件 API 200；不使用兼容豁免。验证范围及未运行项见 [rc.2 记录](./release/compatibility-0.5.5-rc2.json)。未验证 Desktop 更新退出确认、交互界面或真实通道收发。

上下文验证使用官方 `installModelSelection`、`agentEvents` 和 `createScope`，先加载插件再创建 Agent，重复 50 轮原生模型切换提示生成与写入前过滤，覆盖预设切换、字面用户正文和卸载恢复。只在发送前过滤无法阻止历史界面显示注入，因此插件同时监听每个 Agent 的 `agent/pre-step`，且在 `agent/created` 后安装于宿主中间件外层。

工具目录验证使用官方 `ToolsService` 和 `NativeToolRegistry`，覆盖启用 5 个牌类工具、自然语言查询与精确查询 `card_open`、会话限制以及停用后卸载。DSH 0.3 移除了旧的 `schemas()` / `view()`；目录读取改为优先 `getAll(scope)`，不在空结果或读取失败时回退到不受限的全局目录，工具归属沿宿主提供的 `origin` 定义链核对。

2026-12-04：0.5.2 候选已使用官方 Web CLI 0.2.2-rc.5、Node 24.21.0 和独立 DSH_HOME 验证 tarball 安装、配置合成、Web 激活、浏览器插件 Running、设置保存与重载、停用后 API 撤销，以及移除后重装和 API 恢复。证据见 [verification.json](./release/verification.json)。图片/文件卡片、模型驱动完整对话和桌面经纪人 UI Automation 尚未实测；不宣称全面认证。
