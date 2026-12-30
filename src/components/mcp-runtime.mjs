import { mountPlugin, pluginReady } from '../cordis-compat.mjs'
import {join} from 'node:path'
import {pluginRoot} from '../tools.mjs'

export function legacyStdioConfig(input) {
  if(input.transport!=='stdio')return input
  return {...input,command:process.execPath,
    args:[join(pluginRoot(),'lib','mcp-stdio-bridge.mjs'),input.command,...(input.args||[])],
    env:{...input.env,DSH_WORK_COMPONENTS_MCP_CHILD_ELECTRON:input.env?.ELECTRON_RUN_AS_NODE||'',
      ...(process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{})}}
}

/** Runtime-managed MCP servers use the host's public lifecycle API when available. */
export function createMcpRuntime(ctx, plugin) {
  // The built-in MCP manager also provides this service. Keep ours below this
  // plugin's own service scope, while sharing tools and the remaining services.
  const host = typeof plugin.McpClientHost === 'function' ? new plugin.McpClientHost(ctx.isolate('mcpClientHost')) : null
  return {
    mount(input) {
      // Bound initial negotiation independently of potentially long-running tools.
      const config = { startupTimeoutMs: 30000, ...input }
      if (host) {
        const instance = host.mount(host.validate(legacyStdioConfig(config), ['dsh-work-components', input.serverName]))
        return {
          ready: instance.ready,
          async dispose() {
            const result = await instance.dispose()
            if (result && (!result.closeConfirmed || result.cleanupError)) {
              throw new Error(result.cleanupError || 'MCP 上一次连接尚未完成清理，请重启 DSH')
            }
          },
        }
      }
      const fiber = mountPlugin(ctx, plugin, config)
      return { dispose: () => fiber.dispose(), ready: pluginReady(fiber).then(() => null) }
    },
  }
}

/** Connection failures must remain visible instead of looking like an endless startup. */
export function mcpConnectionIssue(status) {
  if (!status || status.state === 'connected') return null
  const detail = status.lastError || ({
    connecting: 'MCP 正在握手并读取工具列表',
    reconnecting: 'MCP 连接中断，正在重连',
    closed: 'MCP 连接已关闭',
    failed: 'MCP 启动失败',
    'waiting-credentials': 'MCP 等待凭据',
    'waiting-authorization': 'MCP 等待授权',
  }[status.state] || 'MCP 尚未连接')
  return { state: status.state === 'connecting' ? 'checking' : 'mcp-down', detail, via: 'mcp-client' }
}
