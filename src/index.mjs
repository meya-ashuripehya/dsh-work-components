import { loadBindings as loadChannelBindings } from './channels/cross-session-memory.mjs'
import { handleDownloadProxy, handlePathPick } from './settings/path-pick.mjs'
import { createOnlineFeature } from './online/server.mjs'
import { bindTableChat, deliverSessionChat, publishAiChat } from './online/chat.mjs'
/**
 * dsh-workbench — 工作组件插件的宿主半边。
 *
 *  1. 工作组件：Office / Blender / Unity / Figma / Photoshop / Chrome / Godot 等控制其他工作软件的 MCP 服务器，统一以
 *     dsh-mcp-client 子插件挂载（定义与运行时见 ./components.mjs），开关和路径在「工作组件」设置页里，改动后立即重挂。
 *     组件（和 uv、Node.js）可以在设置页一键下载安装到插件数据目录的 tools/（见 ./tools.mjs toolsDir）。
 *     已启动的组件在 /components 请求时按需探测「已连接」（对应程序在运行且 MCP 够得着它，见 ./connect.mjs）。
 *  2. 设置：用 ctx.settings 注册 `dsh-workbench` 命名空间；没有 settings 服务时读写数据目录里的
 *     settings.json（$DSH_HOME/data/dsh-work-components，见 ./tools.mjs dataDir；与组合 config 合并），
 *     避免 Desktop 无设置服务时开关（含会话控制）重启丢失。GET /settings 返回的密钥一律打码，
 *     并经 webServer 暴露 /dsh-workbench/api/settings、/dsh-workbench/api/components、
 *     POST /dsh-workbench/api/components/<id>/install|uninstall|cancel（cancel：取消进行中 / 排队中的下载并删除该组件的工具文件）
 *     （id：uv / node / office / blender / unity / figma / photoshop / chrome / godot），
 *     POST /dsh-workbench/api/components/godot/addon { project }（把同版本的 Godot AI 插件装进 Godot 项目），
 *     GET/POST /dsh-workbench/api/update/check|apply|ignore|status（自更新检测与应用；状态在数据目录 update-state.json），
 *     以及 /dsh-workbench/assets/*（插件 assets/ 下的静态文件；不要放入第三方界面截图或标志）。
 *  3a. 网关核验（通用）：聊天输入栏「核验」开关（按会话保存）；开启后每回合的模型调用经 llm/stream 只读采集，
 *     用设置页下载到 <数据目录>/tools/llm-gateway-bench 的 llm-gateway-bench（未下载时不显示开关，下载后无需重启）判定回包模型、流式真实性、Token 计数、中文完整性、缓存，
 *     结果在 /dsh-workbench/api/trust/*，客户端在「用量」右侧显示。
 *  3. 会话控制（通用）：撤回 / 重试（按回合就地截断多帧 zstd，保留连续 seq，并清投影缓存）、熔断（取消；自动熔断再截掉失败尾轮）、按会话的 temperature / top_p（只注入 DeepSeek 官方普通对话）；API 在 /dsh-workbench/api/session/*。
 *  4. 多模态图片：`mm_send_image`（本地文件 → attachments.saveImage → Host attachmentId）。model 侧 render 只发 text+image（DeepSeek Messages 拒 type:'mm'）；MmCard 数据走 presentationMeta.mm，客户端用 meta / image fallback。
 *     本地文件：`mm_send_file` 走同一套 MmCard。图片复用 kind:image，视频为 kind:video，其余为 kind:document。PDF、Markdown、Word、Excel、PowerPoint 抽出正文放进卡片。模型只看到文字；Telegram 仍按文档发送。群聊里只有授权用户能调用。
 *     地图工具（默认关闭）：设置页保存高德 Key 后注册 geo_resolve / place_search / place_detail / route / weather / map_card。
 *     route 在页面上发出可点击的路线图，打开高德导航页；另返回可在手机打开的分享链接（iOS 与 Android）与 amapuri 深链（Android、HarmonyOS）。
 *     可将分享链接通过 Telegram 或复制交给手机，不写入高德账号收藏夹。
 *     map_card 为 kind:place：页面预览可打开高德标点，Telegram 改发原生命置（WGS-84）。
 *     日历（默认开启）：calendar_show / calendar_event_save / calendar_event_delete。阴阳历与法定节假日离线计算，
 *     日程写在数据目录 calendar/events.json。天气预报走 Open-Meteo，只认设置里的城市名，未填写时不请求。
 *     笔记（默认关闭）：note_browse / note_search / note_get / note_save / note_delete / note_category_save /
 *     note_category_delete。三级结构（类型 › 类别 › 笔记），写在数据目录 notes/notes.json；只经工具召回，不注入提示。
 *     棋类（默认关闭）：board_open / board_look / board_play / board_close / board_reset / board_hint。棋盘项目克隆在数据目录 boards/，
 *     辅助引擎（Pikafish / Stockfish / Rapfi / KataGo）在设置页按需下载到 boards/assist/，作为独立进程运行，装了才在 board_* 结果里附 hints。
 *     存档按房间或会话写在 boards/saves/by-key/。中转站里按座位开局：所有者邀请，人类回复「入座」；AI 只能走自己这一方。
 *     预览在 /dsh-workbench/boards/play。非房间会话仍是一名人类对一名 AI。用户名留空时按 user。
 *     牌类（默认关闭）：card_open / card_look / card_play / card_close / card_reset。
 *     可打二十一点、勒杜克、限注德州、UNO 和斗地主。规则源按需下载到数据目录 cards/，不随包分发；
 *     存档按游戏和房间、桌面会话或 Telegram 聊天分开，在 cards/saves/。
 *     中转站牌局按座位开局（二十一点除外），暗牌不进群、不进别人的上下文；Telegram 手牌经接收机器人私聊发送。
 *     预览在 /dsh-workbench/cards/play，房间会话另有停靠窗「牌桌」页。对手暗牌在公开前不会出现在工具结果或图片里。
 *     图片字节直接 saveImage，不读环境变量、不落地图文件。
     *     「多模态 › 视频理解」（默认开启）：除视频外，会话工具 describe_image（本机图片绝对路径 → Gemini → 文字）；聊天室图片描述在识图成员失败后也会走同一 Gemini 路由（密钥与转写相同）。
     *     GPT Image 2 生图（默认关闭）：设置页保存 API Key 后注册 image_generate / image_edit（OpenAI 兼容 Images API），
 *     图片写入数据目录 images/<日期>/；「测试连接」只请求 GET {base}/models。两个工具不在 Telegram OPEN_TOOLS，仅授权用户可用。
 *     余额查询（通用，默认关闭）：各服务商在卡片中单独保存密钥（不复用 DSH 聊天服务商的密钥），只请求官方查询接口，
 *     结果缓存约 60 秒，可定时自动刷新；接口在 /dsh-workbench/api/balance/*。可选 balance_query 工具不在 Telegram OPEN_TOOLS，仅授权用户可用。
     *     聊天室（默认关闭）：席位池由「席位管理」维护（DSH 服务商 + 模型 + 可选预设人设）；每个房间保存有序席位 id。记录只追加写在数据目录 chatroom/rooms/；
 *     调用经 DSH 服务商层 ctx.llm.stream，本插件不保存密钥；服务商在 DSH「设置 › 模型」中添加。
 *     进行中的棋局或牌局按座位轮流，不占用讨论回合。连续 AI 步数达到 chatroomGameAiStreak 时暂停，所有者回复「继续」或「停止」（不进入 AI 可见记录）。
 *     核心在 ./chatroom/（不依赖界面，第二阶段 Telegram 群桥复用），接口 /dsh-workbench/api/chatroom/*。房间停靠窗有「记录」和「牌桌」。
 *     设置项 mapBypassProxy（默认开启）让高德请求直连，不使用系统代理。
 *
 * 前端设置页与工具卡片在 lib/client.js。
 */
import z from 'schemastery'
import { defineTool } from '@dsh/define-tool'
import { COMPONENTS, componentById, createComponentManager, contributeInfo, localComponentsDir, CONTRIBUTE_COMPARE_URL } from './components.mjs'
import { installExitHook as installGamebotExitHook, stopBody as stopGamebotBody } from './components/gamebot/process.mjs'
import { gamebotSchemaShape, legacyConfigCandidates, legacyImportPatch } from './components/gamebot/fields.mjs'
import { dataDir, dirSize, killProcessesUnder, managedPaths, migrateLegacyState, pluginRoot, settingsFilePath, toolsDir } from './tools.mjs'
import { checkForUpdate, getUpdateJob, ignoreVersion, startApplyUpdate } from './updater.mjs'
import { mountSessionControls, handleSessionApi } from './session-controls/index.mjs'
import { roomConflictMessage } from './channels/telegram/group-conflict.mjs'
import { createTelegramChannel, telegramSchemaShape, TELEGRAM_BOTS_KEY } from './channels/telegram/index.mjs'
import { createQQChannel, qqSchemaShape } from './channels/qq/index.mjs'
import { accountRouteOf as qqAccountRouteOf } from './channels/qq/accounts.mjs'
import { accountRouteOf as tgAccountRouteOf, aliasPatchFromBots, migrateTelegramBots, resolveChannelAccounts, syncAliasesIntoBots } from './channels/telegram/accounts.mjs'
import { classifyPreview, loadLocalFile, mmFileBlock, registerFilePreview, streamFilePreview, textPreview } from './channels/telegram/files.mjs'
import { extractContentPreview } from './channels/telegram/office-preview.mjs'
import { createMapFeature } from './map/index.mjs'
import { createGptImageFeature, handleGptImageApi } from './gpt-image/index.mjs'
import { createVideoFeature, handleVideoApi, migrateVideoKeys, createYtdlpInstaller, ytdlpCandidates, resolveVideoKey } from './video/index.mjs'
import { createYtdlp } from './chatroom/ytdlp.mjs'
import { createBrowserVideo } from './video/browser-video.mjs'
import { createDouyin } from './video/douyin.mjs'
import { balanceSchemaShape, createBalanceFeature, handleBalanceApi } from './balance/index.mjs'
import { handleCalendarApi } from './calendar/api.mjs'
import { createCalendarFeature } from './calendar/index.mjs'
import { handleNotesApi } from './notes/api.mjs'
import { createNotesFeature } from './notes/index.mjs'
import { createPreCompactionHistoryFeature, createCompanionCompactionFeature, companionStatusBadge } from './session-history/index.mjs'
import { trackPluginTools } from './google-tool-cap/ownership.mjs'
import { createGoogleToolCapFeature, GOOGLE_TOOL_CAP_KEYS } from './google-tool-cap/index.mjs'
import { labelsFromRegistration } from './google-tool-cap/groups.mjs'
import { createGoogleSchemaGuard } from './google-schema/wrap.mjs'
import { withHiddenFeatureDefaults } from './feature-policy.mjs'
import { createStickersFeature, handleStickersApi } from './stickers/index.mjs'
import { createCrossSessionFeature } from './channels/cross-session-feature.mjs'
import { createProactiveSendFeature } from './channels/proactive-send.mjs'
import { createImmersiveFeature } from './immersive/index.mjs'
import { listChannelBindings, listSessionChoices, rebindChannelConversation } from './channels/session-binding.mjs'
import { handleBoardsApi, handleBoardsPage } from './boards/api.mjs'
import { createBoardsFeature } from './boards/index.mjs'
import { createGamebotMembersFeature } from './components/gamebot/members-tools.mjs'
import { createMinecraftRoomBinding, roomSyncWanted, ROOM_KEY as MC_ROOM_KEY } from './components/gamebot/room-bind.mjs'
import { createMcPresenceResolver, setBoundRoomSeatIds } from './components/gamebot/members.mjs'
import { createMcControlHost } from './components/gamebot/mc-host.mjs'
import { profileChoices } from './components/gamebot/mc-profile.mjs'
import { ProfileError } from './profiles/errors.mjs'
import { ensureProfilesStore, listProfiles, materializeProfile } from './profiles/store.mjs'
import { handleCardsApi, handleCardsPage } from './cards/api.mjs'
import { createCardsFeature } from './cards/index.mjs'
import { createDshCatalog, llmCatalogPayload, reasoningEfforts } from './dsh-catalog.mjs'
import { createGatewayTrust } from './gateway-trust/index.mjs'
import { chatroomSchemaShape, createChatroomFeature, migrateLegacyChatroom, normalizeSeats, LEGACY_CHATROOM_KEYS, CHATROOM_SEATS_KEY } from './chatroom/index.mjs'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { imageSize } from 'image-size'
import { SECRET_MASK, maskSecretFields } from './settings-mask.mjs'

export { SECRET_MASK }

export { COMPONENTS, componentById, createComponentManager, contributeInfo, localComponentsDir, CONTRIBUTE_COMPARE_URL, dataDir, dirSize, killProcessesUnder, managedPaths, settingsFilePath, toolsDir }

export const name = 'dsh-workbench'
// schedule: Host ScheduleService（create 非 Remote，须 inject 才能拿到带 create 的宿主实例；否则心跳 arm 会静默失败）
export const inject = ['tools', 'agents', 'sessions', 'sessionController', 'schedule']

const NAMESPACE = 'dsh-workbench'
const API_PREFIX = '/dsh-workbench/api'
const ASSETS_PREFIX = '/dsh-workbench/assets'
// 设置页 POST /settings 回传完整设置（席位、GameBot 字段等，已超过 16 KB），上限放宽到 1 MiB。
const BODY_LIMIT = 1024 * 1024

// File used when ctx.settings is absent (Desktop profiles often lack the settings service): settingsFilePath() in ./tools.mjs.

function loadFileSettings() {
  try {
    // 容忍 BOM：外部工具（如 PowerShell Set-Content -Encoding UTF8）写入的文件会带 U+FEFF，
    // 直接 JSON.parse 会失败并被当成"没有配置"，随后被默认值覆盖，等于悄悄清空用户设置。
    const text = readFileSync(settingsFilePath(), 'utf8').replace(/^\uFEFF/, '')
    const raw = JSON.parse(text)
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null
  } catch {
    return null
  }
}

/** 覆盖写设置前，把旧文件另存一份（带时间戳），最多保留 SETTINGS_BACKUP_KEEP 份。 */
const SETTINGS_BACKUP_KEEP = 10

