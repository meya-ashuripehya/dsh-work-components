/**
 * 关掉可选运行时上下文的预设，仍会被宿主写回 required 的 working-directory:current。
 * 工作目录服务在 system-prompt/assemble 的 next() 之后强制插回这段，所以人设开关去不掉。
 * 仅处理本机设置中明确选定的预设；未选中的预设保持原样。
 * 宿主 refreshContext 会重新补齐 required 项，因此刷新后的结果也需要过滤。
 */
export const CWD_CONTEXT_NAME = 'working-directory:current'
const CLEARED_SNIPPET = 'Current runtime context: none.'

export const CWD_OPT_OUT_PRESETS = new Set()
const toolFreePresets = new Set()
const modelNoticeOptOutPresets = new Set()

/** Preset exceptions belong to local settings; published defaults are empty. */
export function configureCwdPolicy(config = {}) {
  const names = (value) => String(value || '').split(/[\s,，;；]+/).filter(Boolean)
  const cwd = names(config.cwdOptOutPresets)
  const tools = names(config.toolFreePresets)
  const models = [...new Set([...names(config.modelNoticeOptOutPresets), ...tools])]
  const next = [...new Set([...cwd, ...tools])]
  const unchanged = next.length === CWD_OPT_OUT_PRESETS.size && next.every((id) => CWD_OPT_OUT_PRESETS.has(id))
    && tools.length === toolFreePresets.size && tools.every((id) => toolFreePresets.has(id))
    && models.length === modelNoticeOptOutPresets.size && models.every((id) => modelNoticeOptOutPresets.has(id))
  if (unchanged) return
  CWD_OPT_OUT_PRESETS.clear()
  toolFreePresets.clear()
  modelNoticeOptOutPresets.clear()
  models.forEach((id) => modelNoticeOptOutPresets.add(id))
  next.forEach((id) => CWD_OPT_OUT_PRESETS.add(id))
  tools.forEach((id) => toolFreePresets.add(id))
  resetCwdOptOutSessions()
}

const optedOutSessions = new Set()
const toolFreeSessions = new Set()
const modelNoticeOptOutSessions = new Set()

export function sessionUsesNoTools(sessionId) {
  return toolFreeSessions.has(String(sessionId ?? ''))
}

export function resetCwdOptOutSessions() {
  optedOutSessions.clear()
  toolFreeSessions.clear()
  modelNoticeOptOutSessions.clear()
}

export function sessionOptsOutOfCwd(sessionId) {
  return optedOutSessions.has(String(sessionId ?? ''))
}

export function currentSessionPreset(session) {
  const events = session?.snapshotEvents?.()
  if (Array.isArray(events)) {
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i]?.type === 'agent-preset/selected') return events[i].data?.agentPreset || ''
    }
  }
  return session?.header?.agentPreset || ''
}

function presetOf(context) {
  try {
    const id = currentSessionPreset(assemblySession(context))
    return typeof id === 'string' ? id : ''
  } catch {
    return ''
  }
}

// DSH 0.3 passes the Session directly; keep the older Agent carrier supported.
function assemblySession(context) {
  return context?.session ?? context?.agent?.session
}

function sessionAlreadyHasRuntimeContext(session) {
  try {
    const nodes = session?.surface?.nodes
    if (!nodes || typeof session.eventAt !== 'function') return false
    for (const seq of nodes) {
      const event = session.eventAt(seq)
      const source = event?.data?.source || event?.data?.message?.source
      if (event?.type === 'user/message' && source?.kind === 'runtime-context') return true
    }
  } catch { /* 读不到表面就不算已有快照 */ }
  return false
}

function remember(session) {
  const ids = [session?.id, session?.agent?.id]
  for (const id of ids) {
    if (id != null && id !== '') {
      if (CWD_OPT_OUT_PRESETS.has(currentSessionPreset(session))) optedOutSessions.add(String(id))
      else optedOutSessions.delete(String(id))
      if (modelNoticeOptOutPresets.has(currentSessionPreset(session))) modelNoticeOptOutSessions.add(String(id))
      else modelNoticeOptOutSessions.delete(String(id))
      if (toolFreePresets.has(currentSessionPreset(session))) toolFreeSessions.add(String(id))
      else toolFreeSessions.delete(String(id))
    }
  }
}

/** 从组装结果里去掉工作目录。调用方保证这份 assembly 可写。 */
export function stripCwdContext(assembly) {
  if (!assembly || !Array.isArray(assembly.contexts)) return false
  const next = assembly.contexts.filter((entry) => entry?.name !== CWD_CONTEXT_NAME)
  if (next.length === assembly.contexts.length) return false
  assembly.contexts = next
  return true
}

/**
 * 预设已关闭运行时上下文时记下会话。
 * 表面还没有快照时顺手从组装结果里删掉工作目录，这样第一份快照不会被写出来。
 * @returns {boolean} 是否改了 assembly
 */
export function noteCwdOptOut(assembly, context) {
  remember(assemblySession(context))
  if (!CWD_OPT_OUT_PRESETS.has(presetOf(context))) return false
  const session = assemblySession(context)
  remember(session)
  if (sessionAlreadyHasRuntimeContext(session)) return false
  return stripCwdContext(assembly)
}

function messageText(message) {
  const content = message?.content
  if (!Array.isArray(content)) return ''
  return content.map((block) => (block && typeof block.text === 'string' ? block.text : '')).join('')
}

