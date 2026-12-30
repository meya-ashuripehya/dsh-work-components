# dsh-work-components（工作组件）

English: a DeepSeek Harness plugin that mounts MCP servers for work software. Web client platform is `dsh.client.platform=web`. Install from npm with `dsh plugin add dsh-work-components` using the Web host CLI, or the Desktop host's own `dsh` CLI when that profile is verified. Desktop control is not inside the npm tarball; enable it from the settings page, which downloads a checksum-pinned Windows broker. Git installs still run `prepare` and need a local build. Published versions have separate DSH compatibility declarations; see the version compatibility table below.

兼容 DeepSeek Harness（DSH）的插件，用来统一挂载和管理「控制其他工作软件」的 MCP 服务器（Office / 创作工具 / Windows 桌面 / Notion / Cloudflare / GitHub / ComfyUI 等）。每个工作组件以 `@deepseek-ai/dsh-mcp-client` 子插件的形式挂载：不写进 profile，随本插件卸载，设置改动后只重挂受影响的组件。

自有代码采用 [MIT 许可证](./LICENSE)。`vendor/dsh-tools/` 是 DeepSeek 的代码副本，版权归 DeepSeek，许可同样是 MIT，全文和保留义务见 [NOTICE](./NOTICE) 与 [vendor/dsh-tools/LICENSE](./vendor/dsh-tools/LICENSE)。

文中的产品名称只用来说明兼容对象，是各自权利人的商标。本项目与 DeepSeek、微软、Blender Foundation、Unity Technologies、Figma、Adobe、Google、Godot Foundation、Notion、Cloudflare、GitHub、Comfy、FFmpeg、Obsidian 等没有隶属、赞助或授权关系。设置页图标是通用线条；仓库不收录第三方产品标志。插件自身设置页的实装截图见下文「实装截图」。