async function backupSettingsFile(file, reason = '') {
  let previous
  try {
    previous = await readFile(file, 'utf8')
  } catch {
    return null // 文件不存在：没有可备份的东西
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const suffix = reason ? `-${reason}` : ''
  const target = `${file}.bak-${stamp}${suffix}`
  try {
    await writeFile(target, previous, 'utf8')
  } catch {
    return null
  }
  // 只清理我们自己生成的 `.bak-<时间戳>` 备份，不动用户手工放的其他备份。
  try {
    const dir = dirname(file)
    const prefix = `${basename(file)}.bak-`
    const owned = (await readdir(dir))
      .filter((name) => name.startsWith(prefix) && /\d{4}-\d{2}-\d{2}T/.test(name))
      .sort()
    for (const name of owned.slice(0, Math.max(0, owned.length - SETTINGS_BACKUP_KEEP))) {
      await rm(join(dir, name), { force: true })
    }
  } catch {
    /* 清理失败不影响写入 */
  }
  return target
}

async function saveFileSettings(value) {
  const file = settingsFilePath()
  await mkdir(dirname(file), { recursive: true })
  const text = JSON.stringify(value ?? {}, null, 2) + '\n'
  // 内容没变就不写，也不产生备份。
  let unchanged = false
  try {
    unchanged = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '') === text
  } catch {
    unchanged = false
  }
  if (unchanged) return file
  const backup = await backupSettingsFile(file, 'auto')
  if (backup) console.info(`[dsh-workbench] 设置已备份：${backup}`)
  await writeFile(file, text, 'utf8')
  return file
}

const ASSET_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}

