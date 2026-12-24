import {
  OFF,
  npmLaunch,
  installNpmTool,
  managedNpmEntry,
  appRunning,
  noAppFor,
  mcpToolNames,
  result,
  toolsDir,
} from '../../component-sdk.mjs';

export const id = 'aftereffects';

const TITLE = 'After Effects';
const SERVER_NAME = 'aftereffects';
const UPSTREAM_URL = 'https://github.com/Yavinesh2025/ae-mcp-pro';
const DEFAULT_PACKAGE = 'ae-mcp-pro@1.0.0';
const DEFAULT_TOOL_TIMEOUT_MS = 180000;

const SUMMARY =
  '经 AE MCP Pro（ae-mcp-pro，MIT，stdio）控制本机 Adobe After Effects：216 个工具覆盖工程、合成、图层、关键帧／表达式、效果、文字、形状与遮罩、3D／音频、渲染与预览。可选参数：aftereffectsPackage（默认 ae-mcp-pro@1.0.0）、aftereffectsAePath（非默认安装路径，AE_PATH）、aftereffectsTransport（auto/panel/direct）、aftereffectsToolTimeoutMs（默认 180000）与 nodePath；默认直连不需要在 AE 内安装面板。';

export const meta = {
  id,
  title: TITLE,
  maturity: 'verified',
  verificationEvidence: 'docs/aftereffects.md',
  group: '工作组件',
  url: UPSTREAM_URL,
  serverName: SERVER_NAME,
  summary: SUMMARY,
};

export const app = {
  name: 'Adobe After Effects',
  exe: 'AfterFX.exe',
  // listProcesses() 返回小写且已去掉 .exe 的名称；macOS 的应用进程名可能带年份。
  match: /^(afterfx|after effects( \d{4})?|adobe after effects( \d{4})?)$/,
};

function packageSpec(cfg) {
  return String(cfg?.aftereffectsPackage ?? '').trim() || DEFAULT_PACKAGE;
}

function transportOf(cfg) {
  const value = String(cfg?.aftereffectsTransport ?? '').trim().toLowerCase();
  return value === 'panel' || value === 'direct' || value === 'auto' ? value : 'auto';
}

function toolTimeoutOf(cfg) {
  const value = Number(cfg?.aftereffectsToolTimeoutMs);
  if (!Number.isFinite(value)) return DEFAULT_TOOL_TIMEOUT_MS;
  return Math.min(1800000, Math.max(10000, Math.round(value)));
}

/**
 * 自动状态检查必须保持静默：只读取进程列表和 MCP 工具目录。
 * 上游 bridge_status 会执行 live ping；direct 模式通过 AfterFX.exe -r
 * 启动脚本，即使 windowsHide=true 也可能激活已有 AE 窗口。
 * 因此自动轮询绝不调用 bridge_status 或其他 AE 工具。需要验证脚本执行
 * 时，由用户或 Agent 显式调用 bridge_status；此处不宣称已验证 live ping。
 */
export async function probe(ctx) {
  if (!appRunning(await ctx.procs(), app)) return noAppFor(app);
  const names = mcpToolNames(ctx.tools, SERVER_NAME);
  if (names === null) {
    return result('checking', 'After Effects 正在运行，但无法读取 MCP 工具目录', 'process+tools');
  }
  if (!names.includes('mcp__aftereffects__bridge_status')) {
    return result('mcp-down', 'After Effects 正在运行，但 MCP 工具尚未就绪', 'process+tools');
  }
  return result(
    'connected',
    'After Effects 正在运行，MCP 已挂载（' + names.length + ' 个工具；静默检查，未执行 AE 脚本）',
    'process+tools',
  );
}

function spec(cfg) {
  return packageSpec(cfg);
}

function installed(cfg) {
  return Boolean(managedNpmEntry(id, spec(cfg)));
}

function install(cfg, task, hooks) {
  return installNpmTool(component, cfg, task, hooks);
}

function launch(cfg) {
  if (cfg?.aftereffectsEnabled !== true) return OFF;

  const env = { AE_MCP_TRANSPORT: transportOf(cfg) };
  const aePath = String(cfg?.aftereffectsAePath ?? '').trim();
  if (aePath) env.AE_PATH = aePath;

  // npmLaunch 走宿主托管的 tools/aftereffects（管理器在未安装时不会调用 launch）。
  return npmLaunch(component, cfg, [], env, {
    toolCallTimeoutMs: toolTimeoutOf(cfg),
  });
}

function note(cfg) {
  return [
    `上游 AE MCP Pro：${UPSTREAM_URL}（MIT；当前 npm 包为 ae-mcp-pro，Node.js 18+，After Effects 2024+）。`,
    `Windows 11 / AE 26.0 已实测连接、动画制作、保存和渲染；macOS 尚未验证。首次使用请在设置页点击「下载安装」；仅安装时会写入 ${toolsDir()} 下的 aftereffects 目录。`,
    '自动状态检查只读取进程和工具注册，不发送 AE 脚本；显式调用工具时，auto/direct 桥接仍可能激活 AE。Windows：在 After Effects 顶部菜单选择「编辑 → 首选项 → 脚本和表达式」（左侧列表最下面），在右侧顶部「应用程序脚本」分组勾选第一项「允许脚本写入文件和访问网络」，然后点「确定」。macOS：After Effects → 设置 → 脚本和表达式。',
    `设置参数：aftereffectsPackage=npm 包名（默认 ${DEFAULT_PACKAGE}）；aftereffectsAePath=自定义 AfterFX.exe 或 Support Files 路径（AE_PATH，留空自动探测）；aftereffectsTransport=auto|panel|direct（AE_MCP_TRANSPORT，默认 auto；direct 无需在 AE 打开面板）；aftereffectsToolTimeoutMs=单次工具调用超时毫秒（默认 ${DEFAULT_TOOL_TIMEOUT_MS}，范围 10000–1800000）；nodePath=Node.js 可执行文件路径。`,
  ].join(' ');
}

export const component = {
  id,
  label: TITLE,
  maturity: 'verified',
  verificationEvidence: 'docs/aftereffects.md',
  url: UPSTREAM_URL,
  serverName: SERVER_NAME,
  summary: SUMMARY,
  keys: [
    'aftereffectsEnabled',
    'aftereffectsPackage',
    'aftereffectsAePath',
    'aftereffectsTransport',
    'aftereffectsToolTimeoutMs',
    'nodePath',
  ],
  runtime: 'node',
  spec,
  bin: 'ae-mcp-pro',
  installed,
  install,
  launch,
  note,
};

export default component;