| 组件 | MCP 服务器 | 工具名前缀 | 前提（简述） |
|---|---|---|---|
| Office | [OfficeMCP](https://github.com/officemcp/officemcp)（COM） | `mcp__officemcp__` | Windows + Office（Word / Excel / PowerPoint 等） |
| Blender | [mcp-for-blender](https://github.com/ahujasid/blender-mcp)（PyPI） | `mcp__blender__` | Blender 开着并启用对应插件 |
| Unity | [mcp-for-unity / mcpforunityserver](https://github.com/CoplayDev/unity-mcp)（Coplay） | `mcp__unity__` | Unity 编辑器装了 MCP for Unity 包并开着工程 |
| Figma | [figma-console-mcp](https://github.com/southleft/figma-console-mcp)（npm；也可改连官方桌面版 MCP） | `mcp__figma__` | Figma 桌面版 + Desktop Bridge（console）或 Dev Mode 官方 MCP |
| After Effects（已验证） | [ae-mcp-pro](https://github.com/Yavinesh2025/ae-mcp-pro)（默认 1.0.0） | `mcp__aftereffects__` | Windows / AE 26.0 已实测连接、动画、保存与渲染；[设置说明](./docs/aftereffects.md) |
| Photoshop | [@alisaitteke/photoshop-mcp](https://github.com/alisaitteke/photoshop-mcp)（npm，COM / ExtendScript） | `mcp__photoshop__` | Windows（或 macOS）装有 Photoshop 并开着 |
| Chrome | [chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp)（npm） | `mcp__chrome__` | 本机 Google Chrome；可独立启动或连已有实例 |
| Windows | [Windows-MCP](https://github.com/CursorTouch/Windows-MCP)（PyPI） | `mcp__windows__` | Windows；stdio 由插件拉起，或连已有 HTTP 服务 |
| 桌面控制 | 按需下载的经纪人（UI Automation） | `mcp__desktop__` | Windows；npm 包不含 exe。设置页「下载安装」校验 SHA-256/SHA-512 后才能启用 |
| Notion | [Notion MCP](https://developers.notion.com/docs/mcp)（经 [mcp-remote](https://github.com/geelen/mcp-remote) OAuth 桥） | `mcp__notion__` | 首次 OAuth；token 在 `%USERPROFILE%\.mcp-auth` |
| Gmail | 插件自带（IMAP `imap.gmail.com` / SMTP `smtp.gmail.com`） | `mcp__gmail__` | 需要填写地址和应用专用密码；`send_message` 会直接发信 |
| Cloudflare | [Cloudflare API MCP](https://github.com/cloudflare/mcp-server-cloudflare)（经 mcp-remote） | `mcp__cloudflare__` | 首次 OAuth（scope=offline_access） |
| Cloudflare Docs | [Cloudflare Docs MCP](https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-catalog/)（公开 HTTP） | `mcp__cloudflare-docs__` | 无需登录 |
| GitHub | [GitHub MCP](https://github.com/github/github-mcp-server)（托管 HTTP） | `mcp__github__` | PAT：设置 `githubToken` 或环境变量 `GITHUB_MCP_PAT` |
| ComfyUI | [comfy-mcp](https://github.com/Comfy-Org/comfy-mcp)（PyPI） | `mcp__comfyui__` | 本机 ComfyUI / comfy-cli |
| Godot | [godot-ai](https://github.com/hi-godot/godot-ai)（PyPI，`godot-ai attach`） | `mcp__godot__` | Godot 4.7+ 编辑器开着项目，且项目启用了同版本 Godot AI 插件 |
| FFmpeg | [Kinocut](https://github.com/KyaniteLabs/kinocut)（PyPI `kinocut`，原 mcp-video） | `mcp__ffmpeg__` | 本机已安装 ffmpeg/ffprobe（PATH 或设置路径） |
| Obsidian | [obsidian-mcp-server](https://github.com/cyanheads/obsidian-mcp-server)（npm） | `mcp__obsidian__` | Obsidian 开着 + 社区插件 Local REST API + API 密钥 |
| REA 逆向分析 | [rea-agents](https://github.com/morluto/rea)（npm `rea-agents@6.4.0`） | `mcp__rea__` | Node.js ^22.19 / ^24.11 / >=26；原生二进制另需 Ghidra/Hopper/IDA |
| DeepSlate | [deepslate-mcp](https://github.com/Philogag/deepslate-mcp)（MIT，启动本机检出目录，不内置） | `mcp__deepslate__` | 本机已 clone 并 `npm install && npm run build`；Node.js 20+ |
| Cursor | [cursor-delegate-mcp](https://github.com/andreilungeanu/cursor-delegate-mcp)（npm `cursor-delegate-mcp`） | `mcp__cursor__` | 本机已安装并登录 Cursor CLI（`cursor-agent`）；Node.js 20+ |
| Ghidra | [pyghidra-mcp](https://github.com/clearbluejar/pyghidra-mcp)（PyPI `pyghidra-mcp`） | `mcp__ghidra__` | 本机 Ghidra + JDK 21（`GHIDRA_INSTALL_DIR` 或设置项）；uv |
| ILSpy | [ILSpy-MCP](https://github.com/cervonwong/ILSpy-MCP)（MIT，本机 `ILSpy.Mcp.exe`，不代下载） | `mcp__ilspy__` | 把 release 解压到 `%USERPROFILE%\Tools\ilspy-mcp\`，或在设置里填绝对路径 |
| Termalin | [Termalin MCP](https://termal.in/mcp)（本机 `termalin-mcp` 或托管 HTTP） | `mcp__termalin__` | 本机：已安装并运行 Termalin 应用；托管：Pro / 试用的 API 密钥 |
| KiCad | [KiCad MCP Pro](https://github.com/oaslananka/kicad-mcp-pro)（社区，`uvx kicad-mcp-pro`，不内置） | `mcp__kicad__` | 本机 uv（uvx）；ERC / DRC / 导出需 KiCad（kicad-cli） |
| Fusion | [Autodesk Fusion MCP Server](https://help.autodesk.com/view/ADSKMCP/ENU/)（Fusion 内置，本机 HTTP 27182） | `mcp__fusion__` | Fusion 开着，并在首选项里启用 MCP 服务器 |
| FreeCAD | [freecad-mcp](https://github.com/neka-nat/freecad-mcp)（社区，`uvx freecad-mcp`，不内置） | `mcp__freecad__` | 本机 uv；FreeCAD 装好 MCP 插件并启动 RPC 服务器（9875） |
| MATLAB | [MATLAB MCP Server](https://github.com/matlab/matlab-mcp-server)（官方 Go 可执行文件，不内置） | `mcp__matlab__` | 本机 MATLAB（有效许可）+ 自行下载的服务器 exe |
| ESP-IDF | [ESP-IDF MCP 服务器](https://developer.espressif.com/blog/2026/04/esp-idf-tools-mcp-server/)（`idf.py mcp-server`） | `mcp__espidf__` | ESP-IDF v6.0+（EIM 安装）+ 项目目录 |
| 串口 | [serial-mcp-server](https://github.com/es617/serial-mcp-server)（社区，`uvx`，不内置） | `mcp__serial__` | 本机 uv；串口设备 |
| Rhino | [RhinoAI](https://github.com/mcneel/RhinoAI)（官方，默认）或 [rhinomcp](https://github.com/jingcheng-chen/rhinomcp)（社区） | `mcp__rhino__` | Rhino 8 开着并装好对应插件 |
| Altium | [eda-agent](https://github.com/salitronic/eda-agent)（社区，不内置） | `mcp__altium__` | Altium Designer 开着 + 自行安装的 eda-agent |

组件依赖的运行时（uv + Python，或 Node.js）与各上游 MCP 包，都可以在设置页「下载安装」到插件数据目录的 `tools/`（见下文「数据目录」）。**新鲜安装时所有工作组件 MCP 与会话控制均默认关闭**（`*Enabled: false`），装好后在管理页逐个打开「启用」才会挂载对应 MCP。具体安装、桥接、端口与项目侧配置都在设置 UI 里完成，本 README 不重复操作步骤。

桌面经纪人 exe 不在 npm 包内。开发目录里已有 `broker/dist` 时直接使用；否则只能在设置页「下载安装」。仓库里的 `broker-manifest.json` 是无哈希模板，设置页下载会拒绝它。`publish.yml` 在同一个 tag 里编译 exe、写入哈希、上传 Release，再发布对应的 npm 包。本地构建需要 .NET SDK 8+（`npm run build:desktop`）。

### DeepSlate（Minecraft 结构渲染）

[deepslate-mcp](https://github.com/Philogag/deepslate-mcp)（MIT，© Philogag contributors；渲染引擎 [misode/deepslate](https://github.com/misode/deepslate)，MIT，© Misode）把 `.nbt` / `.schem` / `.litematic` 结构文件渲染为 PNG。本组件在「工作组件」分组，默认关闭；只启动您本机已有的 deepslate-mcp（`node <目录>/bin/deepslate-mcp.js`），不从网络下载，也不把上游源码放进本仓库。工具说明保持上游英文原文。

- **准备**：`git clone https://github.com/Philogag/deepslate-mcp`，在目录内执行 `npm install` 与 `npm run build`（需 Node.js 20+，原生依赖 `gl` 需能在本机编译或下载预编译包）；在设置中填写「deepslate-mcp 目录」，或点击「安装」把本机已有的检出目录（设置中的目录或主目录 / 桌面 / 文档下的 `deepslate-mcp`）复制到 `tools/deepslate`（原目录保留，跳过 `.git`；目录留空时自动使用该副本），再打开「启用」。
- **Mojang 资源**：材质来自您自己的 Minecraft `client.jar`（「client.jar 路径」，即 `DEEPSLATE_JAR_PATH`），或由上游首次运行时从 Mojang 下载并缓存在本机（「材质缓存目录」，即 `DEEPSLATE_CACHE_DIR`）。本插件从不打包或分发 Mojang 资源，使用须遵守 Minecraft EULA。

### Termalin（SSH）

[Termalin](https://termal.in) 是 SSH 客户端，自带 MCP 服务器。本组件在「工作组件」分组，默认关闭，不内置、也不自动安装 Termalin。工具说明保持上游英文原文。

- **本机模式**（默认）：运行 Termalin 应用自带的 stdio 服务器 `termalin-mcp`，所有套餐可用。先安装 Termalin（`winget install Termalin.Termalin`、Microsoft Store、scoop 或官网安装包），在应用「Settings → Security → Agent Access (MCP)」中允许需要的主机，并把「Connect an assistant」里显示的 `termalin-mcp` 路径填入设置 `termalinCommand`（留空时自动探测常见位置和 `PATH`）。实时终端类工具要求应用保持运行。
- **托管模式**：连接 `https://termal.in/api/v1/mcp`，请求头为 `Authorization: Bearer tk_live_…`。API 密钥在 [termal.in/account](https://termal.in/account) 的「API keys & MCP」中创建，需 Pro 或试用；只能访问已注册 Connector 的服务器，每分钟约 60 次、单次约 90 秒。密钥按其他密钥的方式保存在本机设置中，界面与接口只返回掩码。
- **不支持 OAuth**：`https://termal.in/mcp` 需要浏览器 OAuth 2.1 授权流程，插件内不支持；填写该地址会被拒绝，请改用 API 密钥端点。
- **安全**：这些工具会在服务器上执行命令和读写文件，一律视为会更改电脑的工具。只有所有者（本机桌面端，或 Telegram 用户 ID 为所有者 ID 的消息）发起的任务可以使用。代码层按 `mcp__termalin__` 前缀强制拒绝，即使该工具被误加入开放清单也不会放行。
- 连接状态和已挂载的工具数量显示在组件详情页的连接行。

### KiCad（社区 KiCad MCP Pro）

使用社区服务器 [KiCad MCP Pro](https://github.com/oaslananka/kicad-mcp-pro)。本组件在「工作组件」分组，默认关闭，经 stdio 启动用户自己的副本（默认命令 `uvx kicad-mcp-pro`，首次运行由 uv 从 PyPI 下载到 uv 缓存）。**本插件不内置、不打包、不分发其代码。**

- **许可证**：以所安装版本附带的许可证为准。2026-10-16 查看上游 main 分支 `LICENSE` 为 MIT；如所装版本采用 PolyForm Noncommercial，则只能用于非商业用途。
- **设置**：启动命令、项目目录（`KICAD_MCP_PROJECT_DIR`，留空时可用工具 `kicad_set_project` 选择）、工具配置（`KICAD_MCP_PROFILE`：default / pcb_only / build / release / expert / full）、操作模式（`KICAD_MCP_OPERATING_MODE`：readonly / write / manufacturing，默认 readonly）。
- **前提**：需要本机 uv（含 uvx，例如 `winget install astral-sh.uv`）。ERC / DRC / 导出依赖 KiCad 自带的 `kicad-cli`；实时编辑依赖正在运行的 KiCad 及其 IPC 接口。
- **安全**：write 与 manufacturing 模式会修改工程文件或生成生产文件，属于会更改电脑的工具；只读模式下的工具按「MCP 工具仅所有者」的常规规则处理。因此所有 `mcp__kicad__` 工具都只有所有者（本机桌面端，或 Telegram 用户 ID 为所有者 ID 的消息）发起的任务可以使用，代码层按前缀强制拒绝。
- 连接状态、当前配置 / 模式和已挂载的工具数量显示在组件详情页的连接行。

### Fusion（Autodesk 官方 MCP 服务器）

使用 Autodesk Fusion 内置的 [Fusion MCP Server](https://help.autodesk.com/view/ADSKMCP/ENU/)。本组件在「工作组件」分组，默认关闭，经 Streamable HTTP 连接本机服务器（默认 `http://127.0.0.1:27182/mcp`，不需要密钥），不启动任何进程。

- **许可证**：服务器随 Autodesk Fusion 提供，按 Autodesk 的使用条款使用；本插件不包含其代码。
- **启用**：在 Fusion 中打开「首选项 › 常规 › API」，勾选「Fusion MCP Server」，点「应用」。端口改过时在设置里填写完整地址。
- **只读**：服务器没有只读模式，dsh-mcp-client 也不能按工具过滤。`fusion_mcp_read` 只读；`fusion_mcp_execute` / `fusion_mcp_update` 会修改设计。需要只读时请在对话中明确要求模型只用 `fusion_mcp_read`（仅为提示，不是强制）。
- **安全**：本组件的工具会修改设计、文件或设备，属于会更改电脑的工具。所有 `mcp__fusion__` 工具都只有所有者（本机桌面端，或 Telegram 用户 ID 为所有者 ID 的消息）发起的任务可以使用，代码层按前缀强制拒绝。
- 连接状态、当前配置和已挂载的工具数量显示在组件详情页的连接行。工具说明按上游英文原样传给模型。

### FreeCAD（社区 freecad-mcp）

使用社区服务器 [freecad-mcp](https://github.com/neka-nat/freecad-mcp)，经 stdio 启动用户自己的副本（默认 `uvx freecad-mcp`）。**本插件不内置、不打包、不分发其代码。**

- **许可证**：MIT。
- **FreeCAD 侧**：按上游 README 把 `addon/FreeCADMCP` 放进 FreeCAD 的 Mod 目录，重启 FreeCAD，切到「MCP Addon」工作台，点「Start RPC Server」（端口 9875）。
- **设置**：启动命令、FreeCAD 主机（远程时传 `--host`，本机留空）、仅文字反馈（`--only-text-feedback`，不回传截图）、令牌（`FREECAD_MCP_TOKEN`，按密钥处理，不显示）。
- **安全**：本组件的工具会修改设计、文件或设备，属于会更改电脑的工具。所有 `mcp__freecad__` 工具都只有所有者（本机桌面端，或 Telegram 用户 ID 为所有者 ID 的消息）发起的任务可以使用，代码层按前缀强制拒绝。
- 连接状态、当前配置和已挂载的工具数量显示在组件详情页的连接行。工具说明按上游英文原样传给模型。

### MATLAB（官方 MATLAB MCP Server）

使用 MathWorks 官方 [MATLAB MCP Server](https://github.com/matlab/matlab-mcp-server)（Go 可执行文件），经 stdio 启动用户自己下载的 exe。**本插件不内置、不下载该程序。**

- **许可证**：只能与 MATLAB 一起使用，并受 MathWorks 软件许可协议约束；不能多人共享同一服务器。
- **安装**：从上游 GitHub Releases 下载 `matlab-mcp-server-windows-x64.exe`，在设置里填写其路径（或放进 PATH）。
- **设置**：MATLAB 安装目录（`--matlab-root`）、初始工作文件夹（`--initial-working-folder`）、显示模式（`--matlab-display-mode`）、会话模式（`--matlab-session-mode`：auto / new / existing；existing 时只连接已共享的会话）、遥测（默认关闭，传 `--disable-telemetry=true`）。
- **安全**：本组件的工具会修改设计、文件或设备，属于会更改电脑的工具。所有 `mcp__matlab__` 工具都只有所有者（本机桌面端，或 Telegram 用户 ID 为所有者 ID 的消息）发起的任务可以使用，代码层按前缀强制拒绝。
- 连接状态、当前配置和已挂载的工具数量显示在组件详情页的连接行。工具说明按上游英文原样传给模型。

### ESP-IDF（Espressif 官方 MCP 服务器）

使用 ESP-IDF 自带的 [MCP 服务器](https://developer.espressif.com/blog/2026/04/esp-idf-tools-mcp-server/)，默认命令 `eim run "idf.py mcp-server"`，经 stdio 启动；项目目录经 `IDF_MCP_WORKSPACE_FOLDER` 传入。

- **许可证**：ESP-IDF 本身（Apache-2.0），由 Espressif 提供；本插件不包含其代码。
- **前提**：用 EIM v0.8.1+ 安装 ESP-IDF v6.0 或更高版本，并安装 `mcp` 功能；设置里必须填写一个已存在的项目目录。
- **说明**：工具可编译、烧录、监视设备。串口调试另见「串口」组件。
- **安全**：本组件的工具会修改设计、文件或设备，属于会更改电脑的工具。所有 `mcp__espidf__` 工具都只有所有者（本机桌面端，或 Telegram 用户 ID 为所有者 ID 的消息）发起的任务可以使用，代码层按前缀强制拒绝。
- 连接状态、当前配置和已挂载的工具数量显示在组件详情页的连接行。工具说明按上游英文原样传给模型。

### 串口（社区 serial-mcp-server）

独立的「串口」组件（不放在 ESP-IDF 里，任何串口设备都能用），使用社区服务器 [serial-mcp-server](https://github.com/es617/serial-mcp-server)，默认 `uvx --from serial-mcp-server serial_mcp`。**本插件不内置其代码。**

- **许可证**：MIT。
- **设置**：启动命令、插件（`SERIAL_MCP_PLUGINS`，默认不加载；可填 `all` 或逗号分隔的名字）。工具名分隔符固定为 `_`（模型接口不接受带点的工具名），默认关闭追踪。
- **安全**：本组件的工具会修改设计、文件或设备，属于会更改电脑的工具。所有 `mcp__serial__` 工具都只有所有者（本机桌面端，或 Telegram 用户 ID 为所有者 ID 的消息）发起的任务可以使用，代码层按前缀强制拒绝。
- 连接状态、当前配置和已挂载的工具数量显示在组件详情页的连接行。工具说明按上游英文原样传给模型。

### Rhino（官方 RhinoAI，或社区 rhinomcp）

默认使用 McNeel 官方 [RhinoAI](https://github.com/mcneel/RhinoAI)（`rhino-mcp-router --default-version 8`，stdio）；也可在设置里改为社区 [rhinomcp](https://github.com/jingcheng-chen/rhinomcp)（`uvx rhinomcp`，连接 Rhino 内 TCP 端口，默认 1999）。

- **许可证**：两者均为 MIT；本插件不包含其代码。
- **Rhino 8 兼容性**：官方 RhinoAI 支持 Rhino 8（Rhino 9 WIP 也可，设置里选版本）；社区 rhinomcp 面向 Rhino 8。Rhino 7 两者都不支持。
- **官方**：在 Rhino 8 的 PackageManager 安装「Rhino-MCP-Platform」，运行命令 `MCPConnect` 查看路由程序命令；若不在 PATH，把完整命令填进设置。
- **社区**：在 PackageManager 安装 rhinomcp 插件，在 Rhino 中运行 `mcpstart`；可在设置中关闭脚本执行（RunCommand / RhinoScript / C#）。
- **安全**：本组件的工具会修改设计、文件或设备，属于会更改电脑的工具。所有 `mcp__rhino__` 工具都只有所有者（本机桌面端，或 Telegram 用户 ID 为所有者 ID 的消息）发起的任务可以使用，代码层按前缀强制拒绝。
- 连接状态、当前配置和已挂载的工具数量显示在组件详情页的连接行。工具说明按上游英文原样传给模型。

### Altium（社区 eda-agent）

使用社区服务器 [eda-agent](https://github.com/salitronic/eda-agent)，默认命令 `eda-agent`（按上游说明自行安装）。**本插件不内置其代码。**

- **许可证**：Apache-2.0。
- **工具数量**：完整工具集约 450 个，会占用大量上下文。默认使用上游的 `EDA_AGENT_TOOLSET=minimal`（`tool_catalog` / `tool_invoke` 按需调用全部功能），需要时可在设置里改为 full。
- **设置**：启动命令、工具集、仪表盘（默认关闭，`EDA_AGENT_DISABLE_DASHBOARD=1`）、界面自动化（可关闭）。需要 Altium Designer 正在运行。
- **安全**：本组件的工具会修改设计、文件或设备，属于会更改电脑的工具。所有 `mcp__altium__` 工具都只有所有者（本机桌面端，或 Telegram 用户 ID 为所有者 ID 的消息）发起的任务可以使用，代码层按前缀强制拒绝。
- 连接状态、当前配置和已挂载的工具数量显示在组件详情页的连接行。工具说明按上游英文原样传给模型。

## 安装

当前版本为 **0.5.10**，新增 DSH 0.4 系列加载支持，已验证宿主为 `0.4.0-rc.1`、`0.4.1-alpha.1`，保留已覆盖的 DSH 0.2/0.3 兼容范围。通过 npm 包 `dsh-work-components@0.5.10` 安装；被旧版本兼容门控拦截时需手动更新一次。改动见下文「更新日志」及 [CHANGELOG.md](./CHANGELOG.md)。

在 DSH Desktop 里让智能体用内置的 `plugin_manager` 安装 bundle（不要自己在 profile 目录里跑 npm / pnpm，`install_bundle` 会完成包安装和 bundle 选择）：

1. 对智能体说：「用 plugin_manager 的 install_bundle 安装 npm 包 `dsh-work-components`」。
2. 推荐从 **npm** 安装（发布包已含 `lib/` 构建产物）。发布 tarball 由 `node scripts/pack-release.mjs` 生成，并删掉 `scripts`（含 `prepare`），所以注册表安装不会去跑仓库里才有的 `scripts/prepare.mjs`。Git 安装仍保留 `prepare`：产物缺失或源码比产物新时会构建。若 `plugin_manager` 列出待批准的构建脚本，先确认来源再批准（pnpm ≥10 可能还需在 profile 的 `pnpm-workspace.yaml` 里允许该包）。桌面经纪人 exe 不在 tarball 里。
3. 用 `list_bundles` / `list_plugins` 确认 `dsh-work-components` 已启用；结果是 `restart-required` 时重启 DSH Desktop。替换已装的版本（升级）同样需要重启才会加载新代码。
4. 打开设置页「工作组件」，按需「下载安装」各组件并打开「启用」（新装时全部默认关闭）。

卸载：`plugin_manager` 的 `remove_bundle`。数据目录（设置、已下载的工具、GameBot 数据）不随包删除，需要时手动删掉。

要求：DSH Desktop（运行时 Node `^22.19 || >=24`，与 package.json 的 engines 一致；会话控制要用 zstd）。Office / Photoshop / Windows / 桌面控制等组件只在 Windows 上可用。安装插件本身不需要 .NET，npm 包也不附带桌面经纪人 exe。启用桌面控制前，要在设置页下载并校验经纪人，或在源码树里自行 `npm run build:desktop`。各插件版本的 DSH 声明及验证范围见下表；`optional` 不会让官方门控跳过不匹配的版本。声明仍是 `0.2.1-rc.5` 时，0.2.2-rc.5 会跳过整个 bundle，设置页不会出现「工作组件」。装好后可用设置页打开「启用」并调用 `mm_send_image` 等工具做一次冒烟。仓库 CI 在 Ubuntu 上跑 `check` + `smoke` 并用无哈希模板 tarball 做体积检查；Windows 任务编译经纪人、把同一次 exe 的哈希注入清单后校验 tarball，并把宿主 / UIA 记为未运行。

### DSH 版本兼容表

0.5.9 起，声明范围用于允许同系列更新后继续加载并运行自动更新；后续 0.3.x 获准加载不等于已经实测。0.5.9 不覆盖 0.4；0.5.10 起新增从 `0.4.0-rc.1` 开始的 0.4 系列，0.5 的 alpha、RC 和正式版仍被排除。兼容范围来自各版本实际安装包中的 `engines.dsh` 与可选 peer 声明；表中“验证”只覆盖列出的项目，不代表全部功能通过实测。更新插件不会改变旧版本安装包的声明。

| 插件版本 | DSH 兼容声明 | 发布状态与验证范围 |
| --- | --- | --- |
| `0.5.10` | `0.2.2-rc.5` 或 `>=0.3.0-rc.1 <0.4.0-0` 或 `>=0.4.0-rc.1 <0.5.0-0` | 0.4.0-rc.1、0.4.1-alpha.1 官方门控、50 轮撤回后续写、上下文过滤、工具限制及通道回复恢复通过；完整检查、冒烟、生产安装及实际安装包 Web 接口验证通过。0.4.1-alpha.1 已适配子插件挂载接口并验证 MCP 生命周期、10 个自定义预设加载；其他后续 0.4.x 允许加载不等于已实测 |
| `0.5.9` | `0.2.2-rc.5` 或 `>=0.3.0-rc.1 <0.4.0-0` | AE 已纳入正式组件，Windows / AE 26.0 已实测；rc.5 官方门控、50 轮撤回后续写、预设上下文、工具限制及通道回复恢复通过；完整检查、冒烟、生产安装和实际安装包的隔离 Web API 验证通过；详见兼容记录。真实模型对话、外部通道收发及 Desktop UI 未实测 |
| `0.5.8` | `0.2.2-rc.5`、`0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`（五个精确版本） | 发布版；自更新回滚、配置备份与更新检查开关修复。兼容声明沿用 0.5.7，未重新运行官方宿主门控；真实 Windows + DSH Desktop 自更新未实测 |
| `0.5.7` | `0.2.2-rc.5`、`0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`（五个精确版本） | 发布版；完整检查、生产安装、rc.3 / rc.4 官方门控、50 轮撤回后续写、上下文、工具限制、通道回复恢复及实际安装包的隔离 Web API 通过；真实通道、公网联机和交互界面未实测 |
| `0.5.6` | `0.2.2-rc.5`、`0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`（五个精确版本） | 正式版；rc.3 / rc.4 已通过官方门控、隔离 Web 加载、设置/组件 API、50 轮 JSONL 撤回后续写、预设上下文、工具发现与会话限制、通道回复恢复验证；旧三版本沿用 0.5.5 声明。完整模型对话、Desktop 界面与 UIA 未验证 |
| `0.5.5` | `0.2.2-rc.5`、`0.3.0-rc.1`、`0.3.0-rc.2`（仅这三个精确版本） | 正式版；0.3.0-rc.1 已验证隔离 Web 加载、设置保存与 50 轮 JSONL 撤回后续写；rc.2 已验证隔离 Web 加载、设置/组件 API、50 轮撤回后续写、工具发现、预设上下文过滤及通道回复恢复。完整模型对话、Desktop 界面与 UIA 未验证 |
| `0.5.4` | `0.2.2-rc.5` | npm 已发布；构建、回归测试与独立生产安装通过；未单独重跑该版本的交互式宿主生命周期 |
| `0.5.3` | `0.2.2-rc.5` | npm 已发布；构建、冒烟、隐私默认值与独立生产安装通过；未单独重跑该版本的交互式宿主生命周期 |
| `0.5.0`、`0.5.1` | `0.2.2-rc.5` | 历史标签中的声明；目前 npm 注册表不再提供这些版本，GitHub Release 为草稿 |
| `0.5.2` | `0.2.2-rc.5` | 历史候选；曾完成隔离 Web 安装、启动、设置保存、停用、移除和重装验证；当前无 npm 版本 |

2026-12-13 核对：官方 npm `latest` 为 `0.2.2-rc.5`，`next` 为 `0.3.0-rc.1`。DSH 0.3.0-rc.1 自身要求 Node `^24.22.3 || >=26.13.1`，插件的较低 Node 下限不能替代宿主要求。旧版本采用精确声明；0.5.9 起的加载范围及实测范围以表格为准。

0.3.0-rc.1 的适配范围为默认 JSONL 存储。可选 SQLite 后端的物理撤回尚不支持，插件会在修改记录前拒绝操作；不会把旧 JSONL 副本当作当前数据库修改。更多证据与限制见 [兼容性说明](./docs/compatibility.md)。

## 数据目录

插件不往自己的包目录写任何东西（升级时包目录会被整个替换）。可写状态都在 `$DSH_HOME/data/dsh-work-components/`（`DSH_HOME` 缺省 `~/.dsh`；可用 `DSH_WORKBENCH_DATA_DIR` 整体改位置）：

| 路径 | 内容 |
|---|---|
| `settings.json` | 没有 DSH 设置服务时的设置持久化（可用 `DSH_WORKBENCH_SETTINGS_FILE` 改） |
| `tools/` | 「下载安装」落地的 uv / Python / Node.js / 各组件（可用 `DSH_WORKBENCH_TOOLS_DIR` 改） |
| `local-components/` | 本地兼容组件源码（可用 `DSH_WORKBENCH_LOCAL_COMPONENTS_DIR` 改） |
| `gamebot/` | GameBot 的 Python 环境（`.venv`）与数据（`data/game-configs.json`、记忆等；含服务商密钥明文） |
| `cards/` | 牌类规则源（`src/rlcard/`，用户从设置页下载，不随包分发）和按游戏、会话分开的存档（`saves/`） |

从旧版本（直接在仓库目录里运行）升级时，首次启动会一次性迁移：仓库根的 `.dsh-workbench-settings.json` 移到 `settings.json`，`src/components/gamebot/data/` 移到 `gamebot/data/`；已有的 `tools/`、`local-components/` 里有绝对路径（venv），所以原地沿用并记录在 `legacy-locations.json`。迁移记录在 `migration.json`，不会重复执行。

`GET /dsh-workbench/api/settings` 返回的密钥字段（令牌、API key、密码）一律是占位值 `__dsh_secret_saved__`；POST 原样带回占位值 = 保持不变，传空字符串 = 清除。

多模态：`mm_send_image`（本地图片 → Host `attachmentId`；render=`text`+`image`；UI：`presentationMeta.mm` → turnTail MmCard，toolview 仅 pending/compact）。

地图（默认关闭）：在设置页启用并保存高德 Web 服务 Key 后，提供地理编码、地点检索、路线规划、天气预报、地图标点卡片与可点击的路线图。标点卡片在页面上可打开高德地图；发到 Telegram 时改为原生命置，不再发送静态地图图片。路线图点开后进入高德导航页，并附带可在手机打开的网页分享链接与导航深链，坐标为 GCJ-02。可将分享链接通过 Telegram 发送，或复制到系统浏览器打开；该链接适用于 iOS 与 Android。导航深链（amapuri）供 Android 与 HarmonyOS 直接打开。上述方式不写入高德账号收藏夹。Key 只保存在设置页，不读取环境变量。设置项「绕过代理」默认开启，高德请求不使用系统或环境变量中的 HTTP 代理。静态地图预览经 `attachments.saveImage` 发出，不落盘缓存。媒体卡片中的图片可点击放大。

GPT Image 2 生图（「多模态」分组，默认关闭）：在设置页填写 API Key、Base URL（默认 `https://api.openai.com/v1`）、模型（默认 `gpt-image-2`）与默认尺寸 / 质量并打开「启用」后，注册 `image_generate`（`POST {base}/images/generations`）与 `image_edit`（`POST {base}/images/edits`，multipart，1–16 张本地 png/jpg/webp 与可选 PNG 蒙版）。返回的 `b64_json` 或 `url` 图片保存到数据目录 `images/<YYYY-MM-DD>/`（上海时区），经 attachments 以图片块显示，并返回文件路径。「测试连接」只请求 `GET {base}/models`，不产生出图费用。API Key 为 secret 设置项，设置接口只返回掩码，错误信息中出现的 Key 会被打码。Telegram：两个工具都不在 `OPEN_TOOLS` 中，只有授权用户（所有者）触发的回合可用——`image_generate` 消耗付费额度，`image_edit` 会读取本机任意图片并上传到第三方。

视频理解（「多模态」分组，默认开启）：经 Google Gemini 观看视频。设置项为「启用」「Gemini API 密钥」「模型」（默认 `gemini-3.8-flash`）「长视频自动分段」（默认开启）「每段时长」（默认 600 秒）「段间重叠」（默认 5 秒）「原始视频上限」（默认 4096 MB）「YouTube 链接」「哔哩哔哩链接」与「yt-dlp 路径」；组件卡片中的状态框显示密钥来源与末四位掩码、会话工具是否已挂载、自动分段、原始视频下载上限、正在使用的 yt-dlp 版本与来源。密钥只用本组件单独配置的 `videoGeminiKey`（输入框与其他密钥一致：已保存时留空并显示「已配置 ••••xxxx」，输入新值即替换，「清除」删除）（密钥保存在组件设置中，不读取环境变量），未填写时状态为「未配置密钥」；密钥只放在请求头中，不写入日志，也不经设置接口返回。访问 Gemini 时沿用已配置的 Telegram 代理设置。

- 会话工具：`describe_video`（整体描述）与 `watch_video`（按问题与时间段观看，相同问题在全部分段都成功时直接返回上次的回答）。参数可为本机视频文件的绝对路径（自动分段开启时原始文件默认不超过 4096 MB）、YouTube 公开链接（不下载、不分段，直接交给 Gemini）或哔哩哔哩 / TikTok / 抖音链接。长视频按时间切开后合并，每段的起止时间标在原视频时间轴上；模型给出的时间戳会加上该段起点。`watch_video` 带 start/end 时只切并上传覆盖该范围的片段。不超过 14 MB 的单段内联发送，更大的经 Gemini Files API 上传，48 小时内复用。上传分段仍守入口上限（会话 200 MB、哔哩哔哩 25 MB、服务账号未配置存储桶时 20 MB）。Telegram：两个工具都不在 `OPEN_TOOLS` 中，只有授权用户（所有者）触发的回合可用（会把本机文件上传给 Google）。
- 哔哩哔哩（可选）：需要 [yt-dlp](https://github.com/yt-dlp/yt-dlp)（Unlicense，本插件不附带）。查找顺序：「yt-dlp 路径」设置 → `PATH` → 按需下载的副本。组件卡片的「下载 yt-dlp」（下载后变为「更新 / 重新下载 yt-dlp」）与棋类辅助引擎同一做法：只在设置页（本机，即所有者）点击时，从官方 GitHub 发布页取最新正式版中适合本平台的单文件程序（Windows `yt-dlp.exe`、macOS `yt-dlp_macos`、Linux `yt-dlp_linux` 等），用同一版本的 `SHA2-256SUMS` 校验 sha256（不符即删除），放到 `<数据目录>/bin/`，并记录版本；下载过程显示进度，完成后清除检测缓存。没有注册为 AI 工具。版本号先问 GitHub API（带 `User-Agent` 与 `Accept: application/vnd.github+json`）；API 失败时（常见：未登录请求每小时 60 次的上限在共用代理出口上用完，返回 403）改读 `github.com/yt-dlp/yt-dlp/releases/latest` 的跳转目标取版本号，程序与校验文件都从 `github.com/…/releases/download/<版本>/` 下载，sha256 校验照样强制。所有请求与其他下载一样走设置「下载代理」（留空时用环境变量 `HTTPS_PROXY` / `HTTP_PROXY`），失败时给出中文原因。棋类辅助引擎的下载同样改为走「下载代理」。视频下载到数据目录 `videos/<YYYY-MM-DD>/`（会话工具）。自动分段开启时原始文件默认不超过 4096 MB，随后切成不超过 25 MB 的片段；关闭自动分段时单个不超过 25 MB。未检测到 yt-dlp 或下载失败时给出原因。
- TikTok / 中国大陆抖音：默认开启，均直接使用「工作组件 › Chrome」的浏览器会话加载页面、提取当前作品的视频地址，再下载文件提交 Gemini，不经过 yt-dlp。支持视频长链接、TikTok 的 `vm` / `vt` / `/t/` 短链、`v.douyin.com` 短链和包含链接的分享文案。浏览器需已连接；可复用已打开的作品页，需要登录或验证码时在浏览器完成后重试。Cookie 不导出给 Gemini；仅上传视频文件。TikTok 文件下载沿用插件「下载代理」，抖音文件下载直连；页面加载使用 Chrome 自身网络设置。自动分段默认开启：原始文件默认不超过 4096 MB，流式落到磁盘后再分段。上传给 Gemini 的每一段仍不超过会话 200 MB；服务账号未配置存储桶时每一段不超过 20 MB，超限会继续缩短或降低分辨率，仍超限则停止且不上传。分段文件和分析结果缓存在数据目录 `videos/segments/`，按原文件指纹、分段参数、模型和凭据哈希区分；缓存与日志不写密钥明文。需要本机 FFmpeg 与 ffprobe。图文、直播和 DRM 视频不在此路径的支持范围内。
- 关闭「启用」后，上述功能全部停用：视频不再生成描述（卡片注明「视频理解未启用」），会话工具卸下；已保存的视频与描述保留。

日历（默认开启）：`calendar_show`、`calendar_event_save`、`calendar_event_delete`。公历、农历、节气和中国法定节假日（含调休）由 `lunar-javascript` 离线计算，「今天」按 Asia/Shanghai。日程写在数据目录 `calendar/events.json`，不放进设置。天气预报来自 [Open-Meteo](https://open-meteo.com/)（CC BY 4.0），填写设置项「天气城市」后按接口能提供的最长天数查询，不使用高德 Key。请求先沿用当前进程的代理，连不上时再直连一次。未填城市时历法与日程仍然可用。聊天卡片和设置页「日历」共用同一块月历，每种天气有一枚动态小图标。发到 Telegram 时，`calendar_show` 的卡片另成一条 HTML 月历（天气用对应表情），模型的文字回复仍走原通道。

牌类（默认关闭）：`card_open`、`card_look`、`card_play`、`card_close`、`card_reset`。可打二十一点、勒杜克扑克、限注德州扑克、UNO（2 至 10 人）和斗地主。规则源是 [RLCard](https://github.com/datamllab/rlcard)（MIT，钉死提交），在设置页下载到数据目录，不随本插件分发，也不运行它的对局或智能体。牌桌在对话右侧；发到 Telegram 时每一步用新图片替换上一张。对手的暗牌在公开前不会出现在工具结果或图片里。

## 实装截图

![工作组件列表](https://github.com/meya-ashuripehya/dsh-work-components/raw/main/docs/images/01-settings-workbench-list.png)

## 设置页

普通 MCP 工作组件不自动附加成熟度标签，以连接和安装状态说明当前是否可用；明确标为实验性或开发中的组件仍保留相应标注。其他尚未完成逐项端到端验证的可见功能标为「实验性功能」。隐藏功能归为「开发中功能」，默认关闭；没有标签不代表已通过端到端验证。

DSH 设置里的「工作组件」页：首页是功能列表（按分组），行首应用图标、行尾实时状态，点进该项的管理页。

| 分组 | 功能 | 列表状态（示意） | 管理页要点 |
| --- | --- | --- | --- |
| 多模态 | 媒体卡片 | mm_send_image · 可用 | `mm_send_image` 发图（API text+image；settled MmCard 在 turnTail，toolview 折叠后仍可见） |
| 多模态 | 日历 | 已启用 | 月历、农历、节假日、日程；天气城市走 Open-Meteo |
| 工作组件 | Office / Blender / Unity / Figma / Photoshop / Chrome / Godot / Windows / Notion / Gmail / Cloudflare / Cloudflare Docs / GitHub / ComfyUI / Termalin / KiCad / Fusion / FreeCAD / MATLAB / ESP-IDF / 串口 / Rhino / Altium / FFmpeg / Obsidian / REA 逆向分析 / DeepSlate / Cursor / Ghidra / ILSpy（仓库自带，标题旁不另挂徽标） | 已连接 / 已启用 / 未启用 / 未安装 / 出错 / 安装中… | 运行与连接说明、下载安装 / 卸载、「启用」、组件专属配置 |
| 本地兼容 | `local-components/<id>/` 下的用户模块（徽标「本地」；可用 env `DSH_WORKBENCH_LOCAL_COMPONENTS_DIR`） | 同上 | 与仓库自带同接口；详情页「启用」；管理页复制 PR 清单 / 打开 Compare（**不**自动 commit / push / `gh pr create`） |
| 通道 | Telegram（实验性功能，**默认关闭**） | 未启动 / 正在连接 / 已连接 / 未连接 / 出错 | 卡片内完成全部设置：启用、机器人令牌（存宿主凭据）、网络代理、所有者 / 允许的用户 ID、新会话预设、新消息插队；连接行显示实时说明或最近一条错误 |
| 游戏 | 棋类 / 牌类 | 未启用 / 已启用 | 由当前会话里的 AI 应着 |
| 游戏 | 牌类 | 未启用 / 已启用 | `card_open` 等；右侧牌桌；RLCard 在设置页按需下载，每种牌单独核对规则，不随包分发 |
| 通用 | 桌面控制 / 会话控制 / 插件更新 / uv / Node.js / 下载代理 | 已连接 / 可用 / 未安装 / 已设置… | 桌面控制随插件提供，打开「启用」即可；「插件更新」可关闭启动时自动检查；其余为会话能力、运行时与代理 |
| 基础工具 | 添加工作组件 | 提示词工具 | Token 声明 + 可复制 AI 提示词：写成**本地**模块（不装进 `tools/`）。选型**功能最全优先**；应补可配置/必填参数（中文 label）；本地阶段 `keys` + `launch`/`spec` 硬编码默认，拟议 schema 写注释；自定义键未进 schema 前不持久化。模块就位后重启 DSH，再在设置页下载安装。 |

有上游仓库的功能在标题旁显示蓝色网址文字（新标签打开）。管理页「‹ 返回」或 Esc 回列表；每页各自「保存」；「启用」拨动后立即单独保存（本地组件同样有启用开关，键 `<id>Enabled`，**缺省关**）。安装进行中列表与管理页约每 1.5 秒刷新；有组件已启动时约每 5 秒刷新以跟上「已连接」。设置命名空间：`dsh-workbench`。

### 「已连接」

优先级：安装中 / 排队中 → 出错 → **已连接** → 已启动 → 未启动 / 未安装。

- **已启动**（`status: on`）：MCP 服务器已挂载，尚未确认够得着目标程序。
- **已连接**（`status: connected`）：已启动，且 (a) 对应程序在运行，(b) MCP 层可达。

探测在 `GET /components` 时按需进行（`src/connect.mjs`）：只读、不拉起程序；结果缓存 `PROBE_TTL_MS`（6s），同一组件不并发，一轮共用一次进程列表；单次探测限时 `PROBE_TIMEOUT_MS`（15s）、工具调用默认限时 4s；请求最多等 1.5s，未完成的下次再带。工具经 `ctx.tools` 里 dsh-mcp-client 已有连接直接执行。上次已连接而本次工具超时则暂保持已连接并注明。组件重挂后旧结果作废。

| 组件 | (a) 程序在运行 | (b) MCP 够得着 |
| --- | --- | --- |
| Office | 进程 WINWORD / EXCEL / POWERPNT 等（含 Visio、Outlook、WPS 等） | `RunningApps`（COM，只读）非空 |
| Blender | 进程 blender | 已注册工具 + TCP 连插件端口（`BLENDER_HOST:BLENDER_PORT`，默认 `localhost:9876`） |
| Unity | 进程 Unity | 已注册工具 + 按 `~/.unity-mcp`（或 `UNITY_MCP_STATUS_DIR`）端口文件与默认 6400 做桥接 ping |
| Figma（console） | 进程 Figma（不含 figma_agent） | `figma_get_status` 中 `transport.websocket.available` |
| Figma（官方） | 进程 Figma | TCP 连官方 MCP 地址（默认 `127.0.0.1:3845`） |
| After Effects | AE 进程与 MCP 工具目录 | 自动检查不执行脚本；显式 direct 工具调用可能激活 AE |
| Photoshop | 进程 Photoshop | `photoshop_ping` 成功（`PSMCP_FEEDBACK=0`、`ANALYTICS_DISABLED=1`） |
| Chrome（launch） | chrome-devtools-mcp 专用配置目录被 Chrome 占用 | `list_pages` 成功（未占用时不调，避免拉起 Chrome） |
| Chrome（autoConnect） | chrome + 渠道默认配置目录有 `DevToolsActivePort` 且端口开 | `list_pages` 成功 |
| Chrome（browserUrl） | `GET <调试地址>/json/version` 成功 | `list_pages` 成功 |
| Godot | 进程名以 Godot 开头（不含 venv 里的 `godot-ai`） | 已注册工具 + `session_manage(op=list)` 有会话 + `editor_state` 成功 |
| FFmpeg | 本机能解析到 ffmpeg（PATH 或 `ffmpegPath`） | MCP 已就绪（Kinocut 不依赖常驻 GUI） |
| Obsidian | 进程 Obsidian | 已注册工具 + TCP 连 Local REST API（`obsidianBaseUrl`，默认 `127.0.0.1:27123`） |
| REA 逆向分析 | （无常驻 GUI） | MCP 已挂载（静态分析无需外部程序；原生需 Ghidra/Hopper/IDA） |
| 桌面控制 | 不要求单独的业务进程（本机桌面） | 已注册工具 + `status` 成功 |

## 架构（给开发者）

组件文件夹约定见 **[docs/component-module.md](./docs/component-module.md)**（布局、稳定导出、共享层、新增检查清单）。

```
src/
  index.mjs            宿主入口：SettingsSchema、API、mm_send_image
  components.mjs       兼容再导出 → ./components/
  components/          仓库自带组件 + shared / registry / manager
  connect-lib.mjs      「已连接」共享原语（进程 / TCP / MCP 调用）
  connect.mjs          汇总各组件 app/probe，提供 probeComponent
  tools.mjs            数据目录 / 迁移、tools/ 布局、下载、uv / Node / npm / venv 安装
  component-sdk.mjs    本地组件 SDK（shared + tools + connect-lib；构建成 lib/component-sdk.mjs）
lib/
  index.mjs            构建产物（宿主）
  local-loader-worker.mjs  构建产物（本地组件加载子进程）
  component-sdk.mjs    构建产物（本地组件 SDK，`dsh-work-components/sdk`）
  client.js            前端设置页、mm_send_image toolview（pending）与 turnTail MmCard（ModuleLoader）
office/launch.py       OfficeMCP 启动包装（stdio 友好）
cordis.patch.yml       bundle 层，插入宿主插件行
docs/component-module.md  组件模块约定（含 bundled vs local）
scripts/               build、vendor:sync、各类 smoke
locale/ icon.svg       插件管理器里的标题 / 简介 / 图标
```

**托管安装**：设置页可把 uv、Node.js 与各组件装进数据目录的 `tools/`（`.dsh-install.json` 记版本）。启动查找顺序一般为：托管 `tools/` → 设置路径 → 系统 / 旁路回退（如 uvx、`npx`、旁边的 `../officemcp`）。Figma「官方桌面版 MCP」模式走 streamable-http，不需本地包。测试可用环境变量 `DSH_WORKBENCH_TOOLS_DIR` 改落地目录。

**同源 API**（前缀 `/dsh-workbench/api`）：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST | `/settings` | 读写 `dsh-workbench` 设置（密钥打码，见「数据目录」） |
| GET | `/components` | `{ ok, dataDir, toolsDir, localComponentsDir, contributeCompareUrl, components }`；组件含 `moduleSource`（`bundled`/`local`）、`status`、`connection`、`install`、`source`（启动来源）等 |
| GET | `/components/<id>/contribute` | 仅 local：PR 清单、文件列表、compare URL、命令模板 |
| POST | `/components/<id>/install` | 开始（重新）安装，202；冲突 409。`id`：`uv` / `node` / `office` / … / `godot` / `ffmpeg` / `obsidian` |
| POST | `/components/<id>/uninstall` | 删除 `tools/` 中该安装 |
| POST | `/components/godot/addon` | body `{ project }`：把同版本插件装进 Godot 项目 |

另有 `/dsh-workbench/assets/*` 提供插件 `assets/` 静态资源。

### 从纯 MCP（cordis.patch）迁入

本机原先在 `~/.dsh/profiles/desktop/cordis.patch.yml` 里用 `@deepseek-ai/dsh-mcp-client` 直接挂的 Windows / Notion / Cloudflare / Cloudflare Docs / GitHub / ComfyUI，已收进本插件的「工作组件」。迁完后请**去掉** profile 里对应的 `mcp-*` 插入项，避免工具双重注册；备份目录示例：`~/.dsh/profiles/desktop/.backup-before-mcp-to-workbench-*`。

**新增组件**：先写本地组件目录下的 `<id>/index.mjs`（设置页「添加工作组件」提示词；宿主原语从 `dsh-work-components/sdk` 导入），再按 [docs/component-module.md](./docs/component-module.md) 合入 `src/components/` 并开 PR。本地模块由 registry 自动发现（**fork 子进程加载**，坏模块的 `process.exit` / 挂起不会拖垮宿主；仍勿运行不信任代码），与 bundled **同 id 时 bundled 优先**。宿主用 `RuntimeSettingsSchema` 合并本地 `*Enabled`（见 `src/index.mjs`）。运行时下载仍只落在 `tools/`，仓库与 npm 包都不附带已下载的 MCP 树。测试可用 `DSH_WORKBENCH_LOCAL_COMPONENTS_DIR` 指向桩目录。

## 构建与测试

```powershell
npm install
npm run build          # 不依赖已安装的 DSH；defineTool 在 vendor/dsh-tools（升级后可 npm run vendor:sync）
npm run smoke          # 假 ctx，mm_send_image → lib/smoke.png
npm run smoke:tools    # 走同一套安装代码装组件，再 MCP initialize / tools/list（可指定组件、--proxy、--skip-install、--uninstall）
npm run smoke:office   # 按插件启动方案拉起 OfficeMCP（可用 --expect-managed）
npm run smoke:connect  # 「已连接」实机冒烟（Windows）：node scripts/connect-smoke.mjs chrome …
npm run smoke:local    # 本地兼容发现 / moduleSource / contribute 清单
npm run smoke:gamebot  # GameBot 设置下发冒烟（SMOKE_GAMEBOT_URL，默认 http://127.0.0.1:8767；临时配置 / 记忆目录）
npm run check          # 语法检查 + GameBot 字段与 lib/client.js 一致性 + vendor/wsz987 与补丁一致（prepublishOnly 会先 build 再跑它）
npm run vendor:channels  # 由 npm 上的 @wsz987/channel-* 0.5.1 + vendor/wsz987/patches 重新生成 vendor/wsz987（加 -- --check 只校验）
npm run build:desktop  # dotnet publish 到 broker/dist。不进 git，也不进 npm tarball。有 .NET SDK 时 npm run build 会调用它
```

发布走 GitHub Actions（`.github/workflows/publish.yml`，npm trusted publishing / OIDC，自动带 provenance）：推送 `v*` 标签触发；本地不要 `npm publish`。

从源码挂进 DSH Desktop：在 `~/.dsh/profiles/desktop` 用 `pnpm add link:<插件目录>`，并在 `dsh.profile.bundles` 加入 `"dsh-work-components"`（若 profile 里曾直接挂同名 mcp-client，先去掉以免重复）。改 bundle 后需重启 Desktop。


### Telegram / QQ 消息携带用户 ID

在「设置 → 工作组件 → 通道 → Telegram / QQ」中，各有一个 **私聊消息携带用户 ID** 开关，位于「启用」下方，默认开启。两通道分别控制，复用原有的 `telegramIncludeMetadataPrefix` / `qqIncludeMetadataPrefix` 设置，已有开关值保留。

关闭后，新入站的私聊消息仅向模型传递正文和附件：Telegram 私聊不再附加 `[channel=… sender=… message=…]`，QQ 私聊不再附加 `[OpenID 昵称]`。群聊始终保留身份前缀，以区分发言人，不受此开关影响。内部仍用真实用户 ID 做权限判断、会话分流和回复路由。此开关不移除用户主动写在正文里的 ID，也不改写历史消息；其他独立功能的提示词注入仍由各自设置控制。保存后通道按现有配置同步机制重新连接。

### QQ 网络与图片

在「设置 → 工作组件 → 通道 → QQ」中，「私聊预设」和「绑定会话」与 Telegram 一样用下拉框选择。私聊预设从 DSH 智能体预设列表选取，填写后覆盖所选席位上的预设；席位仍提供模型和供应商。会话绑定挂在机器人设置里，改完后点页面底部的「保存」才会生效。

「使用系统代理」（`qqUseSystemProxy`）默认关闭：QQ 官方令牌与 API 请求直连；开启后沿用宿主当前的代理配置。保存后自动重连 QQ。若出现获取 `access_token` 时 `fetch failed` / `ECONNRESET`，可结合当前网络环境调整此项。该开关与插件的「下载代理」分别控制。

QQ 入站图片会保存为图片附件，并按文件内容与文件名识别类型，供支持图片输入的模型使用。仅收到 `[image: 文件名]` 文字不等于模型已获得图片；需同时检查附件下载是否成功及所选模型是否支持图片输入。0.5.1 同时修复了取消并发图片上传时可能导致宿主退出的问题。

## 按 Agent 预设配置上下文

在「设置 → 工作组件 → 通用 → 预设上下文」中，可分别多选 Agent 预设：

DSH 0.3 的新提示在每步进入会话记录前过滤，发送模型请求前再过滤已有记录。无需重建会话；保存设置后，已打开和后续创建的会话都会按所选预设执行。历史记录中的提示可能仍可见，已选规则会阻止其再次发送给模型。

- 「不注入工作目录的预设」：过滤宿主工作目录快照。
- 「不注入模型切换提示的预设」：过滤宿主模型切换通知，保留实际模型选择。
- 「无工具预设」：移除工具声明和增量工具更新，同时过滤以上两类提示。

列表留空表示不启用对应规则。保存后按会话当前预设应用到后续请求，新建会话从首次请求生效；已有会话不需要逐个修改。切换预设时会重新匹配规则。预设自身提示词与用户正文保留，磁盘历史不会因请求过滤而删除。首次加载这版代码需要重启 DSH。

## 会话控制（通用）

内置于本插件，不单独装包。当前宿主版本声明为 **0.2.2-rc.5**，处理 v4 会话日志。

### 功能

| 功能 | 入口 | 行为 |
|------|------|------|
| **撤回** | 用户消息下方操作行的「撤回」（设置 → 工作组件 → 通用 → 会话控制 可关） | 停止当前回合并释放会话，从磁盘日志中删除该回合及之后的记录，再恢复同一会话并重建前端缓存。不追加撤回占位消息，不为此次撤回创建备份。 |
| **重试** | 助手操作行的「重试」（复制与分支之间） | 先恢复会话，再保留这条用户消息，用 `surfaceOp: replace` 收起它后面的回复，然后 `followup` 同一条内容。新回复直接流在原问题下面。恢复失败时不改磁盘日志。 |
| **熔断** | 输入框「暂停」按钮（随时可用，含思考中）；或自动阈值 | 暂停只调用 `agent.cancel({ kind: 'user' }, { keepInbox: true })`。自动熔断在同一取消之后，等回合停写，再按撤回把失败尾轮从磁盘截掉。 |
| **采样** | 输入栏模型选择左侧的「采样」（不依赖上面的实验开关） | 按会话保存 temperature（0 到 2）和 top_p（大于 0 到 1），使用带数值显示的范围滑块，各自可选“使用默认”（不写入）。仅当前模型为 DeepSeek 且使用官方连接（`deepseek-official` / `deepseek-account`）时可用。切换其他模型禁用按钮、关闭弹窗；后端按请求模型再次过滤。已有同名字段保留原值。 |

### 使用注意

1. 撤回会实际删除所选回合及之后的记录，无法通过此次操作的备份恢复。插件会清理相关派生缓存，恢复同一会话 ID，并拦截重写期间的临时移除通知，避免输入框被永久标为“会话不可用”。若恢复失败，界面会提示重新打开会话。
2. 重试保留原问题，收起原回复后重新生成；它与撤回的物理删除路径不同。撤回和重新生成的内部占位消息不会传给模型。
3. 聊天内自动使用当前会话 `sessionId`，无需粘贴；设置页仍可调自动熔断阈值。
4. 自动熔断阈值在设置页「会话控制」中调整。
5. 主开关 `sessionControlsEnabled` 经 `/settings` 保存。有 DSH 设置服务时写入该服务；Desktop 无设置服务时写入数据目录的 `settings.json`（可用 `DSH_WORKBENCH_SETTINGS_FILE` 覆盖路径）。启用后聊天内撤回/重试/暂停会立即出现，无需重启。

### API（宿主）

- `GET /dsh-workbench/api/session/turns?sessionId=`
- `POST /dsh-workbench/api/session/retract` `{ sessionId, userMessageSeq? , messageId? }`
- `POST /dsh-workbench/api/session/restore` `{ sessionId }`（恢复现有会话，不发送新消息）
- `POST /dsh-workbench/api/session/regenerate` `{ sessionId, userMessageSeq?, messageId? }`
- `POST /dsh-workbench/api/session/cancel` `{ sessionId, reason? }`
- `GET /dsh-workbench/api/session/notices`
- `GET /dsh-workbench/api/session/sampling?sessionId=`
- `POST /dsh-workbench/api/session/sampling` `{ sessionId, temperature, top_p }`（`null` 或空字符串删除该项）

采样值写在数据目录 `sampling-overrides.json`。宿主 0.2.1-rc.5 把 `conversation.input.right` 画在 `conversation.input.model` 左侧同一行；按钮用该 list slot、`order: 1000`，因此紧挨模型选择。扩展字段经 `deepseekLlmApiExtensions.register` 在官方适配器发 `/messages` 前合并，不改全局 `fetch`。

## 通道 · Telegram

「通道」分组的 Telegram 卡片把机器人私聊和已允许的群聊接到 DSH 会话，功能与独立插件 `dsh-telegram-temp` 相同（文字、图片、流式回复，以及多模态工具结果图片转发）。地图标点卡片改为 Telegram 原生命置（`sendVenue`，坐标由 GCJ-02 转为 WGS-84），不发送静态地图图片。

- **默认关闭**；关闭时不加载任何通道代码。打开「启用」后才动态加载 `lib/channel-telegram.mjs`，在本插件 ctx 下挂一个 fork（channel-core → channel-harness → Telegram 适配器）；关闭开关或插件卸载时随 fork 一起清理（`ctx.effect`）。不直接写会话日志：入站经宿主 `agents` 服务进入会话。
- **令牌**写进宿主凭据（主机器人默认引用名 `TELEGRAM_BOT_TOKEN`，与 `dsh-telegram-temp` 共用，切换时无需重新填写），不写入本插件设置；`GET /settings` 只回传占位值。卡片下方可以再加机器人（实验性，未验证，不建议使用；功能仍在开发中）：每个机器人单独的令牌、账号标识和预设，各自长轮询。同一个令牌不能给两个机器人用。
- **会话**按「通道 + 账号 + 聊天」分开。主机器人仍是账号 `main`，原有私聊和群会话不变。你和另一个机器人的私聊是另一条 DSH 会话，并用那个机器人自己的预设；改预设只影响之后新建的会话，已绑定的要在该会话里 `/new`。若在桌面端把已绑定会话改成另一个预设，重启后通道仍按该会话当前预设恢复，不必先在桌面端再发一条消息。
- **会话绑定与访问策略**沿用 `~/.dsh/dsh-channels`（`bindings.json`、`storage/access/policy/v1/telegram/<账号>`）。卡片填写了所有者用户 ID 时，启动时按卡片给每个正在连接的机器人写入同一份访问策略：私聊白名单为所有者 + 允许的用户；群聊按「群聊 / 群 ID / 群内需要 @ / 群内发言人」写入（默认关闭）。留空所有者则不改已保存的策略。机器人不能自己进群，须由成员添加；默认隐私模式下 Telegram 只推送 @、回复和命令。
- **代理**：卡片填写的 HTTP 代理只用于访问 `api.telegram.org`；留空沿用宿主与环境变量。
- **多图相册（实验性）**：Telegram 中一次发送的图片相册会短暂等待约 0.7 秒，按原顺序合成一条 DSH 消息，保留图片说明。同一轮回复的多张图片以相册发送，每组最多 10 张，超过时自动拆组；单图、混合文件和带操作按钮的消息沿用原发送方式。尚未完成真实 Telegram 收发验证。
- **路由与格式**（迁移自 profile `cordis.patch.yml` 的 channels-harness / channels-telegram）：默认智能体预设、通道级 / 会话级预设覆盖、路由模式、入站元数据前缀、出站格式（默认 HTML）。
- **冲突保护**：profile 的 bundles 里仍有 `dsh-telegram-temp`（或 `@wsz987/dsh-channels`）、或宿主里已有其他插件提供的 `channels` / `channelControl` 服务时不启动，卡片显示「已由独立插件 dsh-telegram-temp 接管，请先移除该插件」等说明；运行中出现 Telegram 409（同一机器人被别处轮询）时立即停止轮询。
- **参考源码**：通道实现参考 [wsz987/dsh-channels](https://github.com/wsz987/dsh-channels)（npm：[@wsz987/channel-core](https://www.npmjs.com/package/@wsz987/channel-core) / [channel-harness](https://www.npmjs.com/package/@wsz987/channel-harness) / [channel-telegram](https://www.npmjs.com/package/@wsz987/channel-telegram) / [channel-control](https://www.npmjs.com/package/@wsz987/channel-control)，聚合包 [@wsz987/dsh-channels](https://www.npmjs.com/package/@wsz987/dsh-channels)）；行为对齐独立插件名 dsh-telegram-temp（无单独公开仓库）。完整依赖表见下文「依赖说明」。
- **补丁随仓库走**：`vendor/wsz987/<包>` 是 npm 0.5.1 打上 `vendor/wsz987/patches/*.patch` 之后的副本，构建时把 `@wsz987/channel-{core,harness,telegram}` 解析到这里并打包进 `lib/channel-telegram.mjs`，不依赖 postinstall，`npm install` 不会冲掉补丁。依赖版本在 devDependencies 里精确锁定（`.npmrc` 设 `legacy-peer-deps=true`，因为 DSH 各包 rc.2 / rc.3 的 peer 声明互相冲突）。

从 `dsh-telegram-temp` 切换：在卡片填好设置并打开「启用」（此时显示接管说明，不会轮询）→ 退出 DSH Desktop → `"%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop remove dsh-telegram-temp` → 重新打开 DSH。

## 依赖说明

下列包列在 `devDependencies`（另有 `schemastery` 与若干运行时依赖），供本机构建、类型解析，以及把「通道 › Telegram」打成自包含的 `lib/channel-telegram.mjs`。正式发布的 npm 包一般不要求用户再装这些 Harness / 通道包；宿主 DSH 仍通过 Cordis `inject`（如 `tools`、`agents`、`sessions`、`credentials`、`attachments`）提供同名服务。版权与保留义务见 [NOTICE](./NOTICE)。

### 构建与校验

| 包 | 本插件中的用途 | npm | 源码 |
|---|---|---|---|
| [esbuild](https://www.npmjs.com/package/esbuild) | `npm run build`：打包 `lib/index.mjs`、`lib/local-loader-worker.mjs`、`lib/component-sdk.mjs`，以及 Telegram 运行时 `lib/channel-telegram.mjs`；`vendor:channels` 等脚本也会用到 | [esbuild](https://www.npmjs.com/package/esbuild) | [evanw/esbuild](https://github.com/evanw/esbuild) |

### 设置 Schema

| 包 | 本插件中的用途 | npm | 源码 |
|---|---|---|---|
| [schemastery](https://www.npmjs.com/package/schemastery) | `src/index.mjs` 的 `SettingsSchema` / `RuntimeSettingsSchema`（设置注册与 API 校验） | [schemastery](https://www.npmjs.com/package/schemastery) | [shigma/schemastery](https://github.com/shigma/schemastery) |
| [@deepseek-ai/schemastery](https://www.npmjs.com/package/@deepseek-ai/schemastery) | 与通道栈（`@wsz987/channel-*`）声明的 Schema 实现对齐并锁定版本；构建 Telegram 运行时时随通道依赖解析 | [@deepseek-ai/schemastery](https://www.npmjs.com/package/@deepseek-ai/schemastery) | [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) |

### Cordis（插件运行时）

通道启用后会在本插件 `ctx` 下再挂一层 fork（`ctx.plugin`），因此构建 Telegram 包时需解析 DeepSeek 发行的 Cordis 及相关加载器，版本与宿主侧声明对齐（见 `.npmrc` 的 `legacy-peer-deps`）。

| 包 | 本插件中的用途 | npm | 源码 |
|---|---|---|---|
| [@deepseek-ai/cordis](https://www.npmjs.com/package/@deepseek-ai/cordis) | 通道 fork 的 Cordis 运行时；`@wsz987/channel-*` 的 peer / 依赖 | [@deepseek-ai/cordis](https://www.npmjs.com/package/@deepseek-ai/cordis) | [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) |
| [@deepseek-ai/cordis-plugin-loader](https://www.npmjs.com/package/@deepseek-ai/cordis-plugin-loader) | Cordis 插件加载器；由 `cordis` / 通道依赖树引入，devDependencies 精确锁定以免打包漂移 | [@deepseek-ai/cordis-plugin-loader](https://www.npmjs.com/package/@deepseek-ai/cordis-plugin-loader) | 同上 |
| [@deepseek-ai/cordis-plugin-include](https://www.npmjs.com/package/@deepseek-ai/cordis-plugin-include) | Cordis 插件 include；同上，并被 `dsh-agent-presets` 等依赖 | [@deepseek-ai/cordis-plugin-include](https://www.npmjs.com/package/@deepseek-ai/cordis-plugin-include) | 同上 |

### DeepSeek Harness 包（锁定进 Telegram 产物 / vendor）

下列 `@deepseek-ai/dsh-*` 多数**不由本仓库源码直接 import**，而是 `@wsz987/channel-harness` / `channel-telegram` / `channel-core` 的依赖；`scripts/build.mjs` 打 `lib/channel-telegram.mjs` 时从 `node_modules` 打入（版本在 `devDependencies` 精确锁定）。宿主侧同名能力则通过服务注入使用（例如 `credentials`、`attachments`、`agents`、`sessions`）。

| 包 | 本插件中的用途 | npm | 源码 |
|---|---|---|---|
| [@deepseek-ai/dsh-tools](https://www.npmjs.com/package/@deepseek-ai/dsh-tools) | ① `vendor/dsh-tools/` 副本供 `defineTool`（`npm run vendor:sync` 自本机 DSH Desktop 同步）；② 通道 harness 依赖树中的工具类型 | [@deepseek-ai/dsh-tools](https://www.npmjs.com/package/@deepseek-ai/dsh-tools) | [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)；vendor 说明见 NOTICE |
| [@deepseek-ai/dsh-llm](https://www.npmjs.com/package/@deepseek-ai/dsh-llm) | vendor 中仅保留 `HarnessError`（自该包抽取）；通道 harness 依赖中亦有 LLM 相关模块 | [@deepseek-ai/dsh-llm](https://www.npmjs.com/package/@deepseek-ai/dsh-llm) | 同上 |
| [@deepseek-ai/dsh-agent](https://www.npmjs.com/package/@deepseek-ai/dsh-agent) | 通道 harness：入站消息经宿主 `agents` 进会话；打包时解析该包 | [@deepseek-ai/dsh-agent](https://www.npmjs.com/package/@deepseek-ai/dsh-agent) | 同上 |
| [@deepseek-ai/dsh-agent-presets](https://www.npmjs.com/package/@deepseek-ai/dsh-agent-presets) | 通道路由 / 预设（默认智能体、通道级与会话级覆盖） | [@deepseek-ai/dsh-agent-presets](https://www.npmjs.com/package/@deepseek-ai/dsh-agent-presets) | 同上 |
| [@deepseek-ai/dsh-session](https://www.npmjs.com/package/@deepseek-ai/dsh-session) | 通道与会话绑定、会话生命周期（与 inject `sessions` 对应） | [@deepseek-ai/dsh-session](https://www.npmjs.com/package/@deepseek-ai/dsh-session) | 同上 |
| [@deepseek-ai/dsh-scope](https://www.npmjs.com/package/@deepseek-ai/dsh-scope) | 通道 harness 作用域 / 绑定上下文 | [@deepseek-ai/dsh-scope](https://www.npmjs.com/package/@deepseek-ai/dsh-scope) | 同上 |
| [@deepseek-ai/dsh-attachment](https://www.npmjs.com/package/@deepseek-ai/dsh-attachment) | 通道侧附件与多模态出站；宿主 `attachments`（如 `mm_send_image`）为同名服务 | [@deepseek-ai/dsh-attachment](https://www.npmjs.com/package/@deepseek-ai/dsh-attachment) | 同上 |
| [@deepseek-ai/dsh-commands](https://www.npmjs.com/package/@deepseek-ai/dsh-commands) | 通道 harness 命令面 | [@deepseek-ai/dsh-commands](https://www.npmjs.com/package/@deepseek-ai/dsh-commands) | 同上 |
| [@deepseek-ai/dsh-user-questions](https://www.npmjs.com/package/@deepseek-ai/dsh-user-questions) | 通道 / harness 用户提问交互 | [@deepseek-ai/dsh-user-questions](https://www.npmjs.com/package/@deepseek-ai/dsh-user-questions) | 同上 |
| [@deepseek-ai/dsh-invariants](https://www.npmjs.com/package/@deepseek-ai/dsh-invariants) | harness 不变量校验（通道依赖树） | [@deepseek-ai/dsh-invariants](https://www.npmjs.com/package/@deepseek-ai/dsh-invariants) | 同上 |
| [@deepseek-ai/dsh-home-paths](https://www.npmjs.com/package/@deepseek-ai/dsh-home-paths) | `$DSH_HOME` 等路径约定；`channel-core` / harness 依赖 | [@deepseek-ai/dsh-home-paths](https://www.npmjs.com/package/@deepseek-ai/dsh-home-paths) | 同上 |
| [@deepseek-ai/dsh-credentials](https://www.npmjs.com/package/@deepseek-ai/dsh-credentials) | Telegram 机器人令牌等凭据；`channel-telegram` 依赖，宿主经 `ctx.inject(['credentials'])` 读取 | [@deepseek-ai/dsh-credentials](https://www.npmjs.com/package/@deepseek-ai/dsh-credentials) | 同上 |
| [@deepseek-ai/dsh-atomic-write](https://www.npmjs.com/package/@deepseek-ai/dsh-atomic-write) | 原子写盘；由 `dsh-agent-presets` 等引入，devDependencies 锁定以免通道产物版本漂移 | [@deepseek-ai/dsh-atomic-write](https://www.npmjs.com/package/@deepseek-ai/dsh-atomic-write) | 同上 |

### 通道栈（@wsz987）与 HTTP

参考实现与独立插件名 `dsh-telegram-temp` 行为对齐（令牌、会话绑定目录、`cordis.patch` 挂载顺序等）；**公开源码仓库为** [wsz987/dsh-channels](https://github.com/wsz987/dsh-channels)（npm 聚合包 [@wsz987/dsh-channels](https://www.npmjs.com/package/@wsz987/dsh-channels)）。`dsh-telegram-temp` 本身无独立公开 Git 仓库，仅作本机 / profile 侧临时插件名出现在冲突检测与迁移说明中。

| 包 | 本插件中的用途 | npm | 源码 |
|---|---|---|---|
| [@wsz987/channel-core](https://www.npmjs.com/package/@wsz987/channel-core) | 通道契约与 `ctx.channels`；运行时 `apply` 自 **vendor 打补丁副本**（非直接 npm 原版） | [@wsz987/channel-core](https://www.npmjs.com/package/@wsz987/channel-core) | [wsz987/dsh-channels](https://github.com/wsz987/dsh-channels)（`packages/channel-core`） |
| [@wsz987/channel-harness](https://www.npmjs.com/package/@wsz987/channel-harness) | 渠道 ↔ Harness 桥（会话绑定、回复管线等）；同样解析自 **vendor 补丁副本** | [@wsz987/channel-harness](https://www.npmjs.com/package/@wsz987/channel-harness) | 同上（`packages/channel-harness`） |
| [@wsz987/channel-telegram](https://www.npmjs.com/package/@wsz987/channel-telegram) | Telegram Bot 适配器（长轮询、出站等）；**vendor 补丁副本** | [@wsz987/channel-telegram](https://www.npmjs.com/package/@wsz987/channel-telegram) | 同上（`packages/channel-telegram`） |
| [@wsz987/channel-control](https://www.npmjs.com/package/@wsz987/channel-control) | 通道控制面（配置 / 凭据 / 生命周期）；**未打补丁**，构建时从 `node_modules` 解析（见 `scripts/build.mjs`） | [@wsz987/channel-control](https://www.npmjs.com/package/@wsz987/channel-control) | 同上（`packages/channel-control`） |
| [undici](https://www.npmjs.com/package/undici) | Telegram 运行时可选 HTTP 代理：`ProxyAgent` + `fetch` 访问 `api.telegram.org`；打入 `lib/channel-telegram.mjs` | [undici](https://www.npmjs.com/package/undici) | [nodejs/undici](https://github.com/nodejs/undici) |

**Vendor 与补丁（Telegram）：** `vendor/wsz987/<包>` 由 npm 上的 `@wsz987/channel-{core,harness,telegram}@0.5.1` 加上 `vendor/wsz987/patches/*.patch` 生成（`npm run vendor:channels`；`npm run check` 校验）。补丁涵盖长轮询停滞守护、流式正文去重、入站插队、工具结果图片转发等。发布包不携带 `vendor/wsz987/`，只携带已打好补丁的 `lib/channel-telegram.mjs`。细节见上文「通道 · Telegram」与 [NOTICE](./NOTICE)。

### 群聊联机桌面

棋类与牌类共用独立网页服务。程序根据调用来源自动选择展示方式：单聊使用本地面板，群聊生成分享链接。玩家通过链接自动入座并准备，满座或开局后进入的访客自动旁观；手牌仅在本人的网页中显示，刷新可恢复座位。在「游戏 → 联机桌面」配置监听端口（默认 `18789`）及已完成映射的公网地址，保存后可检查连接。配置说明与使用限制见 [联机桌面](docs/online-tables.md)。

### 牌类

工具是 `card_open`、`card_look`、`card_play`、`card_close`、`card_reset`。`card_open` 的 `game` 可以是 `blackjack`（可省略）、`leduc`、`limit-holdem`、`uno`、`doudizhu`。规则源**不随本仓库或 npm 包分发**。设置页下载 [RLCard](https://github.com/datamllab/rlcard) 的钉死提交 `d7d0a957baf4cc7225a50522adb0164bf130a9d0`（MIT）到 `<数据目录>/cards/src/rlcard/`。一份检出给全部牌类用。许可证必须是声明的那一种，并且属于 MIT、BSD、ISC 或 Apache-2.0；GPL 等 copyleft、多份许可证混在一起、或正文对不上，都会拒绝装载。每种牌再核对自己的规则片段，缺哪一种就只拒绝那一种：

| game | 牌 | 核对 |
|---|---|---|
| `blackjack` | 二十一点 | `rlcard/games/blackjack/`：A 计 11、十与花牌计 10、爆牌时把 A 减 10、庄家不足 17 点必须要牌、终局前藏起一张庄家牌、动作只有 hit 和 stand |
| `leduc` | 勒杜克扑克 | `rlcard/games/leducholdem/`：黑桃/红桃的 J、Q、K，小盲 1，每轮最多加注 2 次，对子看手牌与公共牌点数 |
| `limit-holdem` | 限注德州扑克 | `rlcard/games/limitholdem/`：小盲 1，每轮最多加注 4 次，四条街，`compare_hands` |
| `uno` | UNO | `rlcard/games/uno/`：两人、每人 7 张、含 +4 |
| `doudizhu` | 斗地主 | `rlcard/games/doudizhu/`：0 号是地主、可出牌生成器、牌序含 A、2、B、R |

本插件的适配器自己发牌、判合法动作、走对手，**不调用 RLCard 的对局或智能体**。无限注德州（半池、一池、全下和边池）没有做，设置页也没有这一行。

和钉死版本不完全相同、需要单独记住的地方：

- 二十一点：玩家爆牌后庄家不再补牌；起手两张 21 是天成，天成高于后来凑成的 21，双方天成算和局。RLCard 把所有相同点数都当成平局，并且玩家爆牌后仍给庄家补牌。其余一致：一副牌，每手重新洗牌；不设分牌、加倍或保险；庄家软 17 也停牌。玩家凑满 21 且多于两张时不会自动停牌。
- 勒杜克：6 张牌、两人、两轮限注。小盲先行动，公开牌后加注额从 2 变成 4。这副牌每种点数只有两张，双方同时对上公共牌发不出来；若局面真的如此，平分底池。RLCard 会把底池判给先扫到的那一家。
- 限注德州：两人、52 张牌、四条街。翻牌前和小盲后的翻牌圈加注额是 2，转牌和河牌是 4。翻牌前小盲先行动，之后从上一轮收口处继续，不改成赌场常见的大盲先动。摊牌取七张里最好的五张。弃牌方的底牌保持隐藏；双方都没弃牌才摊开。奇数筹码的余数给 0 号座位。
- UNO：2 至 10 人，默认 4 人，由设置项「UNO 人数」决定，座位 0 为玩家，其余座位由插件内置的对手补齐。新开的牌局按官方规则：发牌位为最后一个座位，座位 0 先出；起手翻到 +4 会塞回去重洗；起手的跳过令座位 1 先出，起手的反转改为逆时针并由发牌位先出，起手的 +2 由座位 0 摸两张并停一轮。跳过令下家停一轮；反转改变方向，两人局中等同跳过；+2 与 +4 令下家摸牌并停一轮。牌堆用尽时，将弃牌堆除顶牌以外的牌洗回。只有没有别的牌可出时才能出 +4。摸到同色数字、同色功能牌或万能牌会立刻打出，摸到异色才留在手里。先出完手牌者胜，其余每人记 -1。对手手牌只公开张数。旧版两人存档（存档中没有 `options`）仍按原先跟随 RLCard 两人局的走法重放：起手的 +2 补给发牌位且仍由发牌位出牌，反转轮到另一人。
- 斗地主：叫分在钉死版本里被注释掉了，所以玩家固定当地主并先出牌，另外两家是农民。三张底牌公开。牌型按该版本的可出集合比较，不读取它的 27472 条动作表。炸弹大于普通牌，火箭最大。更长的顺子不会压过更短的顺子。

同一时间右侧只有一张牌桌。二十一点的存档文件名仍是会话身份的摘要，和原来一样；其它牌类把游戏名一并算进文件名。正文只记种子和已经发生的动作（含对手走出的动作），不写每张牌，因此暗牌不会出现在存档文本里。桌面用当前会话 id；Telegram 用聊天 id 加话题 id。未完成的同一种牌在同一身份里 `card_open` 会续上。`card_reset` 只清这个身份的指定游戏；没写游戏时清当前牌桌的那一种。`lastResult` 只来自这一种牌、这一个身份的上一手。换一种牌、换一个会话，都看不到那一手，也看不到它的结果。

发到 Telegram 时，每一步先发新的牌桌图片，再删掉上一张。图片标题只用点阵里有的字母（LED、HOLD、N1、DD）。群里只有发起这手的人可以直接行动。`card_look` 和 `card_play` 对非授权用户开放；`card_open`、`card_close`、`card_reset` 会下载或写存档，仍受授权用户闸门限制。

### 棋类辅助引擎（按需下载，独立进程）

下列引擎**不随本仓库或 npm 包分发，也不与本插件链接**。只有在设置页「棋类」里某一棋种的棋盘（本体）下载完成后，点该棋种的「下载辅助引擎」，才会从各项目的**官方 GitHub 发布页**下载钉死版本（`src/boards/assist/specs.mjs` 记有地址与 sha256，校验不符即放弃），解压到 `<数据目录>/boards/assist/<引擎>/`。运行时作为**独立子进程**，只经 stdin/stdout 文本协议通信（UCI、piskvork / Gomocup、KataGo analysis JSON）；每局一个长驻进程，`board_close`、关闭棋类、移除引擎或 DSH 退出时结束。引擎缺失或出错时只是不给提示，不影响棋局。下载棋盘本体不会下载辅助引擎。

| 棋种 | 引擎 | 许可证 | 版本 / 资产 | 本插件中的用途 |
|---|---|---|---|---|
| 中国象棋 | [Pikafish](https://github.com/official-pikafish/Pikafish) | GPL-3.0（NNUE 权重见包内 NNUE-License.md） | `Pikafish-2026-09-06`，`Pikafish.2026-09-06.7z`（universal 构建，含 `pikafish.nnue`） | UCI，`MultiPV 3` + `UCI_ShowWDL`；着法转成与 `notation.mjs` 一致的中文记谱（如 炮二平五） |
| 国际象棋 | [Stockfish](https://github.com/official-stockfish/Stockfish) | GPL-3.0 | `sf_19`，`stockfish-{windows,linux}-x86-64-universal`（运行时自选 AVX2 等指令集） | UCI，`MultiPV 3` + `UCI_ShowWDL`；UCI 着法（e2e4） |
| 五子棋 | [Rapfi](https://github.com/dhbloo/rapfi) | GPL-3.0 | `250615`，`Rapfi-engine.7z`（官方包内含 [rapfi-networks](https://github.com/dhbloo/rapfi-networks) 的 mix9svq 权重与 config.toml）；先试 AVX2 版，起不来改用 SSE 版 | piskvork / Gomocup 协议，`YXBOARD` + `YXNBEST 3` 取前三，规则为无禁手（freestyle，与棋盘项目一致）；坐标如 H8 |
| 围棋 | [KataGo](https://github.com/lightvector/KataGo) | 代码 MIT；网络权重为 [KataGo 网络许可证](https://katagotraining.org/network_license/) | `v1.18.1`（最近一个带 CPU / Eigen 构建的版本），`eigenavx2` 版起不来时改用 `eigen` 版；网络 `kata1-b15c192-s1672170752-d466197061`（[katagotraining.org](https://katagotraining.org/networks/)） | analysis 引擎 JSON，`reportAnalysisWinratesAs = SIDETOMOVE`；坐标如 D4 |

解压 7z：Windows 用系统自带的 `tar.exe`（bsdtar / libarchive）；其他平台需要 PATH 上有 `bsdtar` 或 7-Zip（`7zz` / `7z`）。分析时长由设置项 `boardsHintMs`（默认 1000 毫秒，100–10000）决定。

## 更新日志

按版本从新到旧整理。最新改动见 [CHANGELOG.md](./CHANGELOG.md)；0.5.0 的中文全文保留在 [docs/release/CHANGELOG-0.5.0.md](./docs/release/CHANGELOG-0.5.0.md)。

### 0.5.8（2026-12-23）

- 自更新改为可回滚：安装前校验更新包，失败或半装时恢复上一份可用副本，避免宿主因缺少 `package.json` 无法启动。
- 更新前为 profile 的 `cordis.patch.yml` 等 YAML 留下带时间戳的备份；写后若无法解析或原有条目被清空则自动恢复。
- 「通用 › 插件更新」可关闭启动时自动检查更新；设置页「检查更新」仍可手动检查。

### 0.5.7（2026-12-18）

- 席位与通道统一配置，选择项显示模型和预设名称；修改席位路由会同步通道，读取机器人列表不修改旧的群聊预设。
- 设置页和 `/bind` 支持保留目标会话的不同预设或空预设，主动发送按手动绑定的会话预设匹配。
- 新增实验性联机棋桌和牌桌，支持浏览器入座、准备、暗牌隔离及合并桌内聊天；公网入口需自行配置。
- 聊天室按成员中最小已知上下文窗口的 90% 规划压缩，设置页增加名单控件和本机路径选择。
- 真实模型对话、外部通道收发、联机公网与原生交互界面尚未验证。

### 0.5.6（2026-12-17）

- 增加 DSH `0.3.0-rc.3` / `0.3.0-rc.4` 精确版本兼容，通过官方宿主门控、会话、预设上下文、工具发现及隔离 Web 加载验证；工具查询仍遵守当前会话的禁用限制。
- 修正工作组件成熟度标签；QQ 私聊预设和会话绑定使用下拉框，重启后保留会话已保存的预设。
- 天气网络失败时直连重试，保留取消操作；ComfyUI 增加通用显存评估说明，清理个人默认值与固定硬件快照。

### 0.5.5（2026-12-15）

- 兼容声明增加精确版本 DSH `0.3.0-rc.2`；通过官方宿主门控、隔离 Web 加载及会话、工具和通道回复验证，不扩大到未验证的后续版本。
- 修复 DSH 0.3 通道回复结束时读取已移除的 `Session.events` 导致宿主退出：改用异步 `readEvents()`，同步更新退出时的回复恢复，并记录异步终结错误，兼容旧版事件读取方式。
- Telegram / QQ 的「消息携带用户 ID」开关改为仅影响私聊；群聊始终保留身份前缀，避免无法区分发言人。
- 修复工具查询遇到“网页、浏览器、桌面”等关键词时直接加入整组工具的问题：自然语言需求交给模型筛选，默认最多返回 3 个；精确服务组名仍可展开整组，筛选失败时才使用有限的关键词兜底。
- Telegram 收发支持多图相册（实验性）：入站相册合成一条会话消息，出站多图按每组最多 10 张发送；真实通道收发待验证。
- UNO 工具结果增加明确牌名，区分普通数字牌 `b-2` 与罚摸牌 `b-draw_2`，避免模型把数字 2 说成 +2；规则结算与存档编码保持兼容。
- 修复 DSH 0.3 启用牌类等功能后 `find_tools` 返回空目录：适配新的会话级 `getAll(scope)` 工具注册表及执行宿主的定义来源，保留旧版读取方式与当前会话的工具限制。
- 适配 DSH 0.3 的模型切换提示生成顺序：在 Agent 初始化完成后安装会话级拦截，阻止所选预设的新提示写入记录，并保留历史请求过滤；覆盖已打开会话及后续创建的会话。
- 默认在 DeepSeek 模型菜单补上实验性的「Off（关闭思考）」：仅宿主隐藏该选项且模型声明支持时显示，点击后通过宿主接口设置当前会话，保留其他推理强度选项；加载插件不改变当前选择。
- 按版本列出 DSH 兼容声明、发布状态与验证范围。
- 新增 DSH 0.3.0-rc.1 默认 JSONL 环境兼容，保留精确的 0.2.2-rc.5 声明。
- 物理撤回及自动回撤前核对宿主存储位置；SQLite 或定位不一致时拒绝修改记录。

### 0.5.4（正式版，2026-12-13）

- 新增「通用 → 预设上下文」：多选 Agent 预设，独立配置工作目录、模型切换提示过滤及无工具模式。列表留空不启用对应过滤规则，个人预设选择只保存在本机。
- 修复最终组装阶段重新注入工作目录、历史模型切换提示进入请求，以及切换预设后旧规则残留；保留用户正文与未被过滤的上下文。
- 通道允许非所有者查找工具；查找和钉选声明不授予执行权限，实际工具调用仍经过授权闸门。

### 0.5.3

- 移除包内个人身份、预设例外和本机路径，跨会话记忆与群共享默认关闭。

### 0.5.2（整改候选，未单独发布）

- 将已完整打包的 QQ 源包移到开发依赖，避免生产安装间接带入旧版 DSH 宿主包。
- 补充网络、凭据、权限与数据保留的机器可读披露，详见 [隐私说明](./PRIVACY.md)。
- CI 与发布前安装真实 tarball，检查完整生产依赖树和入口加载；更新验证记录。

### 0.5.1（正式版，2026-12-04）

- 会话撤回：物理删除目标回合及之后的记录，不生成撤回占位或此次操作的备份；恢复同一会话并重建前端缓存，修复长会话撤回后输入框不可用。
- 工具查找：修复工具筛选后的 `deferLoading` 异常，改进工具归属与场景筛选。
- QQ：新增「使用系统代理」开关，默认直连；修复图片类型识别，以及取消并发图片上传时的宿主崩溃。
- 其他：更新工具发现、Telegram 文件预览、视频分段与下载，以及 Git 更新时对已安装宿主依赖的保留逻辑。
- 验证：273 项相关测试、串行全量检查和安装包校验通过；包含 60 轮对话后撤回并继续发送的回归测试。正式包通过 GitHub Actions 校验后发布到 npm `latest`。

### 0.5.0（正式版，2026-11-26）

- 发布：0.4.4 候选没有单独上 npm，内容并入这一版。推送 tag `v0.5.0` 后由 GitHub Actions 发布到 npm `latest`，并上传同一次编译的桌面经纪人。
- 安装：发布包去掉 `scripts`。`npm install dsh-work-components@0.5.0 --ignore-scripts` 不依赖包内的 `prepare`。
- 设置页：底部「保存」不再铺黑色横幅，底色透明，按钮居中。
- 其余打包、桌面经纪人、更新校验、宿主声明和功能范围见 0.4.4 候选说明。真实宿主、浏览器和 UIA 没有在这一版运行。

### 0.4.4（候选，未单独发布）

- 打包：发布 tarball 去掉 `scripts`，不再带悬空的 `prepare`；桌面目录不再使用宽 glob；经纪人 exe 不进包。严格市场体积预算是 50 MiB 再留 5 MiB。
- 桌面控制：只有用户点击「下载安装」才下载。固定 HTTPS、SHA-256 与 SHA-512，校验失败不替换已有程序。正式资源在 `v0.5.0`，不是 `v0.4.4`。
- 更新：npm 更新先核对 `dist.integrity`（SHA-512）、包名和版本，通过后才调用 `dsh plugin add`。失败不写 profile。uv 改为钉死具体 tag 并核对上游 `.sha256`。
- 兼容：`engines.dsh` 与可选 peer 只声明 `@deepseek-ai/dsh@0.2.2-rc.5`。官方门控不把 `optional` 当豁免，因此这不是「全部 0.2.x 已验证」。`0.2.1-rc.5` 不再在声明里。
- 功能集合还包括当前工作区里尚未单独发布的通道与跨会话记忆、DeepSeek 会话采样、长视频分段。细节见上面两份更新日志。真实宿主、浏览器和 UIA 没有在本轮运行。

### 0.4.4-beta.1（预览版，2026-11-16）

- 发布：本预览以 npm `beta` 标签发布，不移动 `latest`。
- 新增：「通道 › QQ」、Telegram / QQ 主动发送、跨会话记忆、Google 工具查找、表情包、陪伴压缩指令。
- 修复：Gemini / Vertex 工具 schema 净化，QQ 通道元数据 / harness 与检查脚本问题，以及 yt-dlp 安装平台标记等。
- 说明：本预览包含 0.4.3 之后已合入 main 的改动，以及与通道和工具查找相关的待发布整理。Minecraft / 文明 VI / 视觉在本机上的后续实现未纳入本预览。

### 0.4.3（2026-10-16）

- 修复：Gmail 组件移除旧版邮件中转模式（地址和密码留空时沿用本机已保存的邮箱）；现在必须在设置中填写 Gmail 地址和应用专用密码。之前靠留空沿用的用户，组件会提示「请填写 Gmail 地址和应用专用密码」。
- 说明：0.4.2 已打 git 标签但从未发布到 npm，其改动并入本版本；请直接升级到 0.4.3。

### 0.4.2（未发布，2026-10-16）

- 仅有 git 标签，未发布到 npm；改动见 0.4.3。

### 0.4.1（2026-10-16）

- 修复：「cursor-agent 路径」不再有内置默认值；留空时自动在 PATH 和常见安装位置查找，找不到时提示「未找到 cursor-agent」。
- 修改：设置页示例改为通用占位（如「例：123456789」「例：D:\projects\my-app」）。
- 修改：package.json 的简介改为英文；README 中的 Node 版本要求与 engines 一致（`^22.19 || >=24`）。

### 0.4.0（2026-10-14）

- 新增：正式版，包含 0.4.0-beta.1 与 0.4.0-beta.2 的全部功能：「游戏」分组的牌类（5 种牌类游戏）与棋类（4 种棋）组件，「多模态」分组的「GPT Image 2 生图」，「通用」分组的「网关核验」。
- 修改：「通道 › Telegram」同时接入多个机器人仍为实验性，未验证，不建议使用。
- 修改：需要 Node.js `^22.19 || >=24`。

### 0.4.0-beta.2（预览版，2026-10-14）

- 新增：在「游戏」分组中新增牌类组件，在设置页下载 RLCard 后可玩 5 种牌类游戏（二十一点、勒杜克扑克、限注德州扑克、UNO、斗地主）。启用后可在聊天中让 AI 开局并对打，进度自动存档，Telegram 中以图片显示牌桌。
- 修改（实验性，未验证，不建议使用）：「通道 › Telegram」初步支持同时接入多个机器人，功能仍在开发中。
- 修复：设置页打开时偶发「无法连接插件宿主接口」的问题。

### 0.4.0-beta.1（预览版，2026-10-14）

- 新增：在「游戏」分组中新增棋类组件，支持中国象棋、国际象棋、五子棋、围棋 4 种棋。启用后可在聊天中与 AI 对弈；可另行下载辅助引擎（Pikafish、Stockfish、Rapfi、KataGo），AI 走棋前会参考候选着法与胜率。
- 新增：在「多模态」分组中新增「GPT Image 2 生图」，填入 API Key 后可在对话中让 AI 文生图或编辑图片，图片保存在插件数据目录。
- 新增：在「通用」分组中新增「网关核验」，在聊天输入栏打开「核验」后，逐轮检查中转网关的回包模型、流式、Token 计数、中文完整性与缓存，结果显示在回复下方。
- 修改：需要 Node.js `^22.19 || >=24`；预览版在 npm 上以 `beta` 标签发布，不影响正式版。
- 修复：地图、桌面控制停靠窗口恢复与通知重复显示等问题。

### 0.3.4（2026-10-12）

- 修改：「笔记」列表的标签改为两行显示，更易阅读。
- 修复：天气不可用时，日历卡片不再显示空的天气信息。

### 0.3.3（2026-10-12）

- 新增：在「通用」分组中新增「笔记」，启用后 AI 可把任务中总结的要点按「类型 › 类别 › 笔记」保存，之后检索复用，也可在设置页查看和编辑。
- 新增：在「工作组件」分组中新增 Gmail 组件。
- 新增：「通道 › Telegram」支持群聊，并只允许所有者使用会改动电脑的工具。
- 修改：桌面控制窗口支持停靠；通知可右键关闭；检查更新更可靠。

### 0.3.2（2026-10-10）

- 新增：日历显示天气图标与更长的预报，发到 Telegram 时另附一条月历；桌面控制点击、滚动时显示光标与按键动画。
- 修改：「游戏」分组（Minecraft / 文明 VI / 视觉）标为实验性。

### 0.3.1（2026-10-10）

- 新增：在「多模态」分组中新增「地图」（高德地点检索、路线规划、天气与静态地图，路线可发到手机）和「日历」（农历、节气、法定节假日、日程与天气）。
- 修改：启动时即显示连接与更新检查的进度提示；每次启动都会检查更新。

### 0.3.0（2026-10-10）

- 新增：在「通用」分组中新增「桌面控制」，AI 可按控件操作本机窗口，进行输入、点击、滚动和截图。
- 新增：「通道 › Telegram」并入工作组件，可在设置页直接配置。
- 新增：「游戏」分组内置 GameBot（Minecraft、文明 VI、视觉）。
- 新增：组件安装可取消，并显示实时进度；设置页支持通知堆叠与自动检查更新。
- 修改：设置页文字与安装日志跟随浅色 / 深色主题。
- 修复：安装本地组件时偶发失败的问题。

### 0.2.2（2026-10-05）

- 修复：部分环境下启动崩溃；收起右侧栏时样式异常。

### 0.2.1（2026-10-03）

- 新增：首个公开版本。设置页「工作组件」分组可一键安装并启用 Office、Blender、Unity、Figma、Photoshop、Chrome、Godot、Windows、Notion、Cloudflare、GitHub、ComfyUI、FFmpeg、Obsidian 等组件，供 AI 在会话中调用。
- 新增：「会话控制」（实验性，默认关闭）；支持添加本地组件。
- 修复：设置页空白。

### Privacy defaults (0.5.3)

Owner identity and shared persona lists are empty by default. Cross-session memory and group sharing require explicit opt-in. Optional `cwdOptOutPresets` and `toolFreePresets` accept comma/space-separated preset IDs and default to empty. Existing saved settings remain user-controlled.