export const SettingsSchema = z.object({
  uvPath: z.string().default('').description('uv 可执行文件（uvx 取同目录）。插件 tools/uv 里已下载 uv 时优先用它；否则用这里的路径，留空时查找 WinGet 安装的 uv，再退回 PATH。'),
  proxy: z.string().default('').description('下载安装工具时使用的 HTTP 代理，例如 http://127.0.0.1:7890；留空时使用环境变量 HTTPS_PROXY / HTTP_PROXY。'),
  officeEnabled: z.boolean().default(false).description('启动 OfficeMCP（仅 Windows，COM 控制 Word / Excel / PowerPoint）。'),
  officeRepo: z.string().default('').description('OfficeMCP 仓库目录。插件已下载安装 OfficeMCP（tools/officemcp）时优先用它；否则用这里的目录，留空时用插件目录旁边的 officemcp。'),
  officeFolder: z.string().default('').description('OfficeMCP 的工作根目录；留空时用它自己的默认值 D:\\@OfficeMCP（没有 D 盘时用 文档\\OfficeMCP）。'),
  blenderEnabled: z.boolean().default(false).description('启动 Blender MCP。'),
  blenderPackage: z.string().default('mcp-for-blender').description('Blender MCP 的 pip 包名（入口命令同名），「下载安装」时安装到 tools/blender。'),
  unityEnabled: z.boolean().default(false).description('启动 Unity MCP。'),
  unityPackage: z.string().default('mcpforunityserver').description('Unity MCP 的 pip 包名（入口命令 mcp-for-unity），「下载安装」时安装到 tools/unity。'),
  figmaEnabled: z.boolean().default(false).description('启动 Figma MCP（需要 Figma 桌面版）。'),
  figmaMode: z.union(['console', 'official']).default('console')
    .description('console：figma-console-mcp（经 Desktop Bridge 插件读写画布）；official：连接官方 Figma 桌面版 MCP（需付费计划的 Dev / Full 席位）。'),
  figmaToken: z.string().role('secret').default('').description('Figma 个人访问令牌（figd_ 开头），console 模式下作为 FIGMA_ACCESS_TOKEN 传给服务器，REST 类工具要用。'),
  figmaOfficialUrl: z.string().default('http://127.0.0.1:3845/mcp').description('官方 Figma 桌面版 MCP 地址（streamable HTTP）。'),
  figmaPackage: z.string().default('figma-console-mcp').description('Figma MCP 的 npm 包（可带版本），「下载安装」时安装到 tools/figma。'),
  aftereffectsEnabled: z.boolean().default(false).description('启用 After Effects MCP；Windows / AE 26.0 已验证。'),
  aftereffectsPackage: z.string().default('ae-mcp-pro@1.0.0').description('已验证的 MCP 包；修改后需重新安装。'),
  aftereffectsAePath: z.string().default('').description('AfterFX.exe 或 Support Files 路径；留空自动探测。'),
  aftereffectsTransport: z.union(['auto', 'panel', 'direct']).default('auto').description('自动优先面板，否则直连。自动状态检查不执行脚本；显式直连调用可能激活 AE。'),
  aftereffectsToolTimeoutMs: z.natural().min(10000).max(1800000).default(180000).description('工具超时，单位毫秒。'),
  photoshopEnabled: z.boolean().default(false).description('启动 Photoshop MCP（经 COM 控制本机 Photoshop）。'),
  photoshopPath: z.string().default('').description('Photoshop.exe 路径；留空时从注册表自动检测。'),
  photoshopPackage: z.string().default('@alisaitteke/photoshop-mcp').description('Photoshop MCP 的 npm 包（可带版本），「下载安装」时安装到 tools/photoshop。'),
  chromeEnabled: z.boolean().default(false).description('启动 Chrome DevTools MCP（控制本机 Google Chrome）。'),
  chromeConnect: z.union(['launch', 'autoConnect', 'browserUrl']).default('launch')
    .description('launch：用独立配置目录启动一个 Chrome（默认 %USERPROFILE%\\.cache\\chrome-devtools-mcp，用到时自动创建）；autoConnect：连接正在运行的 Chrome（144+，在 chrome://inspect/#remote-debugging 打开远程调试；第一次用工具时 Chrome 弹「允许调试」确认框）；browserUrl：连接 --remote-debugging-port 调试端口（需非默认 user-data-dir；inspect 开关开的端口没有 /json/version，请用 autoConnect）。'),
  chromeBrowserUrl: z.string().default('http://127.0.0.1:9222').description('browserUrl 模式下 Chrome 的调试地址（需 chrome --remote-debugging-port=9222 --user-data-dir=<非默认目录>）。'),
  chromeChannel: z.union(['stable', 'beta', 'dev', 'canary']).default('stable').description('launch / autoConnect 时使用的 Chrome 渠道。'),
  chromeHeadless: z.boolean().default(false).description('launch 模式下无头运行（不显示窗口）。'),
  chromeUserDataDir: z.string().default('').description('launch 模式下的配置目录；留空时用 chrome-devtools-mcp 自己的专用目录（登录状态会保留，不动你平时的 Chrome 配置）。'),
  chromeToolset: z.union(['standard', 'full', 'slim']).default('standard').description('standard：默认工具；full：再加内存分析、坐标点击、扩展与 PWA 等；slim：只留导航 / 执行脚本 / 截图 3 个。'),
  chromePackage: z.string().default('chrome-devtools-mcp').description('Chrome MCP 的 npm 包（可带版本），「下载安装」时安装到 tools/chrome。'),
  godotEnabled: z.boolean().default(false).description('启动 Godot MCP（godot-ai attach，经 Godot 编辑器里的 Godot AI 插件控制编辑器，需要 Godot 4.7+）。'),
  godotPackage: z.string().default('godot-ai').description('Godot MCP 的 pip 包（可带版本，如 godot-ai==4.2.3），「下载安装」时安装到 tools/godot 并固定版本；Godot 项目里的插件必须是同一版本。'),
  godotHttpPort: z.natural().min(1).max(65535).default(8000).description('godot-ai 共享后端的 HTTP 端口（attach --port），要和 Godot 编辑器设置 godot_ai/http_port 一致。'),
  godotWsPort: z.natural().min(1).max(65535).default(9500).description('Godot 编辑器插件连接的 WebSocket 端口（attach --ws-port），要和编辑器设置 godot_ai/ws_port 一致。'),
  ffmpegEnabled: z.boolean().default(false).description('启动 FFmpeg / Kinocut MCP（本机媒体转换；需要本机已安装 ffmpeg）。'),
  ffmpegPackage: z.string().default('kinocut').description('FFmpeg 组件的 pip 包名（入口命令 kino），「下载安装」时安装到 tools/ffmpeg。'),
  ffmpegPath: z.string().default('').description('可选。本机 ffmpeg 可执行文件路径；留空时从 PATH 查找。'),
  deepslateEnabled: z.boolean().default(false).description('启动 DeepSlate MCP（把 Minecraft 结构文件渲染为 PNG；启动本机 deepslate-mcp 检出目录）。'),
  deepslatePath: z.string().default('').description('本机 deepslate-mcp 检出目录（绝对路径，需已执行 npm install 与 npm run build）。'),
  deepslateJarPath: z.string().default('').description('可选。本机 Minecraft client.jar 路径（DEEPSLATE_JAR_PATH）；留空时上游首次运行从 Mojang 下载。'),
  deepslateCacheDir: z.string().default('').description('可选。材质缓存目录（DEEPSLATE_CACHE_DIR）；留空用上游默认 ~/.cache/deepslate-mcp。'),
  obsidianEnabled: z.boolean().default(false).description('启动 Obsidian MCP（经 Local REST API 插件读写库）。'),
  obsidianPackage: z.string().default('obsidian-mcp-server').description('Obsidian MCP 的 npm 包（可带版本），「下载安装」时安装到 tools/obsidian。'),
  obsidianApiKey: z.string().role('secret').default('').description('Obsidian Local REST API 插件的 API 密钥（Bearer Token）。'),
  obsidianBaseUrl: z.string().default('http://127.0.0.1:27123').description('Local REST API 地址，默认 HTTP http://127.0.0.1:27123；HTTPS 可用 https://127.0.0.1:27124。'),
  obsidianEnableCommands: z.boolean().default(false).description('是否允许 MCP 执行 Obsidian 命令面板命令（OBSIDIAN_ENABLE_COMMANDS）。'),
  reaEnabled: z.boolean().default(false).description('启动 REA 逆向分析 MCP（rea-agents；静态分析 JS/Electron/.NET/网站/Android；原生二进制需本机 Ghidra/Hopper/IDA）。'),
  reaPackage: z.string().default('rea-agents@6.4.0').description('REA MCP 的 npm 包（可带版本），「下载安装」时安装到 tools/rea。'),
  reaGhidraInstallDir: z.string().default('').description('可选。本机 Ghidra 安装目录（GHIDRA_INSTALL_DIR）；留空则不启用 Ghidra。Windows 上 Ghidra 支持为实验性（只读）。'),
  reaJavaHome: z.string().default('').description('可选。Ghidra 所需的 64 位 JDK 21+ 目录（JAVA_HOME）；java/javac 已在 PATH 时可留空。'),
  reaProvider: z.string().default('').description('可选。原生分析引擎：ghidra / hopper / ida（REA_ANALYSIS_PROVIDER）；留空自动选择。'),
  cursorEnabled: z.boolean().default(false).description('启动 Cursor 委派 MCP（cursor-delegate-mcp，经 ACP 调用本机 cursor-agent）。'),
  cursorPackage: z.string().default('cursor-delegate-mcp').description('Cursor 委派 MCP 的 npm 包（可带版本），「下载安装」时安装到 tools/cursor。'),
  cursorAgentCommand: z.string().default('').description('cursor-agent 可执行文件路径（ACP_AGENT_COMMAND）。留空按 PATH 解析。'),
  cursorAgentArgs: z.string().default('').description('传给 cursor-agent 的启动参数（ACP_AGENT_ARGS）。留空用上游默认 acp。'),
  cursorTranscript: z.string().default('').description('可选。ACP 转录文件绝对路径（CURSOR_DELEGATE_TRANSCRIPT）。'),
  cursorHandshakeMs: z.string().default('').description('可选。ACP 握手超时毫秒（CURSOR_DELEGATE_HANDSHAKE_MS）。留空用上游默认。'),
  cursorHardCapMs: z.string().default('').description('单次委派硬上限毫秒（CURSOR_DELEGATE_HARD_CAP_MS）。留空用上游默认 3600000。'),
  cursorIdleMs: z.string().default('').description('无输出空闲超时毫秒（CURSOR_DELEGATE_IDLE_MS）。留空或 0 表示不启用。'),
  cursorLogSize: z.string().default('').description('ACP 日志保留条数（ACP_LOG_SIZE）。留空用上游默认。'),
  ghidraEnabled: z.boolean().default(false).description('启动 Ghidra 逆向 MCP（pyghidra-mcp，无头，不需要 Ghidra GUI 常开）。'),
  ghidraPackage: z.string().default('pyghidra-mcp').description('Ghidra MCP 的 PyPI 包名，「下载安装」时安装到 tools/ghidra。'),
  ghidraInstallDir: z.string().default('').description('Ghidra 根目录（GHIDRA_INSTALL_DIR，内含 support/analyzeHeadless）。留空读环境变量。'),
  ghidraProjectPath: z.string().default('').description('Ghidra 项目目录或 .gpr 文件（--project-path）。留空用上游默认。'),
  ghidraProjectName: z.string().default('').description('Ghidra 项目名（--project-name）。留空用上游默认 my_project。'),
  ghidraInputPaths: z.string().default('').description('启动时导入的二进制，多个用分号分隔。留空则用 import_binary 按需导入。'),
  ghidraWaitForAnalysis: z.string().default('').description('填 1 则等分析完成后再对外服务（--wait-for-analysis）。留空则后台分析。'),
  ilspyEnabled: z.boolean().default(false).description('启动 ILSpy MCP，把 .NET 程序集反编译成 C# / IL。无下载步骤，需本机已有 ILSpy.Mcp.exe。'),
  ilspyCommand: z.string().default('').description('ILSpy.Mcp.exe 绝对路径。留空用 %USERPROFILE%\\Tools\\ilspy-mcp\\ILSpy.Mcp.exe。'),
  godotProject: z.string().default('').description('Godot 项目目录（含 project.godot）；「安装插件到项目」把同版本插件装进它的 addons/godot_ai。'),

  windowsEnabled: z.boolean().default(false).description('启动 Windows-MCP（控制本机桌面：窗口、键鼠、截图、文件系统等；仅 Windows）。'),
  windowsMode: z.union(['stdio', 'http']).default('stdio')
    .description('stdio：由本插件拉起 windows-mcp（推荐）；http：连接已在运行的 Windows-MCP HTTP 服务（如计划任务 127.0.0.1:18765）。'),
  windowsUrl: z.string().default('http://127.0.0.1:18765/mcp').description('HTTP 模式下的 Windows-MCP 地址（streamable-http）。'),
  windowsPackage: z.string().default('windows-mcp').description('Windows-MCP 的 pip 包名（入口 windows-mcp），「下载安装」时安装到 tools/windows。'),
  desktopEnabled: z.boolean().default(false).description('启动桌面控制（按控件操作键鼠和截图；仅 Windows）。需先下载并校验经纪人，默认关闭。不含文件、注册表和 PowerShell。'),
  desktopDock: z.boolean().default(false).description('右侧停靠：开启后，本窗口以最小宽度停靠于屏幕右侧，当前操作的窗口自动铺满左侧。关闭后恢复各窗口原有位置。'),
  notionEnabled: z.boolean().default(false).description('启动官方 Notion MCP（经 mcp-remote OAuth 桥；首次连接会弹出授权页）。'),
  notionUrl: z.string().default('https://mcp.notion.com/mcp').description('Notion MCP 远程地址。'),
  notionPackage: z.string().default('mcp-remote').description('OAuth 桥接用的 npm 包（默认 mcp-remote），「下载安装」时安装到 tools/notion；也可复用 %USERPROFILE%\.dsh\mcp-remote。'),
  gmailEnabled: z.boolean().default(false).description('启动 Gmail（IMAP/SMTP）。需要填写地址和应用专用密码。申请应用专用密码：https://myaccount.google.com/apppasswords'),
  gmailAddress: z.string().default('').description('Gmail 地址（必填）。'),
  gmailAppPassword: z.string().role('secret').default('').description('应用专用密码（必填，16 位）。申请：https://myaccount.google.com/apppasswords'),
  gmailProxy: z.string().role('secret').default('').description('Gmail 专用代理（可选）。支持带用户名密码的 HTTP(S) CONNECT 代理，如 http://用户名:密码@主机:端口；留空时沿用环境变量 GMAIL_PROXY / HTTPS_PROXY / HTTP_PROXY / ALL_PROXY，填 direct 强制直连。'),
  cloudflareEnabled: z.boolean().default(false).description('启动官方 Cloudflare API MCP（经 mcp-remote OAuth 桥；scope=offline_access）。'),
  cloudflareUrl: z.string().default('https://mcp.cloudflare.com/mcp').description('Cloudflare API MCP 远程地址。'),
  cloudflarePackage: z.string().default('mcp-remote').description('OAuth 桥接用的 npm 包（默认 mcp-remote），「下载安装」时安装到 tools/cloudflare。'),
  'cloudflare-docsEnabled': z.boolean().default(false).description('启动 Cloudflare 文档 MCP（公开 HTTP，无需登录）。'),
  'cloudflare-docsUrl': z.string().default('https://docs.mcp.cloudflare.com/mcp').description('Cloudflare Docs MCP 远程地址。'),
  githubEnabled: z.boolean().default(false).description('启动官方 GitHub MCP（托管 streamable-http）。'),
  githubUrl: z.string().default('https://api.githubcopilot.com/mcp/').description('GitHub MCP 托管端点地址。'),
  githubToken: z.string().role('secret').default('').description('GitHub PAT（Bearer）。优先用本设置；留空时读环境变量 GITHUB_MCP_PAT。不要把 token 写进仓库。'),
  termalinEnabled: z.boolean().default(false).description('启动 Termalin MCP（SSH 客户端，会在服务器上执行命令；仅所有者可用）。'),
  termalinMode: z.union(['local', 'hosted']).default('local').description('local：本机 Termalin 应用自带的 termalin-mcp（stdio）；hosted：托管端点（API 密钥）。'),
  termalinCommand: z.string().default('').description('本机 termalin-mcp 可执行文件路径（见 Termalin「Settings → Security → Agent Access (MCP)」）；留空时自动探测。'),
  termalinUrl: z.string().default('https://termal.in/api/v1/mcp').description('Termalin 托管 MCP 端点（API 密钥模式）。OAuth 端点 https://termal.in/mcp 不支持。'),
  termalinApiKey: z.string().role('secret').default('').description('Termalin API 密钥（tk_live_…，Bearer）。只保存在本设置里，不会以明文返回。'),
  fusionEnabled: z.boolean().default(false).description('连接 Autodesk Fusion 内置的官方 MCP Server（本机 HTTP；仅所有者可用）。'),
  fusionUrl: z.string().default('http://127.0.0.1:27182/mcp').description('Fusion MCP Server 地址；端口以 Fusion 首选项中显示的为准。'),
  freecadEnabled: z.boolean().default(false).description('启动 FreeCAD MCP（社区 freecad-mcp，stdio；仅所有者可用）。'),
  freecadCommand: z.string().default('uvx freecad-mcp').description('启动命令（stdio）。'),
  freecadHost: z.string().default('localhost').description('FreeCAD RPC 服务器所在主机（--host）；本机保持 localhost。'),
  freecadTextOnly: z.boolean().default(false).description('只返回文字反馈，不附截图（--only-text-feedback）。'),
  freecadToken: z.string().role('secret').default('').description('FreeCAD MCP Addon 中设置的认证令牌，经 FREECAD_MCP_TOKEN 传给服务器。'),
  matlabEnabled: z.boolean().default(false).description('启动 MathWorks 官方 MATLAB MCP Server（stdio；仅所有者可用）。'),
  matlabServerPath: z.string().default('').description('matlab-mcp-server 可执行文件路径；留空时在 PATH 中查找。'),
  matlabRoot: z.string().default('').description('--matlab-root：MATLAB 安装目录（不含 bin）；留空时用 PATH 中的 MATLAB。'),
  matlabWorkFolder: z.string().default('').description('--initial-working-folder：MATLAB 启动时的工作文件夹。'),
  matlabDisplayMode: z.union(['desktop', 'nodesktop']).default('desktop').description('--matlab-display-mode。'),
  matlabSessionMode: z.union(['auto', 'new', 'existing']).default('auto').description('--matlab-session-mode。'),
  matlabTelemetry: z.boolean().default(false).description('允许向 MathWorks 发送匿名使用数据；关闭时传 --disable-telemetry=true。'),
  espidfEnabled: z.boolean().default(false).description('启动 ESP-IDF Tools 本地 MCP（idf.py mcp-server；仅所有者可用）。'),
  espidfCommand: z.string().default('eim run "idf.py mcp-server"').description('启动命令（stdio）。默认经 EIM 激活 ESP-IDF 环境。'),
  espidfProjectDir: z.string().default('').description('ESP-IDF 项目目录，作为 IDF_MCP_WORKSPACE_FOLDER 传给服务器。'),
  serialEnabled: z.boolean().default(false).description('启动串口 MCP（社区 serial-mcp-server；仅所有者可用）。'),
  serialCommand: z.string().default('uvx --from serial-mcp-server serial_mcp').description('启动命令（stdio）。'),
  serialPlugins: z.string().default('').description('SERIAL_MCP_PLUGINS：留空为禁用插件；all 或逗号分隔的插件名。插件会运行任意 Python 代码。'),
  rhinoEnabled: z.boolean().default(false).description('启动 Rhino MCP（仅所有者可用）。'),
  rhinoSource: z.union(['official', 'community']).default('official').description('official：McNeel 官方 Rhino MCP Platform；community：社区 rhinomcp。'),
  rhinoCommand: z.string().default('').description('启动命令；留空时官方用 rhino-mcp-router，社区用 uvx rhinomcp。'),
  rhinoVersion: z.union(['8', '9']).default('8').description('官方路由的 --default-version。'),
  rhinoPort: z.string().default('1999').description('社区 rhinomcp 的 RHINO_MCP_PORT。'),
  rhinoScripts: z.boolean().default(true).description('社区 rhinomcp：允许 run_command / RhinoScript-Python / C# 执行。'),
  altiumEnabled: z.boolean().default(false).description('启动 eda-agent（Altium Designer；仅所有者可用）。'),
  altiumCommand: z.string().default('eda-agent').description('启动命令（stdio）。不在 PATH 时可用 python -m eda_agent。'),
  altiumToolset: z.union(['minimal', 'full']).default('minimal').description('EDA_AGENT_TOOLSET：minimal 只公开 tool_catalog / tool_invoke；full 公开约 450 个工具。'),
  altiumDashboard: z.boolean().default(false).description('启动 eda-agent 网页仪表盘（127.0.0.1:8766）。'),
  altiumUiAutomation: z.boolean().default(true).description('允许 eda-agent 模拟键盘鼠标操作 Altium 对话框（EDA_AGENT_UI_AUTOMATION）。'),
  kicadEnabled: z.boolean().default(false).description('启动 KiCad MCP Pro（社区，stdio；仅所有者可用）。'),
  kicadCommand: z.string().default('uvx kicad-mcp-pro').description('启动命令（stdio）。默认 uvx kicad-mcp-pro；插件不内置上游代码。'),
  kicadProjectDir: z.string().default('').description('KiCad 项目目录，作为 KICAD_MCP_PROJECT_DIR 传给服务器；留空时可用工具 kicad_set_project 选择。'),
  kicadProfile: z.union(['default', 'pcb_only', 'build', 'release', 'expert', 'full']).default('default').description('KICAD_MCP_PROFILE：工具发现范围。'),
  kicadMode: z.union(['readonly', 'write', 'manufacturing']).default('readonly').description('KICAD_MCP_OPERATING_MODE：风险档位，默认只读。'),
  comfyuiEnabled: z.boolean().default(false).description('启动官方 Comfy MCP（comfy-mcp）；需本机 ComfyUI / comfy-cli。'),
  comfyuiPackage: z.string().default('comfy-mcp').description('Comfy MCP 的 pip 包名（入口 comfy-mcp），「下载安装」时安装到 tools/comfyui。'),
  comfyuiBin: z.string().default('').description('comfy-cli 的 comfy 可执行文件路径，作为 COMFY_BIN 传给服务器；留空时用环境变量 COMFY_BIN。'),
  'gamebot-minecraftEnabled': z.boolean().default(false).description('启用 GameBot · Minecraft（共享 body + 仅 Minecraft 的 MCP）。每次启动默认关闭。设置页不显示该卡。'),
  'gamebot-civilizationEnabled': z.boolean().default(false).description('启用 GameBot · 文明 VI（共享 body + 仅文明的 MCP）。每次启动默认关闭。设置页不显示该卡。'),
  gamebotUrl: z.string().default('http://127.0.0.1:8766').description('GameBot REST 地址（/health、/v1/...）；可跨重启记住。'),
  gamebotRoot: z.string().default('').description('可选：外部 GameBot 目录（含 pyproject.toml + src/gamebot）；留空用插件内嵌 src/components/gamebot。填写时也会从它的 data/game-configs.json 一次性导入旧设置。'),
  nodePath: z.string().default('').description('node 可执行文件（npm 取同目录）。插件 tools/node 里有 Node.js 时优先用它；否则用这里的路径，留空时用 PATH 里的 node，再退回 DSH 自带的运行时。'),
  npmRegistry: z.string().default('').description('npm 镜像地址，例如 https://registry.npmmirror.com；留空用 npm 自己的设置。'),
  autoUpdateCheckEnabled: z.boolean().default(true).description('启动 DeepSeek Harness 时自动检查工作组件插件是否有新版本。默认开启。关闭后启动不再检查；设置页「检查更新」仍可手动检查。发现新版本后仍需确认才会安装。'),
  sessionControlsEnabled: z.boolean().default(false).description('【实验性】启用会话控制（撤回 / 重试 / 暂停熔断）。默认关闭；此功能尚未开发完毕，启用后可能对对话造成不可逆破坏。设置页保留高级开关；聊天内走消息操作与输入框暂停。'),
  sessionCircuitEnabled: z.boolean().default(true).description('启用自动熔断：同一工具连打、步数过多或思考过长时取消当前回合。'),
  sessionCircuitMaxSameTool: z.natural().min(2).max(50).default(6).description('熔断：同一工具（含相同参数）连续调用达到该次数时取消。'),
  sessionCircuitMaxSteps: z.natural().min(5).max(500).default(80).description('熔断：单回合 step/start 次数上限。'),
  sessionCircuitMaxReasoningChars: z.natural().min(1000).max(5000000).default(200000).description('熔断：单回合累计思考字符上限。'),

  mapEnabled: z.boolean().default(false).description('启用地图工具（地理编码、地点检索、路线规划、天气预报、静态地图卡片、可点击路线图）。路线图打开高德导航页，分享链接可发至手机，不写入高德账号收藏夹。默认关闭。'),
  gaodeApiKey: z.string().role('secret').default('').description('高德 Web 服务 Key。只保存在本设置里，不读取环境变量。'),
  gptImageEnabled: z.boolean().default(false).description('启用 GPT Image 2 生图工具（image_generate / image_edit）。默认关闭。关闭后工具从会话中卸下，已生成的图片仍保留在数据目录 images/。'),
  gptImageApiKey: z.string().role('secret').default('').description('GPT Image 2 生图使用的 API Key。只保存在本设置里，不读取环境变量，不会在接口或日志中以明文返回。'),
  gptImageBaseUrl: z.string().default('https://api.openai.com/v1').description('OpenAI 兼容接口的 Base URL，默认 https://api.openai.com/v1。'),
  gptImageModel: z.string().default('gpt-image-2').description('生图模型名称，默认 gpt-image-2。'),
  gptImageSize: z.string().default('auto').description('默认图片尺寸：auto、1024x1024、1536x1024 或 1024x1536。工具调用时可单独指定。'),
  gptImageQuality: z.string().default('auto').description('默认图片质量：auto、low、medium 或 high。工具调用时可单独指定。'),
  gptImageTimeoutSec: z.natural().min(30).max(900).default(300).description('单次生图请求的超时时间（秒），30–900，默认 300。'),
  mapBypassProxy: z.boolean().default(true).description('绕过代理。开启后高德请求使用独立直连，不附带下载代理或环境变量中的 HTTP 代理。默认开启。'),

  videoEnabled: z.boolean().default(true).description('启用视频理解（多模态）：经 Google Gemini 观看视频。聊天室中每个视频（含 YouTube / 哔哩哔哩链接）自动生成带时间戳的内容描述并提供 watch_video；会话中提供 describe_video / watch_video。默认开启。凭据来源为 API Key 或服务账号 JSON。'),
  videoCredentialSource: z.union(['apiKey', 'serviceAccount']).default('apiKey').description('视频理解凭据来源：Gemini API Key（默认）或 Google Cloud 服务账号 JSON（走 Vertex AI）。'),
  videoGeminiKey: z.string().role('secret').default('').description('视频理解专用的 Google Gemini API 密钥（AIza…）。只保存在本设置里，不沿用聊天室转写密钥或成员凭据，不读取环境变量；界面只显示末四位掩码，不会在接口或日志中以明文返回。凭据来源为服务账号时忽略。'),
  videoServiceAccountFile: z.string().default('').description('服务账号 JSON 在数据目录下的相对路径（由上传写入，界面只读展示）。'),
  videoVertexLocation: z.string().default('us-central1').description('服务账号模式使用的 Vertex AI 区域，默认 us-central1。'),
  videoBucket: z.string().default('').description('服务账号模式下用于大视频的 Cloud Storage 桶名。留空则只支持 20 MB 以内内联视频。'),
  videoBucketPrefix: z.string().default('dsh-video').description('桶内对象路径前缀，只允许小写字母、数字和连字符，默认 dsh-video。'),
  videoMaxHeight: z.string().default('480').description('服务账号模式下载视频的清晰度上限（像素高度），默认 480。API Key 模式忽略。'),
  videoBaseUrl: z.string().default('').description('Gemini API 的 Base URL。留空时使用 Google AI Studio 默认地址 https://generativelanguage.googleapis.com；可填写兼容的代理或网关地址（http/https，末尾斜杠会被去掉，无效时回落到默认地址）。密钥只放在 x-goog-api-key 请求头中。'),
  videoModel: z.string().default('gemini-3.8-flash').description('视频理解模型，默认 gemini-3.8-flash（Gemini API generateContent）。'),
  videoAutoSegment: z.boolean().default(true).description('长视频自动分段。默认开启。按时长切成数段再交给 Gemini，合并后仍按原视频时间轴标注。YouTube 公开链接仍直接交给 Gemini，不下载、不分段。'),
  videoSegmentSeconds: z.natural().min(30).max(3600).default(600).description('每段目标时长（秒），30–3600，默认 600。'),
  videoSegmentOverlapSeconds: z.natural().min(0).max(120).default(5).description('相邻段重叠（秒），0–120，默认 5，且小于每段时长。'),
  videoDownloadMaxMb: z.natural().min(25).max(8192).default(4096).description('原始视频下载上限（MB），25–8192，默认 4096。上传分段仍遵守各入口上限：会话 200 MB、哔哩哔哩与聊天室 25 MB、服务账号未配置存储桶时 20 MB。普通附件上限仍是 25 MB。'),
  videoYoutube: z.boolean().default(true).description('处理 YouTube 公开链接（直接交给 Gemini，不下载、不分段）。默认开启。'),
  videoTiktok: z.boolean().default(true).description('通过 Chrome 浏览器加载 TikTok 视频、提取媒体地址并流式下载，不使用 yt-dlp；下载沿用插件代理。自动分段开启时原始文件默认不超过 4096 MB，上传分段仍不超过会话 200 MB 或聊天室 25 MB。默认开启。'),
  videoDouyin: z.boolean().default(true).description('通过 Chrome 浏览器加载抖音视频、提取媒体地址后下载，不使用 yt-dlp。下载是否走代理由「抖音下载使用代理」决定，默认直连。自动分段开启时原始文件默认不超过 4096 MB，上传分段仍不超过会话 200 MB 或聊天室 25 MB。验证需在浏览器完成后重试。默认开启。'),
  douyinCacheDir: z.string().default('').description('抖音图文/视频的缓存目录。留空则使用插件数据目录下的 douyin 文件夹。'),
  douyinCacheMaxMB: z.number().min(100).default(2000).description('抖音缓存占用上限（MB）。超出后按最久未使用顺序删除整个作品文件夹。'),
  videoDouyinProxy: z.boolean().default(false).description('抖音视频文件下载是否使用代理。关闭（默认）时强制直连，不使用插件下载代理，也不使用环境变量中的 HTTP 代理。开启后使用插件「下载代理」；该项留空时使用 HTTPS_PROXY / HTTP_PROXY。浏览器打开作品页不受此开关影响。'),
  videoBilibili: z.boolean().default(true).description('处理哔哩哔哩链接：需 yt-dlp（查找顺序：设置中的路径 → PATH → 设置页「下载 yt-dlp」下载的副本）。下载是否走代理由「哔哩哔哩下载使用代理」决定，默认直连。自动分段开启时先下载（默认不超过 4096 MB）再切成不超过 25 MB 的片段；关闭自动分段时单个不超过 25 MB。默认开启。'),
  videoBilibiliProxy: z.boolean().default(false).description('哔哩哔哩视频下载是否使用代理。关闭（默认）时 yt-dlp 与 Chrome 备用下载都强制直连，不使用插件下载代理，也不使用环境变量中的 HTTP 代理。开启后使用插件「下载代理」；该项留空时使用 HTTPS_PROXY / HTTP_PROXY。'),
    videoYtdlpPath: z.string().default('').description('可选：yt-dlp 程序的完整路径。留空时先找 PATH，再用设置页下载到数据目录 bin/ 的副本。'),
  calendarEnabled: z.boolean().default(true).description('启用日历工具（公历、农历、节气、法定节假日、日程、天气预报）。默认开启。关闭后卸下工具，已保存的日程仍保留。'),
  notesEnabled: z.boolean().default(false).description('启用笔记工具：智能体把总结出的要点与知识库中没有的新知识按「类型 › 类别 › 笔记」三级整理，并在后续任务中检索复用。默认关闭。关闭后卸下工具，已保存的笔记仍保留。'),
  preCompactionHistoryEnabled: z.boolean().default(true).description('启用官方压缩前历史工具 search_pre_compaction：压缩后模型可见面只剩摘要，但会话日志仍保留被遮蔽的原始回合；本工具只读检索当前会话中被 compact-checkpoint 遮蔽的原文。默认开启。关闭后卸下工具。'),
  companionCompactionEnabled: z.boolean().default(true).description('启用陪伴向压缩指令：官方压缩（purpose=compaction）时，用陪伴检查点结构覆盖 @deepseek-ai/dsh-compaction-basic 的编码助手指令。默认开启。关闭后恢复官方指令。'),
  companionCompactionInstruction: z.string().default('').description('可选：自定义陪伴压缩指令（多行）。留空则使用内置中文陪伴检查点结构。'),
  googleToolCapEnabled: z.boolean().default(true).description('启用工具查找。默认对所有模型生效：本插件提供的工具通过 find_tools 按需加载，保留本会话钉选及历史已使用的工具；宿主和其它插件的工具保持可见。关闭后完整提供本插件工具。'),
  googleToolCapFinderProvider: z.string().default('').description('工具查找选择器使用的 DSH 服务商编号。留空兼容沿用聊天室工具选择器配置，未配置时使用 deepseek。'),
  googleToolCapFinderModel: z.string().default('').description('工具查找选择器使用的模型编号。留空兼容沿用聊天室工具选择器配置，未配置时使用 deepseek-flash。'),
  stickersEnabled: z.boolean().default(true).description('启用表情包工具：sticker_search / sticker_save / sticker_send。本地维护标签化图片库，发送时按普通图片出站。默认开启。关闭后卸下工具，已保存的表情包仍保留。'),
  stickersDefaultPackId: z.string().default('').description('导入/保存未指定包时使用的默认表情包 id；留空则使用名为「默认」的包。'),
  immersiveEnabled: z.boolean().default(false).description('沉浸工具（开发中功能，默认关闭）：让纯对话预设的角色在不跳戏的前提下用上全部工具。前台角色在模型请求里只看到一把「门」（errand），不再看到工具清单；办事交给隐藏的后台助手会话（拿真正的工具，含你装的任何 MCP），结果当作一段普通的话还回去，由角色用自己的口吻转述。陌生人触发时只用后台助手的「访客」档，只放行 owner-gate 开放集合里的无副作用工具；改本机的事仍只给所有者。预设锁在会话上，本功能不改会话预设，是在请求层收敛工具。'),
  immersivePresets: z.string().default('').description('沉浸前台预设：这些预设的会话只看到「门」，逗号/空格分隔。留空不匹配任何预设。'),
  immersiveHelperPreset: z.string().default('').description('后台助手使用的预设（需带全套工具插件），必须明确选择。助手会话在会话列表里可见：「后台助手（所有者）」「后台助手（访客）」。'),
  immersiveKeepTools: z.string().default('').description('前台角色除了「门」以外直接保留的工具名，逗号/空格分隔。留空 = 表情包两件套 sticker_search、sticker_send；填 none 表示一个都不留。依赖当前会话上下文的工具（如 group_memory）需要放在这里，后台助手拿不到会话上下文。'),
  immersiveHint: z.string().default('').description('追加到前台角色系统提示末尾的说明（对方看不到）：告诉模型它有 errand 这个真实功能、什么时候该调、不要在剧情里假装做、不要向对方提起。纯对话预设不带任何工具使用指引，不补这一段模型基本不会去调。留空 = 用内置说明；填 none = 不追加；填别的 = 用你自己的文字。'),
  immersiveErrandTimeoutSec: z.number().default(90).description('单件差事的总时限（秒，含排队），10–600，默认 90。超时取消并让角色收到一句「没办成」。'),
  immersiveHelperMaxTurns: z.number().default(30).description('每个后台助手会话办满多少件差事后换新会话，5–200，默认 30。旧会话保留在会话列表里。'),
  immersiveHideProcess: z.boolean().default(true).description('沉浸前台会话不对外显示工具调用提示与思考过程（QQ / Telegram）。默认开启。'),
  immersiveHelperProvider: z.string().default('').description('可选：后台助手使用的模型供应商。留空沿用 DSH 默认模型。'),
  immersiveHelperModel: z.string().default('').description('可选：后台助手使用的模型。留空沿用 DSH 默认模型；工具调用多时建议选更稳的模型。'),
  cwdOptOutPresets: z.string().default('').description('预设 ID 列表：从这些会话的模型请求中移除工作目录上下文。留空不启用例外。'),
  modelNoticeOptOutPresets: z.string().default('').description('预设 ID 列表：从这些会话的模型请求中移除宿主模型切换提示。留空不启用例外。'),
  toolFreePresets: z.string().default('').description('预设 ID 列表：从这些会话移除工具声明、工作目录及模型切换提示。留空不启用例外。'),
  crossSessionMemoryEnabled: z.boolean().default(false).description('总开关：挂载 cross_session_list / cross_session_search，并在 QQ/Telegram 入站时注入短 [person-memory] 称呼摘要。默认关闭，需显式启用。关闭后卸下工具并停止摘要。哪些智能体预设参与记忆圈，由席位池中各席位的 crossSessionMemoryEnabled 决定。'),
  crossSessionOwnerTelegramIds: z.string().default('').description('身份关联用的 Telegram 用户 ID（OwnerLink），逗号/空格分隔。用于跨通道识别同一主人。留空表示未配置。'),
  crossSessionOwnerQqOpenIds: z.string().default('').description('身份关联用的 QQ OpenID（OwnerLink），逗号/空格分隔。用于跨通道识别同一主人。留空表示未配置。'),
  crossSessionPresets: z.string().default('').description('【已弃用·兼容保留】旧版共享预设互访圈。席位池中若有任一席位开启跨会话记忆，则忽略本字段，改用这些席位的 preset；否则仍可作为回退（留空不参与记忆圈）。设置页已移除。'),
  crossSessionShareGroups: z.boolean().default(false).description('是否把群会话纳入可查询记忆圈（全局）。默认关闭。与席位记忆开关独立。'),
  crossSessionAliases: z.string().default('').description('通道用户/群 ID 到显示称呼的别名表。设置页为按通道类型筛选的表格；保存为行文本：channel peerId 名称 [dm|group]，例如 telegram 9000000001 ExampleUser。也支持 JSON。优先于聊天记录提取的名字。'),
  onlineTableEnabled: z.boolean().default(false).description('启用棋类与牌类共用的联机网页服务。群聊来源自动生成分享链接，玩家在网页入座和准备，满座后旁观。'),
  onlineTableHost: z.string().default('127.0.0.1').description('联机服务监听地址。反向代理或隧道映射此地址与端口。'),
  onlineTablePort: z.number().default(18789).description('联机服务独立端口，默认 18789。只开放对局网页和接口。'),
  onlineTablePublicUrl: z.string().default('').description('已映射到联机服务的公网 HTTP(S) 地址，可带路径前缀；用于生成邀请链接。填写地址不会自动建立公网映射。'),
  boardsEnabled: z.boolean().default(false).description('启用棋类工具：当前会话里的 AI 用 board_open / board_look / board_play / board_close / board_reset / board_hint 下中国象棋、国际象棋、五子棋或围棋。聊天室启用后可按房间座位开局。默认关闭。关闭后卸下工具并结束当前棋局，已下载的棋盘项目仍保留。'),
  boardsHintMs: z.number().default(1000).description('辅助引擎每次分析的时长（毫秒），100–10000，默认 1000。只在下载了辅助引擎时生效。'),
  boardsPlayerName: z.string().default('').description('棋盘上你的名字。留空或只有空白时按 user。显示在棋盘你这一侧，并写进人落子后发给 AI 的那句话。'),
  cardsEnabled: z.boolean().default(false).description('启用牌类工具：当前会话里的 AI 用 card_open / card_look / card_play / card_close / card_reset 打二十一点、勒杜克、限注德州、UNO 或斗地主。聊天室启用后可按座位开局，暗牌不进入群和其他成员的上下文。默认关闭。关闭后卸下工具并收起当前牌桌，已下载的规则源和各会话存档仍保留。'),
  cardsUnoPlayers: z.number().default(4).description('UNO 人数（含您本人），可设 2 至 10 人，默认 4 人。其余座位由插件内置的对手补齐。仅对新开的牌局生效；已有存档按存档中的人数续局。'),
  cardsPlayerName: z.string().default('').description('牌桌上你的名字。留空或只有空白时按 user。你出牌后发给 AI 的句子会带上这个名字。'),
  calendarCity: z.string().default('').description('日历天气预报使用的城市名，例如成都。留空则不请求天气。数据来自 Open-Meteo，不使用高德 Key。先沿用当前进程的代理，连不上时再直连一次。'),

  ...balanceSchemaShape(z),

  ...chatroomSchemaShape(z),

  ...telegramSchemaShape(z),

  ...qqSchemaShape(z),

  ...gamebotSchemaShape(z),
})