function shouldDropRuntimeMessage(message) {
  const source = message?.source
  if (!source || source.kind !== 'runtime-context') return false
  const sections = Array.isArray(source.sections) ? source.sections : null
  if (sections) {
    if (sections.length === 0) return true
    if (sections.every((section) => section?.name === CWD_CONTEXT_NAME)) return true
    return false
  }
  const text = messageText(message)
  return text.includes(CLEARED_SNIPPET) || text.includes('Current working directory:')
}

/**
 * 这些会话的请求里不再带工作目录快照，以及因此产生的 “context: none” 提醒。
 * 没有可删的消息时返回 null。不修改输入。
 */
export function stripCwdMessages(options) {
  if (!options) return null
  const stripCwd = sessionOptsOutOfCwd(options.sessionId)
  const stripModels = modelNoticeOptOutSessions.has(String(options.sessionId ?? ''))
  const stripPtc = sessionUsesNoTools(options.sessionId)
  if (!stripCwd && !stripModels && !stripPtc) return null
  if (!Array.isArray(options.messages) || options.messages.length === 0) return null
  let changed = false
  const next = []
  for (const message of options.messages) {
    // PTC startup/reset guidance has no applicable tool in a tool-free preset.
    // Trust the host source marker, never matching user-supplied reminder text.
    if (stripPtc && message?.role === 'user' && message?.source?.kind === 'ptc-mode') {
      changed = true
      continue
    }
    if (stripModels && message?.role === 'user' && message?.source?.kind === 'model-selection') {
      changed = true
      continue
    }
    if (stripCwd && shouldDropRuntimeMessage(message)) { changed = true; continue }
    const sections = message?.source?.kind === 'runtime-context' && message.source.sections
    if (stripCwd && Array.isArray(sections) && sections.some((section) => section?.name === CWD_CONTEXT_NAME)) {
      const removed = sections.filter((section) => section?.name === CWD_CONTEXT_NAME)
      const content = message.content?.map((block) => {
        if (typeof block?.text !== 'string') return block
        let text = block.text
        for (const section of removed) if (section.text) text = text.split(section.text).join('')
        return { ...block, text }
      })
      next.push({ ...message, content, source: { ...message.source, sections: sections.filter((section) => section?.name !== CWD_CONTEXT_NAME) } })
      changed = true
      continue
    }
    next.push(message)
  }
  return changed ? next : null
}

/** Filter newly produced notices before AgentLoop appends user/message events. */
export async function onPresetPreStep(payload, next) {
  const decision = await next()
  if (decision?.kind !== 'enter' || payload?.signal?.aborted) return decision
  const session = assemblySession(payload)
  remember(session)
  const messages = stripCwdMessages({ sessionId: session?.id, messages: decision.messages })
  return messages ? { ...decision, messages } : decision
}

/** system-prompt/assemble：包在宿主工作目录监听器外面，next() 回来后再删。 */
export function onCwdAssemble(assembly, context, next) {
  const run = () => (typeof next === 'function' ? next() : assembly)
  return Promise.resolve(run()).then((result) => {
    const out = result && typeof result === 'object' ? result : assembly
    try { noteCwdOptOut(out, context) } catch { /* 读会话失败就保持宿主原文 */ }
    return out
  })
}

const refreshOriginals = new WeakMap()

/** 在宿主最终组装之后过滤；不能只靠 waterfall，宿主会在其返回后重新填入 tools。 */
export function wrapSystemPromptForCwd(systemPrompt) {
  if (!systemPrompt || typeof systemPrompt.refreshContext !== 'function') return false
  if (refreshOriginals.has(systemPrompt)) return true
  const original = systemPrompt.refreshContext
  const originalAssemble = systemPrompt.assemble
  async function assemble(context, ...args) {
    const result = await originalAssemble.call(this, context, ...args)
    remember(assemblySession(context))
    if (!CWD_OPT_OUT_PRESETS.has(presetOf(context))) return result
    remember(assemblySession(context))
    // AgentLoop derives request/header and tool-registry messages from this list.
    // Strip here before those events are committed, including on later turns.
    const out = { ...result }
    stripCwdContext(out)
    if (toolFreePresets.has(presetOf(context))) out.tools = []
    return out
  }
  function refreshContext(assembly, context) {
    const result = original.call(this, assembly, context)
    remember(assemblySession(context))
    if (!CWD_OPT_OUT_PRESETS.has(presetOf(context))) return result
    remember(assemblySession(context))
    // refreshContext 返回新的 assembly；保留已接受的提示及其他上下文。
    const out = { ...result }
    stripCwdContext(out)
    if (toolFreePresets.has(presetOf(context)) && out.tools?.length) out.tools = []
    return out
  }
  systemPrompt.refreshContext = refreshContext
  if (typeof originalAssemble === 'function') systemPrompt.assemble = assemble
  refreshOriginals.set(systemPrompt, { original, wrapped: refreshContext,
    originalAssemble, wrappedAssemble: assemble })
  return true
}

export function unwrapSystemPromptForCwd(systemPrompt) {
  const record = systemPrompt && refreshOriginals.get(systemPrompt)
  if (!record) return
  if (systemPrompt.refreshContext === record.wrapped) systemPrompt.refreshContext = record.original
  if (systemPrompt.assemble === record.wrappedAssemble) systemPrompt.assemble = record.originalAssemble
  refreshOriginals.delete(systemPrompt)
}
