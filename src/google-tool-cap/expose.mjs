/** 按注册来源收敛工具声明，保留外部工具与会话已加载的能力。 */

export const VERTEX_FUNCTION_DECLARATIONS_CAP = 512

/** Providers that undefer everything (toolUpdate undefined) and hit Vertex/Gemini 512. */
export function isGoogleToolCapProvider(provider) {
  const p = String(provider || '').toLowerCase()
  return p === 'google' || p === 'google-vertex' || p === 'google-gemini' || p.startsWith('google-')
}

export function isMcpToolName(name) {
  return /^mcp__/i.test(String(name || ''))
}

/**
 * Collect tool names already referenced in the request transcript (so multi-step
 * calls keep working after we shrink the declaration set).
 * @param {Array<{role?:string, content?:any}>} [messages]
 */
export function historyUsedToolNames(messages) {
  const out = new Set()
  if (!Array.isArray(messages)) return out
  for (const m of messages) {
    const c = m?.content
    if (!Array.isArray(c)) continue
    for (const b of c) {
      if (!b || typeof b !== 'object') continue
      if (b.type === 'toolCall' || b.type === 'tool-call' || b.type === 'functionCall' || b.type === 'function_call') {
        const n = b.name || b.toolName || b.function?.name
        if (typeof n === 'string' && n) out.add(n)
      }
      if (b.type === 'toolResult' || b.type === 'tool-result' || b.type === 'functionResponse') {
        const n = b.name || b.toolName
        if (typeof n === 'string' && n) out.add(n)
      }
    }
  }
  return out
}

/**
 * Final safety: never return more than cap tools for a google* provider in
 * discovery mode (core-alone overflow, bad pins, etc.).
 */
export function assertUnderCap(tools, cap = VERTEX_FUNCTION_DECLARATIONS_CAP) {
  if (!Array.isArray(tools) || tools.length <= cap) return tools
  return tools.slice(0, cap)
}

/** 只收敛明确属于本插件的声明，其它来源保持顺序且不受数量裁剪。 */
export function selectExposedTools({
  tools, provider, cap = VERTEX_FUNCTION_DECLARATIONS_CAP, pins = [], historyUsed = [],
  findToolsSchema = null, findToolsName = 'find_tools', isOwned = () => false,
} = {}) {
  const list = Array.isArray(tools) ? tools : []
  const owned = list.filter((t) => t.name !== findToolsName && isOwned(t.name))
  if (!owned.length) return { tools: list, mode: 'passthrough', dropped: 0, kept: list.length }
  const external = list.filter((t) => t.name !== findToolsName && !isOwned(t.name))
  const finder = list.find((t) => t.name === findToolsName) || findToolsSchema
  const requested = new Set([...pins, ...historyUsed])
  // Google 的声明上限仅约束本插件可追加的数量，绝不以兜底裁剪误删外部工具。
  const room = isGoogleToolCapProvider(provider) ? Math.max(0, cap - external.length - (finder ? 1 : 0)) : Infinity
  const selected = owned.filter((t) => requested.has(t.name)).slice(0, room)
  const selectedNames = new Set(selected.map((t) => t.name))
  const exposed = list.filter((t) => t.name === findToolsName || !isOwned(t.name) || selectedNames.has(t.name)).map((t) => {
    if (!isOwned(t.name) || t.deferLoading !== true) return t
    // find_tools 已经完成发现；已选工具应立即可调用，不能继续等待宿主的延迟发现。
    const active = { ...t }
    delete active.deferLoading
    return active
  })
  if (finder && !exposed.some((t) => t.name === findToolsName)) exposed.push(finder)
  return { tools: exposed, mode: 'discovery', dropped: owned.length - selected.length, kept: exposed.length }
}