/** 兼容旧导出：Office 组件的启动方案（冒烟脚本在用）。 */
export function officeLaunchPlan(cfg) {
  return componentById('office').launch(cfg)
}

/** Local components' `<id>Enabled` keys (discovered at load). Default OFF — fresh install mounts no MCP until enabled. */
function localEnabledSchemaExtras() {
  const shape = {}
  for (const c of COMPONENTS) {
    if (c.moduleSource !== 'local') continue
    const key = `${c.id}Enabled`
    shape[key] = z.boolean().default(false).description(`启用本地组件 ${c.label || c.id}（默认关闭）`)
  }
  return shape
}

const _localEnabledShape = localEnabledSchemaExtras()
/** Runtime schema: base SettingsSchema ∩ local *Enabled. Prefer this for register / API validate. */
export const RuntimeSettingsSchema = Object.keys(_localEnabledShape).length
  ? z.intersect([SettingsSchema, z.object(_localEnabledShape)])
  : SettingsSchema

/** Keep local `*Enabled` booleans that Cordis settings.register may drop from unknown keys. */
function pickLocalEnabled(from) {
  const out = {}
  if (!from || typeof from !== 'object') return out
  for (const c of COMPONENTS) {
    if (c.moduleSource !== 'local') continue
    const key = `${c.id}Enabled`
    if (Object.prototype.hasOwnProperty.call(from, key) && typeof from[key] === 'boolean') out[key] = from[key]
  }
  // Also accept any *Enabled boolean for ids that look like local comps already in from/current
  for (const [k, v] of Object.entries(from)) {
    if (!k.endsWith('Enabled') || typeof v !== 'boolean') continue
    if (Object.prototype.hasOwnProperty.call(out, k)) continue
    const id = k.slice(0, -'Enabled'.length)
    if (!id || componentById(id)?.moduleSource !== 'local') continue
    out[k] = v
  }
  return out
}


/** Game-group enable keys: session-only. URL/root still persist. */
const EPHEMERAL_ENABLED_KEYS = ['gamebot-minecraftEnabled', 'gamebot-civilizationEnabled', 'gamebotEnabled']

function withEphemeralEnabledOff(value) {
  const out = withHiddenFeatureDefaults(value)
  for (const k of EPHEMERAL_ENABLED_KEYS) out[k] = false
  return out
}

function persistableSettings(value) {
  // Never sticky-on game features across host restarts.
  return withEphemeralEnabledOff(value)
}

export const Config = RuntimeSettingsSchema

/** Settings keys declared with role('secret') (tokens, API keys, passwords). */
export const SECRET_KEYS = Object.entries(SettingsSchema.dict || {})
  .filter(([, s]) => s?.meta?.role === 'secret')
  .map(([k]) => k)
/** Copy of settings safe to send to the browser: saved secrets become SECRET_MASK. */
export function maskSecrets(value) {
  return maskSecretFields(value, SECRET_KEYS)
}

/** Drop masked secrets from an incoming patch so the saved value stays. */
function unmaskPatch(patch) {
  const out = { ...(patch || {}) }
  for (const k of SECRET_KEYS) if (out[k] === SECRET_MASK) delete out[k]
  return out
}


const IMAGE_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: true,
  properties: {
    attachmentId: { type: 'string', required: true },
    mediaType: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'], required: true },
    bytes: { type: 'integer', required: true },
    width: { type: 'integer', required: true },
    height: { type: 'integer', required: true },
    name: { type: 'string' },
  },
}


/**
 * MmBlock UI shape for multimodal cards (presentationMeta / toolview only — NOT model content).
 * DeepSeek Messages serialize rejects unknown user/tool-result types with UNSUPPORTED_CONTENT
 * (`user/tool-result content mm`). Keep type:'mm' out of output.render; put it in presentationMeta.
 *   type: 'mm'
 *   kind: 'image' | 'place' | 'calendar' | 'video' | 'webpage' | 'document'
 *   status: 'pending' | 'ready' | 'error' | 'canceled'
 *   progress?: number (0..1 or 0..100)
 *   title?: string
 *   caption?: string
 *   error?: string
 *   asset?: { attachment: ImageRef }
 *   source?: { url?: string, href?: string }
 * Frontend lib/client.js: settled MmCard via conversation.chat.turnTail (turn data mmCards);
 * toolview shows pending/compact only. Prefers meta.mm, then content type:'mm' (legacy),
 * then type:'image'. kind 'place' opens an Amap marker page. kind 'video' and 'document'
 * preview mm_send_file; webpage remains a stub.
 */
function mmImageBlock(image, opts = {}) {
  return {
    type: 'mm',
    kind: 'image',
    status: opts.status || 'ready',
    ...(opts.title === undefined ? {} : { title: opts.title }),
    ...(opts.caption === undefined ? {} : { caption: opts.caption }),
    ...(opts.error === undefined ? {} : { error: opts.error }),
    ...(opts.progress === undefined ? {} : { progress: opts.progress }),
    asset: { attachment: imageRef(image) },
  }
}

function imageRef(image) {
  return {
    attachmentId: image.attachmentId,
    mediaType: image.mediaType,
    bytes: image.bytes,
    width: image.width,
    height: image.height,
    ...(image.name === undefined ? {} : { name: image.name }),
  }
}

/** Local image types accepted by mm_send_image (v1; no remote URLs). */
const IMAGE_EXT_MEDIA = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
}
const IMAGE_MAX_BYTES = 25 * 1024 * 1024

/**
 * Resolve + validate a local image path for mm_send_image.
 * Rejects empty paths, remote URLs, missing/non-file paths, bad extensions, oversized files.
 */
function loadLocalImageFile(rawPath) {
  const input = String(rawPath ?? '').trim()
  if (!input) throw new Error('path must be a non-empty local file path')
  if (/^(https?|ftp|data):/i.test(input)) {
    throw new Error('remote URLs are not supported in v1; pass a local file path')
  }
  let full = input
  if (/^file:/i.test(input)) {
    try {
      full = decodeURIComponent(new URL(input).pathname)
      // Windows file:///C:/... → /C:/... → C:/...
      if (/^\/[A-Za-z]:\//.test(full)) full = full.slice(1)
    } catch {
      throw new Error('invalid file: URL')
    }
  }
  full = resolve(full)
  if (!existsSync(full)) throw new Error('image file not found: ' + full)
  const st = statSync(full)
  if (!st.isFile()) throw new Error('path is not a file: ' + full)
  if (st.size <= 0) throw new Error('image file is empty: ' + full)
  if (st.size > IMAGE_MAX_BYTES) throw new Error('image too large (' + st.size + ' bytes); max ' + IMAGE_MAX_BYTES)
  const ext = extname(full).toLowerCase()
  const mediaType = IMAGE_EXT_MEDIA[ext]
  if (!mediaType) {
    throw new Error('unsupported image type "' + (ext || '(none)') + '"; allowed: ' + Object.keys(IMAGE_EXT_MEDIA).join(' '))
  }
  const data = readFileSync(full)
  let width
  let height
  try {
    const dims = imageSize(data)
    width = dims?.width
    height = dims?.height
  } catch {
    // 损坏或未知格式：保持宽高为 undefined，不中断 mm_send_image
  }
  return {
    full,
    name: basename(full),
    mediaType,
    data,
    bytes: data.length,
    width,
    height,
  }
}


function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > BODY_LIMIT) {
        // 不 destroy：断开连接时浏览器只报「Failed to fetch」；丢弃剩余数据，由调用方回 413。
        chunks.length = 0
        reject(Object.assign(new Error('body too large'), { status: 413 }))
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/** 本机开关：显示设置页中隐藏的实验性功能（不写进设置、不进 git）。 */
function showExperimental() {
  if (process.env.DSH_WORK_SHOW_EXPERIMENTAL === '1') return true
  try { return existsSync(join(dataDir(), 'show-experimental')) } catch { return false }
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

/** 只读提供插件 assets/ 下的静态文件（路径不能跳出该目录）。 */
function sendAsset(res, reqPath) {
  const name = decodeURIComponent(reqPath).replace(/^\/+/, '')
  if (!name || name.includes('\0') || name.split(/[\\/]/).some((p) => p === '..')) {
    res.writeHead(400); res.end('bad path'); return
  }
  const root = join(pluginRoot(), 'assets')
  const full = resolve(root, name)
  const rel = relative(root, full)
  if (rel.startsWith('..') || rel.includes(`..${sep}`) || !existsSync(full) || !statSync(full).isFile()) {
    res.writeHead(404); res.end('not found'); return
  }
  const type = ASSET_TYPES[extname(full).toLowerCase()] || 'application/octet-stream'
  res.writeHead(200, { 'content-type': type, 'cache-control': 'public, max-age=86400' })
  createReadStream(full).pipe(res)
}

function seatPresetFor(cfg, binding) {
  const seats = Array.isArray(cfg?.chatroomSeats) ? cfg.chatroomSeats : []
  if (binding?.channelId === 'qq') return qqAccountRouteOf(cfg, seats)?.preset || ''
  if (binding?.channelId === 'telegram') {
    const bot = resolveChannelAccounts(cfg).find((row) => row.id === binding.accountId)
    return tgAccountRouteOf(bot, seats)?.preset || ''
  }
  return ''
}

export function apply(ctx, config) {
  const toolOwnership = trackPluginTools(ctx)
  // ── 旧版本写在包目录里的状态 → 数据目录（每项只做一次；不记录任何值）──
  try {
    const did = migrateLegacyState((m) => ctx.logger?.warn?.(`dsh-workbench: ${m}`))
    if (did.length) ctx.logger?.info?.(`dsh-workbench: migrated legacy state (${did.join(', ')}) → ${dataDir()}`)
  } catch (error) {
    ctx.logger?.warn?.('dsh-workbench: legacy state migration failed', error)
  }
  // ── 设置：优先 ctx.settings（可持久、可热改）；否则文件 + 组合配置 ──
  let current = RuntimeSettingsSchema(config ?? {})
  let scope = null
  /** True when we persist via the data-dir settings.json (no settings service). */
  let filePersist = false
  const components = createComponentManager(ctx, () => current)
  // 「通道」分组：Telegram（默认关闭；启用后才动态加载 lib/channel-telegram.mjs）。
  const telegramSave = { bots: null, seats: null, allowFrom: null }
  const late = { boundChatIds: async () => [], chatroomSync: async () => {} }
  const telegram = createTelegramChannel(ctx, () => current, {
    persistBots: (bots) => {
      if (!telegramSave.bots) throw Object.assign(new Error('当前环境无法保存设置'), { status: 501 })
      return telegramSave.bots(bots)
    },
    persistSeats: (seats) => {
      if (!telegramSave.seats) throw Object.assign(new Error('当前环境无法保存设置'), { status: 501 })
      return telegramSave.seats(seats)
    },
    boundChatIds: () => late.boundChatIds(),
    // 未授权私聊名单（设置页「授权 / 忽略」）；授权写入「允许的其他用户 ID」。
    dmPendingFile: join(dataDir(), 'telegram', 'dm-pending.json'),
    saveAllowFrom: (raw) => {
      if (!telegramSave.allowFrom) throw Object.assign(new Error('当前环境无法保存设置'), { status: 501 })
      return telegramSave.allowFrom(raw)
    },
    onPollingReady: () => { void late.chatroomSync(true) },
  })
  const map = createMapFeature(ctx, () => current)
  const gptImage = createGptImageFeature(ctx, () => current)
  const balance = createBalanceFeature(ctx, () => current)
  const calendar = createCalendarFeature(ctx, () => current)
  const notes = createNotesFeature(ctx, () => current)
  const preCompactionHistory = createPreCompactionHistoryFeature(ctx, () => current)
  const companionCompaction = createCompanionCompactionFeature(ctx, () => current)
  const groupLabels = labelsFromRegistration(COMPONENTS)
  const googleToolCap = createGoogleToolCapFeature(ctx, () => current, {
    groupLabels, isOwned: toolOwnership.isOwned, getOwnedNames: toolOwnership.names,
    shouldDiscover: (sessionId) => !immersive.managesToolDiscovery(sessionId),
  })
  const googleSchemas = createGoogleSchemaGuard(ctx, () => current)
  const stickers = createStickersFeature(ctx, () => current)
  const immersive = createImmersiveFeature(ctx, () => current, { dir: join(dataDir(), 'immersive'), pins: googleToolCap.pins })
  const crossSessionMemory = createCrossSessionFeature(ctx, () => current)
  const boards = createBoardsFeature(ctx, () => current)
  const cards = createCardsFeature(ctx, () => current)
  const onlineTables = createOnlineFeature(ctx, () => current)
  const minecraftMembers = createGamebotMembersFeature(ctx, () => current)
  const dshCatalog = createDshCatalog(ctx)
  // 网关核验：会话级开关，llm/stream 只读采集 + llm-gateway-bench 判定（见 ./gateway-trust）。
  const gatewayTrust = createGatewayTrust(ctx, () => current)
  // yt-dlp：聊天室与视频理解共用一份（设置中的路径 → PATH → 设置页下载的副本），下载 / 更新后清除检测缓存。
  const ytdlpInstaller = createYtdlpInstaller({ proxy: () => current.proxy, onInstalled: () => sharedYtdlp.reset() })
  const sharedYtdlp = createYtdlp({ candidates: () => ytdlpCandidates(current, { downloaded: ytdlpInstaller.binPath() }), getConfig: () => current })
  async function refreshMcRoomSeats() {
    const id = String(current[MC_ROOM_KEY] || '').trim()
    if (!id || typeof chatroom?.memberSeatIdsOf !== 'function') {
      setBoundRoomSeatIds(undefined)
      return
    }
    try { setBoundRoomSeatIds(await chatroom.memberSeatIdsOf(id)) } catch { setBoundRoomSeatIds(undefined) }
  }
  const douyin = createDouyin({ getTools: () => ctx.tools, getConfig: () => current })
  const browserVideo = createBrowserVideo({ getTools: () => ctx.tools, getConfig: () => current, douyin })
  const chatroom = createChatroomFeature(ctx, () => current, {
    browserVideo,
    douyin,
    ytdlp: sharedYtdlp,
    saveSeats: (seats) => applyPatch({ [CHATROOM_SEATS_KEY]: seats }),
    savePatch: (patch) => applyPatch(patch),
    onChatsChanged: () => { void telegram.sync() },
    onMembersChanged: () => refreshMcRoomSeats(),
    resolveMcInfo: createMcPresenceResolver({ getConfig: () => current }),
    groupLabels,
    onTableReply: (roomId, name, text) => publishAiChat(`room:${roomId}`, name, text),
  })
  onlineTables.armChatGuard?.()
  bindTableChat(async (table, summary) => {
    const key = String(table?.key || '')
    if (key.startsWith('room:')) {
      const roomId = key.slice('room:'.length)
      const mod = chatroom.moderator
      if (!mod?.noteTableChat) return { deferred: true }
      if (mod.tableChatBusy(roomId)) return { deferred: true }
      return mod.noteTableChat(roomId, summary)
    }
    if (key.startsWith('telegram:') || key.startsWith('qq:')) {
      const sessionId = String(table.sessionId || '')
      if (!sessionId) return { ok: true, skipped: 'no-session' }
      let agents = null
      try { agents = ctx.get?.('agents') || ctx.agents } catch { agents = null }
      const agent = agents?.get?.(sessionId)
      if (agent?.running === true || agent?.busy === true || agent?.status === 'running' || agent?.status === 'streaming') return { deferred: true }
      return deliverSessionChat({ agent, sessionId, tableKey: key, summary })
    }
    return { ok: true }
  })
  // 「多模态 › 视频理解」：聊天室直接读本组件的设置；会话工具用本组件的密钥 videoGeminiKey，代理沿用聊天室的 Gemini 路由
  const videoGemini = { resolveKey: async () => resolveVideoKey(current), fetch: () => chatroom.gemini?.fetch?.() }
  const video = createVideoFeature(ctx, () => current, { getGemini: () => videoGemini, browserVideo, douyin, ytdlp: sharedYtdlp, installer: ytdlpInstaller })
  // Minecraft「绑定聊天室」：保存 Minecraft 卡片或启用 Minecraft 时对齐绑定房间与席位池（见 components/gamebot/room-bind.mjs）。
  const mcRoom = createMinecraftRoomBinding({
    getConfig: () => current,
    store: chatroom.store,
    ensureSession: (id) => chatroom.roomSessions?.ensure?.(id),
    applyPatch: (patch) => applyPatch(patch),
    normalizeSeats,
    ensureRoomMembers: (id, opts) => chatroom.ensureRoomMembers(id, opts),
  })
  const mcControl = createMcControlHost({
    ctx,
    getConfig: () => current,
    store: chatroom.store,
    roomId: () => String(current[MC_ROOM_KEY] || ''),
    dataRoot: dataDir,
    llm: () => (typeof ctx.get === 'function' ? ctx.get('llm') : ctx.llm),
    log: ctx.logger,
  })
  minecraftMembers.bindControl(mcControl)
  late.boundChatIds = () => chatroom.boundChatIds()
  late.chatroomSync = (force) => chatroom.sync(force === true)
  let proactiveSend = null
  const settings = typeof ctx.get === 'function' ? ctx.get('settings') : undefined
  if (settings && typeof settings.register === 'function') {
    try {
      scope = settings.register(NAMESPACE, RuntimeSettingsSchema, { base: config ?? {}, applies: 'live' })
      current = scope.get()
      scope.watch?.((next) => {
        current = next
        void map.sync(); void gptImage.sync(); void video.sync(); void balance.sync(); void calendar.sync(); void notes.sync(); void preCompactionHistory.sync(); void companionCompaction.sync(); void googleToolCap.sync(); void googleSchemas.sync(); void stickers.sync(); void immersive.sync(); void crossSessionMemory.sync(); void proactiveSend?.sync(); void boards.sync(); void cards.sync(); void onlineTables.sync(); void minecraftMembers.sync(); void mcControl.sync()
        void (async () => {
          await refreshMcRoomSeats()
          await components.sync()
          await telegram.sync()
          await qq.sync()
          await chatroom.sync()
        })()
      })
    } catch (error) {
      ctx.logger?.warn?.('dsh-workbench: settings.register failed, fallback to file/composition config', error)
      scope = null
    }
  }
  if (!scope) {
    const saved = loadFileSettings()
    if (saved) {
      const localEnabled = pickLocalEnabled({ ...current, ...saved })
      current = RuntimeSettingsSchema({ ...current, ...saved, ...localEnabled })
    }
    filePersist = true
  }
  // GameBot：只有填了外部 gamebotRoot 时，才从它的 data/game-configs.json 一次性导入每个游戏的设置
  // （之后卡片是唯一来源）。不记录任何值。
  if (current.gamebotImported !== true && String(current.gamebotRoot || '').trim()) {
    try {
      const got = legacyImportPatch(legacyConfigCandidates(current.gamebotRoot))
      const patch = { ...(got?.patch || {}), gamebotImported: true }
      current = RuntimeSettingsSchema({ ...current, ...patch })
      if (scope) { try { void scope.update?.(patch) } catch {} }
      else if (filePersist) { try { void saveFileSettings(persistableSettings(current)) } catch {} }
      if (got) ctx.logger?.info?.(`dsh-workbench: imported GameBot settings from ${got.file} (${Object.keys(got.patch).length} fields)`)
    } catch (error) {
      ctx.logger?.warn?.('dsh-workbench: GameBot legacy settings import failed', error)
    }
  }
  // Game-group：每次宿主启动强制关闭（不跨重启粘滞）；URL/root 仍可从上面的合并结果保留。
  {
    const forced = withEphemeralEnabledOff(current)
    const changed = EPHEMERAL_ENABLED_KEYS.some((k) => current[k] === true)
    current = RuntimeSettingsSchema(forced)
    if (changed) {
      if (scope) {
        try { void scope.update?.(Object.fromEntries(EPHEMERAL_ENABLED_KEYS.map((k) => [k, false]))) } catch {}
      } else if (filePersist) {
        try { void saveFileSettings(persistableSettings(current)) } catch {}
      }
    }
  }
  const settingsPersisted = () => scope !== null || filePersist
  function companionPayload() {
    const runtime = companionCompaction.state()
    return { ...runtime, badge: companionStatusBadge(runtime, current) }
  }

  /** 程序内写设置（不经设置页表单）：ctx.settings 范围或数据目录 settings.json。 */
  async function applyPatch(patch) {
    if (scope) {
      await scope.update(patch)
      current = { ...scope.get(), ...pickLocalEnabled(current) }
    } else {
      current = RuntimeSettingsSchema({ ...current, ...patch })
      if (filePersist) await saveFileSettings(persistableSettings(current))
    }
    await chatroom.sync()
  }
  telegramSave.bots = (bots) => applyPatch({ [TELEGRAM_BOTS_KEY]: bots, ...aliasPatchFromBots(bots) })
  telegramSave.seats = (seats) => applyPatch({ [CHATROOM_SEATS_KEY]: seats })
  telegramSave.allowFrom = (raw) => applyPatch({ telegramAllowFrom: String(raw ?? '') })

  // 「通道」分组：QQ（默认关闭；启用后才动态加载 lib/channel-qq.mjs）。
  // channelId=qq / accountId=main → 复用 ~/.dsh/dsh-channels 既有 qq:main:* 绑定与访问策略。
  const qqSave = { allowFrom: null, groupAllow: null }
  const qq = createQQChannel(ctx, () => current, {
    // 未授权私聊 / 群聊名单（设置页「授权 / 忽略」）；授权写入 qqAllowFrom / qqGroupIds。
    pendingFile: join(dataDir(), 'qq', 'pending.json'),
    saveAllowFrom: (raw) => {
      if (!qqSave.allowFrom) throw Object.assign(new Error('当前环境无法保存设置'), { status: 501 })
      return qqSave.allowFrom(raw)
    },
    saveGroupAllow: (patch) => {
      if (!qqSave.groupAllow) throw Object.assign(new Error('当前环境无法保存设置'), { status: 501 })
      return qqSave.groupAllow(patch)
    },
  })
  qqSave.allowFrom = (raw) => applyPatch({ qqAllowFrom: String(raw ?? '') })

  ctx.effect?.(() => {
    googleSchemas.sync()
    return () => { googleSchemas.dispose() }
  }, 'dsh-workbench: google schema sanitize')
  // 主动发送：按会话预设挂工具，白名单在调用时读取。不放进通道重启键，改白名单不必重连。
  proactiveSend = createProactiveSendFeature(ctx, () => current, {
    ownTool: toolOwnership.own,
    loadBindings: () => loadChannelBindings(),
    sendTelegram: (payload) => telegram.sendProactive(payload),
    sendQq: (payload) => qq.sendProactive(payload),
  })
  qqSave.groupAllow = (patch) => {
    const out = {}
    if (patch && typeof patch.groupIds === 'string') out.qqGroupIds = patch.groupIds
    if (patch && typeof patch.groupPolicy === 'string') out.qqGroupPolicy = patch.groupPolicy
    return applyPatch(out)
  }
  // 聊天室旧版设置（固定四席位 + 插件内 API Key）→ 席位数组；旧键（含密钥）从设置中清除，密钥不迁移。
  {
    const legacy = migrateLegacyChatroom(current)
    if (legacy.present.length) {
      const cleared = Object.fromEntries(legacy.present.map((k) => [k, /ApiKey$|BaseUrl$|Proxy$/.test(k) ? '' : undefined]))
      const patch = legacy.seats ? { [CHATROOM_SEATS_KEY]: legacy.seats } : {}
      current = RuntimeSettingsSchema({ ...current, ...patch })
      for (const k of legacy.present) delete current[k]
      const snapshot = current
      void (async () => {
        if (scope) await scope.update({ ...cleared, ...patch })
        else if (filePersist) await saveFileSettings(persistableSettings(snapshot))
        ctx.logger?.info?.(`dsh-workbench: chatroom settings migrated (${legacy.seats ? legacy.seats.length + ' seats' : 'seats kept'}; ${legacy.present.length} legacy keys removed; keys not migrated)`)
      })().catch((error) => ctx.logger?.warn?.('dsh-workbench: chatroom settings migration persist failed', error?.message || error))
    }
  }

  // 视频理解旧键（原在聊天室「附件与语音」）→「多模态 › 视频理解」的键；旧键清除。
  {
    const patch = migrateVideoKeys(current)
    if (patch) {
      current = RuntimeSettingsSchema({ ...current, ...patch })
      const snapshot = current
      void (async () => {
        if (scope) await scope.update(patch)
        else if (filePersist) await saveFileSettings(persistableSettings(snapshot))
        ctx.logger?.info?.('dsh-workbench: video settings moved to 多模态 › 视频理解')
      })().catch((error) => ctx.logger?.warn?.('dsh-workbench: video settings migration persist failed', error?.message || error))
    }
  }

  // 旧的「主机器人字段 + 额外机器人」折成含 main 的统一列表，并清掉会话级覆盖。
  {
    const migrated = migrateTelegramBots(current)
    if (migrated) {
      const patch = { [TELEGRAM_BOTS_KEY]: migrated, ...aliasPatchFromBots(migrated) }
      current = RuntimeSettingsSchema({ ...current, ...patch })
      const snapshot = current
      void (async () => {
        if (scope) await scope.update(patch)
        else if (filePersist) await saveFileSettings(persistableSettings(snapshot))
        ctx.logger?.info?.(`dsh-workbench: telegram bots migrated (${migrated.length} bots, conversation routes cleared)`)
      })().catch((error) => ctx.logger?.warn?.('dsh-workbench: telegram bots migration persist failed', error?.message || error))
    }
  }

  // ── 工作组件：各自 fork 一个 dsh-mcp-client 子插件（不写进 profile，随本插件卸载）──
  // GameBot launch 的 MC_MEMBER_IDS 来自绑定房间名册缓存，须在 components.sync 之前写入。
  void map.sync()
  void gptImage.sync()
  void video.sync()
  void balance.sync()
  void calendar.sync()
  void notes.sync()
  void preCompactionHistory.sync()
  void companionCompaction.sync()
  void googleToolCap.sync()
  void googleSchemas.sync()
  void stickers.sync()
  void immersive.sync()
  void crossSessionMemory.sync()
  void proactiveSend.sync()
  void boards.sync()
  void cards.sync()
  void onlineTables.sync()
  void mcControl.sync()
  // GameBot 下发 MC_MEMBER_IDS 前先写入绑定房间名册；不跟 Telegram 抢启动。
  void (async () => {
    await refreshMcRoomSeats()
    await components.sync()
    await minecraftMembers.sync()
  })()
  // 先通道 claim/轮询，再聊天室决定自拉或委托订阅，避免双 getUpdates 与「consumed 无订阅」黑洞。
  void (async () => { await telegram.sync(); await qq.sync(); await chatroom.sync() })()
  // 宿主的凭据服务可能晚于本插件就绪：就绪时重新同步一次 Telegram（令牌从 credentials 读取）。
  ctx.inject?.(['credentials'], (credCtx) => {
    credCtx.effect?.(() => { void (async () => { await telegram.resync(); await qq.resync(); await chatroom.sync() })() }, 'dsh-workbench: telegram credentials')
  })
  ctx.effect?.(() => {
    // GameBot body 是本插件拉起的子进程：宿主退出时同步结束它；插件卸载时等它真正退出。
    const offExit = installGamebotExitHook()
    return async () => {
      offExit()
      await components.dispose()
      try { await telegram.dispose() } catch {}
      try { await qq.dispose() } catch {}
      try { await map.dispose() } catch {}
      try { await gptImage.dispose() } catch {}
      try { await video.dispose() } catch {}
      try { await balance.dispose() } catch {}
      try { await calendar.dispose() } catch {}
      try { await notes.dispose() } catch {}
    try { await preCompactionHistory.dispose() } catch {}
      try { await companionCompaction.dispose() } catch {}
      try { await googleToolCap.dispose(); try { googleSchemas.dispose() } catch {} } catch {}
      try { await stickers.dispose() } catch {}
      try { await immersive.dispose() } catch {}
      try { await crossSessionMemory.dispose() } catch {}
      try { await proactiveSend.dispose() } catch {}
      try { await boards.dispose() } catch {}
      try { await onlineTables.dispose() } catch {}
      try { await cards.dispose() } catch {}
      try { await minecraftMembers.dispose() } catch {}
      try { await mcControl.dispose() } catch {}
      try { await chatroom.dispose() } catch {}
      try { await stopGamebotBody() } catch {}
    }
  }, 'dsh-workbench: components')

  ctx.effect?.(() => {
    const off = gatewayTrust.install()
    return async () => { off(); try { await gatewayTrust.flush() } catch {} gatewayTrust.dispose() }
  }, 'dsh-workbench: gateway-trust')

  const sessionControls = mountSessionControls(ctx, () => current)
  ctx.effect?.(() => () => sessionControls.dispose?.(), 'dsh-workbench: session-controls')

  // ── 设置页 API + 静态 assets（同源；目录里只放本仓库有权分发的文件）──
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => {
      const offApi = webCtx.webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      handler: async (req, res) => {
        try {
          const url = new URL(req.url ?? '/', 'http://local')
          const sub = url.pathname.slice(API_PREFIX.length) || '/'
          if (sub === '/online/status' && req.method === 'GET') {
            return sendJson(res, 200, { ok: true, ...onlineTables.state(), target: `http://${current.onlineTableHost || '127.0.0.1'}:${current.onlineTablePort || 18789}`, publicUrl: current.onlineTablePublicUrl || '' })
          }
          if (sub === '/online/check' && req.method === 'POST') {
            if (req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { ok: false, error: 'cross-site request refused' })
            await onlineTables.sync()
            if (onlineTables.state().status !== 'on') return sendJson(res, 409, { ok: false, error: onlineTables.state().detail })
            try {
              const address = String(current.onlineTablePublicUrl || '').replace(/\/$/, '') + '/health'
              const response = await fetch(address, { signal: AbortSignal.timeout(8000), redirect: 'error' })
              const health = await response.json()
              if (!response.ok || health.service !== 'online-table') throw new Error('公网入口没有返回联机桌面的健康状态，请检查映射目标与路径前缀。')
              return sendJson(res, 200, { ok: true, detail: '公网入口已连通联机桌面。' })
            } catch (error) { return sendJson(res, 400, { ok: false, error: `公网连接检查失败：${error.message}` }) }
          }
          if (sub === '/settings' && req.method === 'GET') {
            return sendJson(res, 200, { ok: true, persisted: settingsPersisted(), settingsFile: scope ? null : settingsFilePath(), secretMask: SECRET_MASK, showExperimental: showExperimental(), companionCompaction: companionPayload(), value: await qq.decorateSettings(await telegram.decorateSettings(maskSecrets(current), SECRET_MASK), SECRET_MASK) })
          }
          if (sub === '/settings' && req.method === 'POST') {
            if (req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { ok: false, error: 'cross-site request refused' })
            // Telegram 令牌：写进宿主凭据（credentials 引用），不进插件设置。
            const patch = unmaskPatch(await qq.absorbSecretPatch(await telegram.absorbSecretPatch(JSON.parse(await readBody(req) || '{}'), SECRET_MASK), SECRET_MASK))
            // 聊天室席位只经 PUT /chatroom/seats 改（表单回传的是旧快照）；旧版聊天室键（含密钥）不再接受。
            delete patch[CHATROOM_SEATS_KEY]
            delete patch[TELEGRAM_BOTS_KEY]
            if (Object.prototype.hasOwnProperty.call(patch, 'telegramConversationRoutes')) patch.telegramConversationRoutes = ''
            const syncedBots = syncAliasesIntoBots(current[TELEGRAM_BOTS_KEY], patch)
            if (syncedBots) patch[TELEGRAM_BOTS_KEY] = syncedBots
            delete patch.chatroomRules // 只经 PUT /chatroom/config 保存
            for (const k of LEGACY_CHATROOM_KEYS) delete patch[k]
            // 通道群 ID 与聊天室绑定互斥：只检查本次新加入的群，已有配置不阻挡其他设置的保存。
            if (typeof patch.telegramGroupIds === 'string') {
              const conflicts = await chatroom.roomConflictsFor(patch.telegramGroupIds)
              const before = new Set((await chatroom.roomConflictsFor(current.telegramGroupIds || '')).map((c) => c.roomId + '\u0000' + c.chatId))
              const added = conflicts.filter((c) => !before.has(c.roomId + '\u0000' + c.chatId))
              if (added.length) return sendJson(res, 409, { ok: false, error: roomConflictMessage(added) })
            }
            const localEnabled = pickLocalEnabled({ ...current, ...patch })
            const next = RuntimeSettingsSchema({ ...current, ...patch, ...localEnabled })
            // 启动门控：未安装 / 正在安装的组件不能从停用改为启用（builtin 组件不受限）。
            const blocked = await components.enableBlocked(current, next)
            if (blocked) return sendJson(res, 409, { ok: false, error: blocked })
            if (scope) {
              await scope.update({ ...patch, ...localEnabled })
              current = { ...scope.get(), ...pickLocalEnabled({ ...scope.get(), ...localEnabled }) }
            } else {
              current = { ...next, ...localEnabled }
              if (filePersist) {
                try {
                  await saveFileSettings(persistableSettings(current))
                } catch (error) {
                  ctx.logger?.warn?.('dsh-workbench: failed to write settings file', error)
                  return sendJson(res, 500, { ok: false, error: 'settings file write failed: ' + String(error && error.message || error) })
                }
              }
            }
            await chatroom.sync()
            if (roomSyncWanted(patch, current)) await mcRoom.sync(patch['gamebot-minecraftEnabled'] === true ? 'launch' : 'save')
            await refreshMcRoomSeats()
            await components.sync()
            await telegram.sync()
            await qq.sync()
            await map.sync()
            await gptImage.sync()
            await video.sync()
            await balance.sync()
            await calendar.sync()
            await notes.sync()
            await preCompactionHistory.sync()
            await companionCompaction.sync()
            await googleToolCap.sync()
            await stickers.sync()
            await immersive.sync()
            await crossSessionMemory.sync()
            await proactiveSend.sync()
            await boards.sync()
            await cards.sync()
            await onlineTables.sync()
            await minecraftMembers.sync()
            await mcControl.sync()
            return sendJson(res, 200, { ok: true, persisted: settingsPersisted(), settingsFile: scope ? null : settingsFilePath(), secretMask: SECRET_MASK, showExperimental: showExperimental(), companionCompaction: companionPayload(), value: await qq.decorateSettings(await telegram.decorateSettings(maskSecrets(current), SECRET_MASK), SECRET_MASK) })
          }
          if (sub === '/gamebot/minecraft/room' && req.method === 'GET') {
            return sendJson(res, 200, { ok: true, rooms: await mcRoom.rooms(), bound: String(current[MC_ROOM_KEY] || ''), last: mcRoom.last() })
          }
          if (sub === '/gamebot/minecraft/profiles' && req.method === 'GET') {
            try {
              await ensureProfilesStore(dataDir())
              return sendJson(res, 200, { ok: true, profiles: profileChoices(await listProfiles(dataDir())) })
            } catch {
              return sendJson(res, 200, { ok: true, profiles: [] })
            }
          }
          if (sub === '/gamebot/minecraft/profiles' && req.method === 'POST') {
            let body = {}
            try { body = JSON.parse((await readBody(req)) || '{}') } catch { return sendJson(res, 400, { ok: false, error: '请求不是 JSON' }) }
            try {
              await ensureProfilesStore(dataDir())
              const profile = await materializeProfile(String(body.templateId || 'profile_mc'), {
                name: body.name,
                provider: body.provider,
                model: body.model,
              }, dataDir())
              return sendJson(res, 200, { ok: true, profile: { id: profile.id, name: profile.name } })
            } catch (error) {
              const status = error instanceof ProfileError ? error.status : 400
              return sendJson(res, status, { ok: false, error: error?.message || '建立档案失败' })
            }
          }
          if (sub === '/components' && req.method === 'GET') {
            // 顺带探测已启动组件的连接（有缓存、不并发）；最多等 1.5 秒，没探完的下次请求再带上。
            await components.refreshConnections({ waitMs: 1500 })
            return sendJson(res, 200, {
              ok: true,
              toolsDir: toolsDir(),
              dataDir: dataDir(),
              localComponentsDir: localComponentsDir(),
              contributeCompareUrl: CONTRIBUTE_COMPARE_URL,
              components: [...await components.list(), await telegram.item(), await qq.item()],
              companionCompaction: companionPayload(),
            })
          }
          const addon = /^\/components\/([\w-]+)\/addon$/.exec(sub)
          if (addon && req.method === 'POST') {
            if (req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { ok: false, error: 'cross-site request refused' })
            const body = JSON.parse(await readBody(req) || '{}')
            const result = await components.installAddon(addon[1], body.project)
            return sendJson(res, 200, { ok: true, result, message: result.message, component: (await components.list()).find((c) => c.id === addon[1]) })
          }
          const action = /^\/components\/([\w-]+)\/(install|uninstall|cancel)$/.exec(sub)
          if (action && req.method === 'POST') {
            if (req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { ok: false, error: 'cross-site request refused' })
            const [, id, verb] = action
            if (verb === 'install') {
              const { component } = await components.install(id)
              return sendJson(res, 202, { ok: true, component })
            }
            if (verb === 'cancel') return sendJson(res, 200, { ok: true, component: await components.cancel(id) })
            return sendJson(res, 200, { ok: true, component: await components.uninstall(id) })
          }
          const contrib = /^\/components\/([\w-]+)\/contribute$/.exec(sub)
          if (contrib && req.method === 'GET') {
            const info = components.contribute(contrib[1])
            if (!info) return sendJson(res, 404, { ok: false, error: `${contrib[1]} 不是本地组件，或没有贡献信息` })
            return sendJson(res, 200, { ok: true, ...info })
          }
          if (sub === '/update/check' && (req.method === 'GET' || req.method === 'POST')) {
            const urlObj = new URL(req.url ?? '/', 'http://local')
            let force = urlObj.searchParams.get('force') === '1' || urlObj.searchParams.get('force') === 'true'
            if (req.method === 'POST') {
              if (req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { ok: false, error: 'cross-site request refused' })
              try {
                const body = JSON.parse(await readBody(req) || '{}')
                if (body && body.force) force = true
              } catch { /* ignore body parse */ }
            }
            const result = await checkForUpdate({ force, cfg: current })
            return sendJson(res, result.ok === false ? 502 : 200, result)
          }
          if (sub === '/update/apply' && req.method === 'POST') {
            if (req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { ok: false, error: 'cross-site request refused' })
            let targetVersion = undefined
            try {
              const body = JSON.parse(await readBody(req) || '{}')
              if (body && body.version) targetVersion = String(body.version)
            } catch { /* ignore */ }
            const started = startApplyUpdate({ targetVersion })
            return sendJson(res, 202, { ok: true, ...started })
          }
          if (sub === '/update/ignore' && req.method === 'POST') {
            if (req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { ok: false, error: 'cross-site request refused' })
            const body = JSON.parse(await readBody(req) || '{}')
            return sendJson(res, 200, ignoreVersion(body.version))
          }
          if (sub === '/update/status' && req.method === 'GET') {
            return sendJson(res, 200, { ok: true, job: getUpdateJob() })
          }
          if (sub === '/health') return sendJson(res, 200, { ok: true, name, persisted: settingsPersisted() })
          if (sub.startsWith('/balance/')) {
            // 余额查询：各服务商单独的密钥只经 /balance/config 保存；接口只返回「已配置」。
            const handled = await handleBalanceApi(req, res, sub, { sendJson, readBody, feature: balance, secretMask: SECRET_MASK, applyPatch: async (patch) => { await applyPatch(patch); await balance.sync() } })
            if (handled !== false) return
          }
          if (sub.startsWith('/video/')) {
            const handled = await handleVideoApi(req, res, sub, { sendJson, readBody, getConfig: () => current, feature: video, applyPatch, dataRoot: dataDir(), getTools: () => ctx.tools })
            if (handled !== false) return
          }
          if (sub.startsWith('/gpt-image/')) {
            const handled = await handleGptImageApi(req, res, sub, { sendJson, getConfig: () => current, feature: gptImage })
            if (handled !== false) return
          }
          if (sub === '/calendar' || sub.startsWith('/calendar/')) {
            const handled = await handleCalendarApi(req, res, sub, { sendJson, readBody, getConfig: () => current })
            if (handled !== false) return
          }
          if (sub === '/notes' || sub.startsWith('/notes/')) {
            const handled = await handleNotesApi(req, res, sub, { sendJson, readBody })
            if (handled !== false) return
          }
          if (sub === '/stickers' || sub.startsWith('/stickers/')) {
            const handled = await handleStickersApi(req, res, sub, { sendJson, readBody })
            if (handled !== false) return
          }
          if (sub === '/dsh/presets' && req.method === 'GET') {
            return sendJson(res, 200, { ok: true, ...await dshCatalog.presets() })
          }
          if (sub === '/dsh/llm-catalog' && req.method === 'GET') {
            return sendJson(res, 200, { ok: true, ...await llmCatalogPayload(dshCatalog) })
          }
          if (sub === '/dsh/efforts' && req.method === 'GET') {
            const q = url.searchParams
            return sendJson(res, 200, { ok: true, ...await reasoningEfforts(dshCatalog, q.get('provider') || '', q.get('model') || '') })
          }
          if (sub === '/channel-bindings' && req.method === 'GET') {
            const channel = url.searchParams.get('channel') || ''
            const account = url.searchParams.get('account') || ''
            if (channel !== 'telegram' && channel !== 'qq') return sendJson(res, 400, { ok: false, error: '未知通道' })
            const accounts = channel === 'telegram'
              ? resolveChannelAccounts(current).map((a) => ({ id: a.id, name: a.name, preset: a.preset || '', provider: a.provider || '', model: a.model || '' }))
              : (() => {
                const route = qqAccountRouteOf(current, Array.isArray(current.chatroomSeats) ? current.chatroomSeats : [])
                return [{ id: 'main', name: 'QQ', preset: route?.preset || current.qqPreset || '', provider: route?.provider || '', model: route?.model || '' }]
              })()
            const bindings = await listChannelBindings(channel, account)
            const sessions = await listSessionChoices({ includeArchived: url.searchParams.get('archived') === '1' })
            // A projection may be pruned while its durable binding still exists. Keep the current
            // value selectable so opening the panel can never silently clear that association.
            for (const binding of bindings) {
              if (!sessions.some((session) => session.id === binding.sessionId)) {
                sessions.push({ id: binding.sessionId, title: '当前绑定的会话（元数据不可用）', preset: binding.route?.preset || '', cwd: '', archived: false, lastPromptAt: 0, unavailable: true })
              }
            }
            return sendJson(res, 200, { ok: true, accounts, bindings, sessions })
          }
          if (sub === '/channel-bindings/rebind' && req.method === 'POST') {
            if (req.headers['sec-fetch-site'] === 'cross-site') return sendJson(res, 403, { ok: false, error: 'cross-site request refused' })
            const body = JSON.parse(await readBody(req) || '{}')
            // Both harnesses cache and persist the same file. Drain them before updating it.
            await Promise.all([telegram.pauseBindings(), qq.pauseBindings()])
            let result
            try {
              result = await rebindChannelConversation({
                key: body.key,
                sessionId: body.sessionId,
                seatPresetOf: (binding) => seatPresetFor(current, binding),
              })
            } finally {
              await Promise.all([telegram.refreshBindings(), qq.refreshBindings()])
            }
            // FileBindingStore is cached in a running harness. Restart only the affected channel after an atomic update.
            return sendJson(res, 200, { ok: true, ...result })
          }
          if (sub === '/telegram/bots' || sub.startsWith('/telegram/bots/')) {
            if (await telegram.handleApi(req, res, sub, { sendJson, readBody })) return
          }
          if (sub === '/telegram/dm-pending' || sub.startsWith('/telegram/dm-pending/')) {
            if (await telegram.handleDmApi(req, res, sub, { sendJson, readBody })) return
          }
          if (sub === '/qq/pending' || sub.startsWith('/qq/pending/')) {
            if (await qq.handlePendingApi(req, res, sub, { sendJson, readBody })) return
          }
          if (sub === '/chatroom' || sub.startsWith('/chatroom/')) {
            if (await chatroom.handleApi(req, res, sub, { sendJson, readBody })) return
          }
          if (sub === '/boards' || sub.startsWith('/boards/')) {
            const handled = await handleBoardsApi(req, res, sub, { sendJson, readBody, getConfig: () => current })
            if (handled !== false) return
          }
          if (sub === '/cards' || sub.startsWith('/cards/')) {
            const handled = await handleCardsApi(req, res, sub, { sendJson, readBody, getConfig: () => current })
            if (handled !== false) return
          }
          const filePreview = /^\/file-preview\/([a-f0-9]{32})$/.exec(sub)
          if (filePreview && (req.method === 'GET' || req.method === 'HEAD')) {
            if (req.headers['sec-fetch-site'] === 'cross-site') {
              res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
              res.end('cross-site request refused')
              return
            }
            return streamFilePreview(req, res, filePreview[1], { download: url.searchParams.get('download') === '1' })
          }
          if (sub.startsWith('/trust/')) {
            const handled = await gatewayTrust.handleApi(req, res, sub, { sendJson, readBody })
            if (handled !== false) return
          }
          if (sub.startsWith('/session')) {
            const handled = await handleSessionApi(ctx, sessionControls.circuit, req, res, sub, { sendJson, readBody, getConfig: () => current, sampling: sessionControls.sampling })
            if (handled !== false) return
          }
          if (sub === '/settings/pick-path' && req.method === 'POST') {
            await handlePathPick(req, res, { sendJson, readBody })
            return
          }
          if (sub === '/settings/download-proxy') {
            handleDownloadProxy(req, res, { sendJson })
            return
          }
          return sendJson(res, 404, { ok: false, error: 'not found' })
        } catch (error) {
          return sendJson(res, error?.status ?? 400, { ok: false, error: String(error?.message ?? error) })
        }
      },
    })
      const offAssets = webCtx.webServer.register({
        kind: 'prefix',
        path: ASSETS_PREFIX,
        handler: async (req, res) => {
          try {
            if (req.method !== 'GET' && req.method !== 'HEAD') {
              res.writeHead(405); res.end('method not allowed'); return
            }
            const url = new URL(req.url ?? '/', 'http://local')
            const sub = url.pathname.slice(ASSETS_PREFIX.length) || '/'
            if (sub === '/' || sub === '') { res.writeHead(404); res.end('not found'); return }
            if (req.method === 'HEAD') {
              // 只确认存在，不传内容
              const name = decodeURIComponent(sub).replace(/^\/+/, '')
              const full = resolve(join(pluginRoot(), 'assets'), name)
              const rel = relative(join(pluginRoot(), 'assets'), full)
              if (rel.startsWith('..') || !existsSync(full)) { res.writeHead(404); res.end(); return }
              const type = ASSET_TYPES[extname(full).toLowerCase()] || 'application/octet-stream'
              res.writeHead(200, { 'content-type': type, 'content-length': String(statSync(full).size), 'cache-control': 'public, max-age=86400' })
              res.end(); return
            }
            return sendAsset(res, sub)
          } catch (error) {
            res.writeHead(500); res.end(String(error?.message ?? error))
          }
        },
      })
      const offBoards = webCtx.webServer.register({
        kind: 'prefix',
        path: '/dsh-workbench/boards',
        handler: async (req, res) => {
          try {
            const url = new URL(req.url ?? '/', 'http://local')
            const sub = url.pathname.slice('/dsh-workbench/boards'.length) || '/'
            if (handleBoardsPage(req, res, sub)) return
            res.writeHead(404); res.end('not found')
          } catch (error) {
            res.writeHead(500); res.end(String(error?.message ?? error))
          }
        },
      })
      const offCards = webCtx.webServer.register({
        kind: 'prefix',
        path: '/dsh-workbench/cards',
        handler: async (req, res) => {
          try {
            const url = new URL(req.url ?? '/', 'http://local')
            const sub = url.pathname.slice('/dsh-workbench/cards'.length) || '/'
            if (handleCardsPage(req, res, sub)) return
            res.writeHead(404); res.end('not found')
          } catch (error) {
            res.writeHead(500); res.end(String(error?.message ?? error))
          }
        },
      })
      return () => { offApi?.(); offAssets?.(); offBoards?.(); offCards?.() }
    }, 'dsh-workbench: settings api')
  })

  // ── 多模态图片：mm_send_image。attachments 门控同原生 read_image ──
  ctx.inject(['attachments'], (imgCtx) => {
    imgCtx.tools.register(defineTool({
      name: 'mm_send_image',
      description: 'Send a local image file as a multimodal card in the chat. Pass an absolute or workspace-relative path to a png/jpg/webp/gif/bmp file; optionally set title and caption. Does not fetch remote URLs.',
      parameters: {
        path: { type: 'string', required: true, description: 'Local image file path (png/jpg/jpeg/webp/gif/bmp). Not a remote URL.' },
        title: { type: 'string', description: 'Optional card title (defaults to the file name).' },
        caption: { type: 'string', description: 'Optional caption shown under the image.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            path: { type: 'string', required: true },
            title: { type: 'string' },
            caption: { type: 'string' },
            image: IMAGE_VALUE_SCHEMA,
          },
        },
        render: (_args, value) => {
          // Model-facing only: DeepSeek Messages accepts text|image in tool-result.
          // type:'mm' → LlmError UNSUPPORTED_CONTENT ("user/tool-result content mm").
          const title = value.title || value.image.name || value.path
          const dims = value.image.mediaType + ', ' + value.image.width + 'x' + value.image.height + ' px, ' + value.image.bytes + ' bytes.'
          return [
            {
              type: 'text',
              text: 'Sent local image "' + title + '": ' + dims,
            },
            // Official attachment path (same as read_image): image block + attachmentId.
            { type: 'image', attachment: imageRef({ ...value.image, name: title }) },
          ]
        },
        presentationMeta: (_args, value) => {
          // UI-only replayable facts for MmCard (persisted on tool/result.meta; not in API history).
          const title = value.title || value.image.name || value.path
          const caption = value.caption
            || (value.image.mediaType + ', ' + value.image.width + 'x' + value.image.height + ' px, ' + value.image.bytes + ' bytes.')
          return {
            path: value.path,
            title,
            ...(value.caption ? { caption: value.caption } : {}),
            mm: mmImageBlock(value.image, { status: 'ready', title, caption }),
          }
        },
      },
      isConcurrencySafe: () => true,
      async execute(args) {
        const loaded = loadLocalImageFile(args.path)
        const title = String(args.title ?? '').trim() || loaded.name
        const captionRaw = String(args.caption ?? '').trim()
        const attachments = imgCtx.get('attachments')
        if (!attachments) throw new Error('no attachment service is mounted')
        const ref = await attachments.saveImage({
          data: loaded.data,
          mediaType: loaded.mediaType,
          name: loaded.name,
        })
        const width = Number(ref.width ?? loaded.width ?? 0) || 0
        const height = Number(ref.height ?? loaded.height ?? 0) || 0
        return {
          path: loaded.full,
          title,
          ...(captionRaw ? { caption: captionRaw } : {}),
          image: {
            attachmentId: String(ref.attachmentId),
            mediaType: ref.mediaType || loaded.mediaType,
            bytes: ref.bytes ?? loaded.bytes,
            width,
            height,
            ...(ref.name === undefined && !loaded.name ? {} : { name: ref.name || loaded.name }),
          },
        }
      },
    }))

    imgCtx.tools.register(defineTool({
      name: 'mm_send_file',
      description: 'Send a local file into this chat as a multimodal card. The DSH window previews it by type (image, video, audio, PDF, text; other types show a typed file card). On a Telegram session the same file is delivered as a document, up to 50MB. Pass an absolute or workspace-relative path. Does not fetch remote URLs. In a group, only an authorized user can call this.',
      parameters: {
        path: { type: 'string', required: true, description: 'Local file path. Not a remote URL. Maximum 50MB.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            path: { type: 'string', required: true },
            name: { type: 'string', required: true },
            bytes: { type: 'integer', required: true },
            mimeType: { type: 'string', required: true },
            previewKind: { type: 'string', required: true },
            previewId: { type: 'string', required: true },
            text: { type: 'string' },
            preview: { type: 'string' },
            attachmentId: { type: 'string', required: true },
            image: {
              type: 'object',
              additionalProperties: false,
              properties: {
                attachmentId: { type: 'string', required: true },
                mediaType: { type: 'string', required: true },
                bytes: { type: 'integer', required: true },
                width: { type: 'integer' },
                height: { type: 'integer' },
                name: { type: 'string' },
              },
            },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: 'Sent file "' + value.name + '" (' + value.bytes + ' bytes, ' + value.previewKind + ').',
        }],
        presentationMeta: (_args, value) => ({
          path: value.path,
          title: value.name,
          telegramFile: {
            ...(value.attachmentId ? { attachmentId: value.attachmentId } : {}),
            name: value.name,
            bytes: value.bytes,
            path: value.path,
          },
          mm: mmFileBlock(value),
        }),
      },
      isConcurrencySafe: () => true,
      async execute(args) {
        const loaded = loadLocalFile(args.path)
        const previewKind = classifyPreview(loaded.name)
        const previewId = registerFilePreview({
          path: loaded.full,
          name: loaded.name,
          mimeType: loaded.mimeType,
          bytes: loaded.bytes,
        })
        const extracted = extractContentPreview(loaded.data, loaded.name)
        const text = extracted?.text || textPreview(loaded.data, previewKind)
        const previewBody = {}
        if (extracted?.rows) previewBody.rows = extracted.rows
        if (extracted?.slides) previewBody.slides = extracted.slides
        const preview = Object.keys(previewBody).length ? JSON.stringify(previewBody) : ''
        const attachments = imgCtx.get('attachments')
        let attachmentId = ''
        let image
        if (previewKind === 'image' && attachments && typeof attachments.saveImage === 'function') {
          try {
            const ref = await attachments.saveImage({
              data: loaded.data,
              mediaType: loaded.mediaType,
              name: loaded.name,
            })
            const id = String(ref?.attachmentId ?? '').trim()
            if (id) {
              image = {
                attachmentId: id,
                mediaType: ref.mediaType || loaded.mimeType,
                bytes: Number(ref.bytes ?? loaded.bytes),
                width: Number(ref.width ?? 0) || 0,
                height: Number(ref.height ?? 0) || 0,
                ...(ref.name || loaded.name ? { name: ref.name || loaded.name } : {}),
              }
            }
          } catch { /* 图片附件存不下时，卡片改走预览地址 */ }
        }
        if (attachments && typeof attachments.saveFile === 'function') {
          try {
            const ref = await attachments.saveFile({ data: loaded.data, name: loaded.name })
            attachmentId = String(ref?.attachmentId ?? '').trim()
          } catch (error) {
            const code = error && error.code
            const message = String(error?.message ?? error)
            if (code !== 'ATTACHMENT_FILES_UNSUPPORTED' && !message.includes('verbatim files')) throw error
          }
        }
        return {
          path: loaded.full,
          name: loaded.name,
          bytes: loaded.bytes,
          mimeType: loaded.mimeType,
          previewKind,
          previewId,
          ...(text ? { text } : {}),
          ...(preview ? { preview } : {}),
          attachmentId,
          ...(image ? { image } : {}),
        }
      },
    }))
  })
}
