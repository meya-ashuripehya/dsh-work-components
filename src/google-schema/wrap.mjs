/**
 * 发出前折叠工具参数里的 draft-04 元组 items: [...]。
 * DeepSeek 对 mcp__deepslate__render_blocks 的 size 会回 HTTP 400：
 * items 必须是 boolean 或 object，不能是 [{"type":"number"}, ...]。
 * Gemini / Vertex / xAI / Claude 同样拒绝这种写法。
 * 宿主主循环经 llm.stream / prepareCall / streamWithRegistration 把请求交给适配器。
 * deepseek-flash 的 model.toolUpdate 有值时，适配器丢掉 options.tools，
 * 改发 toolHistory.tools / updates[].additions（projectToolUpdates）。
 * 只改 options.tools 时，HTTP 正文里的 size.items 仍是三元数组。
 * 净化逻辑只复用 chatroom/schema-sanitize.mjs。
 */
import { sanitizeToolHistory, sanitizeToolSchemas } from '../chatroom/schema-sanitize.mjs'
import { configureCwdPolicy, onCwdAssemble, onPresetPreStep, stripCwdMessages, wrapSystemPromptForCwd, unwrapSystemPromptForCwd, sessionUsesNoTools } from '../host-context/cwd.mjs'
import { withoutToolDeclarations } from '../host-context/tool-free.mjs'
import { stripControlMessages } from '../session-controls/request.mjs'
import { installMultipartImageUploadGuard } from '../host-context/multipart.mjs'

const STREAM_FLAG = '__dshGoogleSchemaSanitize'
const originals = new WeakMap()

/** 服务商 id 含 google / gemini / vertex（含 google-vision 等转接，它们仍把 schema 交给 Gemini）。 */
export function isGoogleFamilyProvider(provider) {
  const p = String(provider ?? '').toLowerCase()
  return p.includes('google') || p.includes('gemini') || p.includes('vertex')
}

function requestTools(options) {
  if (!options || typeof options !== 'object') return null
  if (!Array.isArray(options.tools) || options.tools.length === 0) return null
  return options.tools
}

function requestMessages(options) {
  const cwd = stripCwdMessages(options)
  return stripControlMessages(cwd || options.messages) || cwd
}

/** 复制请求并净化 tools 与 toolHistory。两者都没有时返回原引用。不修改输入。任何服务商都折叠元组 items。 */
export function sanitizeGoogleRequest(options) {
  if (!options || typeof options !== 'object') return options
  if (sessionUsesNoTools(options.sessionId)) options = withoutToolDeclarations(options)
  const tools = requestTools(options)
  const history = sanitizeToolHistory(options.toolHistory)
  const messages = requestMessages(options)
  if (!tools && history === options.toolHistory && !messages) return options
  const next = { ...options }
  if (tools) next.tools = sanitizeToolSchemas(tools)
  if (history !== options.toolHistory) next.toolHistory = history
  if (messages) next.messages = messages
  return next
}

/**
 * 就地替换 options.tools / toolHistory（llm/stream 瀑布的最终回调闭包住原对象，只能改这个对象）。
 * 冻结对象会抛错，由调用方吞掉；方法包装会先复制，不依赖这里。
 */
export function applyGoogleToolSanitize(options) {
  if (!options || typeof options !== 'object') return false
  let changed = false
  if (sessionUsesNoTools(options.sessionId)) {
    const stripped = withoutToolDeclarations(options)
    options.tools = stripped.tools
    if (stripped.toolHistory) options.toolHistory = stripped.toolHistory
    if (stripped.messages) options.messages = stripped.messages
    changed = true
  }
  const tools = requestTools(options)
  if (tools) {
    options.tools = sanitizeToolSchemas(tools)
    changed = true
  }
  const history = sanitizeToolHistory(options.toolHistory)
  if (history !== options.toolHistory) {
    options.toolHistory = history
    changed = true
  }
  const messages = requestMessages(options)
  if (messages) {
    options.messages = messages
    changed = true
  }
  return changed
}

function wrapPreparedStream(prepared) {
  if (!prepared || typeof prepared.stream !== 'function') return prepared
  if (prepared.stream[STREAM_FLAG]) return prepared
  const prev = prepared.stream
  function stream(options) {
    return prev.call(this, sanitizeGoogleRequest(options))
  }
  stream[STREAM_FLAG] = true
  const next = { ...prepared, stream }
  return Object.isFrozen(prepared) ? Object.freeze(next) : next
}

/**
 * 包住一个 LlmRuntime：stream、prepareCall().stream、streamWithRegistration
 * 在进入适配器前折叠 tools 与 toolHistory 里的元组 items。
 * 宿主 prepared.stream 内部调用的是 this.streamWithRegistration，不经过 llm.stream。
 * 已包装过则不再套一层。返回是否因此处于已包装状态。
 */
export function wrapLlmForGoogleSchemas(llm) {
  if (!llm || typeof llm !== 'object') return false
  let did = false
  if (typeof llm.stream === 'function' && !llm.stream[STREAM_FLAG]) {
    const prev = llm.stream
    function stream(options) {
      return prev.call(this, sanitizeGoogleRequest(options))
    }
    stream[STREAM_FLAG] = true
    llm.stream = stream
    const rec = originals.get(llm) || {}
    if (!rec.stream) rec.stream = prev
    originals.set(llm, rec)
    did = true
  }
  if (typeof llm.prepareCall === 'function' && !llm.prepareCall[STREAM_FLAG]) {
    const prev = llm.prepareCall
    async function prepareCall(config, signal) {
      const prepared = await prev.call(this, sanitizeGoogleRequest(config), signal)
      return wrapPreparedStream(prepared)
    }
    prepareCall[STREAM_FLAG] = true
    llm.prepareCall = prepareCall
    const rec = originals.get(llm) || {}
    if (!rec.prepareCall) rec.prepareCall = prev
    originals.set(llm, rec)
    did = true
  }
  if (typeof llm.streamWithRegistration === 'function' && !llm.streamWithRegistration[STREAM_FLAG]) {
    const prev = llm.streamWithRegistration
    function streamWithRegistration(options, prepared) {
      return prev.call(this, sanitizeGoogleRequest(options), prepared)
    }
    streamWithRegistration[STREAM_FLAG] = true
    llm.streamWithRegistration = streamWithRegistration
    const rec = originals.get(llm) || {}
    if (!rec.streamWithRegistration) rec.streamWithRegistration = prev
    originals.set(llm, rec)
    did = true
  }
  return did || !!(llm.stream?.[STREAM_FLAG] || llm.prepareCall?.[STREAM_FLAG] || llm.streamWithRegistration?.[STREAM_FLAG])
}

/** 仅当当前方法仍是本模块包上去的那一层时还原。 */
export function unwrapLlmForGoogleSchemas(llm) {
  const rec = llm ? originals.get(llm) : null
  if (!rec) return
  if (llm.stream?.[STREAM_FLAG] && rec.stream) llm.stream = rec.stream
  if (llm.prepareCall?.[STREAM_FLAG] && rec.prepareCall) llm.prepareCall = rec.prepareCall
  if (llm.streamWithRegistration?.[STREAM_FLAG] && rec.streamWithRegistration) llm.streamWithRegistration = rec.streamWithRegistration
  originals.delete(llm)
}

function service(ctx, name) {
  try {
    if (typeof ctx?.get === 'function') {
      const v = ctx.get(name)
      if (v != null) return v
    }
  } catch { /* 服务未就绪 */ }
  try { return ctx?.[name] ?? null } catch { return null }
}

function onLlmStream(options, next) {
  try { applyGoogleToolSanitize(options) } catch { /* 冻结的 options 改不了；方法包装会另复制一份 */ }
  return typeof next === 'function' ? next() : undefined
}

/**
 * 插件生命周期：包住看得到的 llm（含 compaction 引擎上的那份），并监听 llm/stream。
 * sync 可重复调用（陪伴压缩等稍后替换 stream 时再包一层）。
 */
export function createGoogleSchemaGuard(ctx, getConfig = () => ({})) {
  const log = ctx?.logger
  const wrapped = new Set()
  const promptServices = new Set()
  let disposed = false
  let releaseUploadGuard = null
  let offStream = null
  let offAssemble = null
  let offPreStep = null
  let offAgentCreated = null
  let offAgentDisposed = null
  const agentHooks = new Map()
  let injectFork = null
  let promptFork = null
  let announced = false

  function consider(llm) {
    if (disposed || !llm) return false
    const ok = wrapLlmForGoogleSchemas(llm)
    if (ok) wrapped.add(llm)
    return ok
  }

  function announce() {
    if (announced) return
    announced = true
    log?.info?.('dsh-workbench: 工具参数里的元组 items 会在发出前折叠')
  }

  function attachAgent(agent) {
    if (!agent || agentHooks.has(agent) || typeof agent.ctx?.on !== 'function') return
    // Agent setup installs model-selection's prepend listener. Install afterwards,
    // so our post-next filter surrounds its newly generated notice as well.
    const off = agent.ctx.on('agent/pre-step', onPresetPreStep, { prepend: true })
    if (typeof off === 'function') agentHooks.set(agent, off)
  }

  function releaseAgent(agent) {
    agentHooks.get(agent)?.()
    agentHooks.delete(agent)
  }

  function sync() {
    if (disposed) return
    configureCwdPolicy(getConfig())
    if (typeof ctx?.on === 'function' && !offPreStep) {
      offPreStep = ctx.on('agent/pre-step', onPresetPreStep, { prepend: true }) || true
      offAgentCreated = ctx.on('agent/created', ({ agent }) => attachAgent(agent))
      offAgentDisposed = ctx.on('agent/disposed', ({ agent }) => releaseAgent(agent))
    }
    const agents = service(ctx, 'agents')
    for (const agent of agents?.list?.() || []) attachAgent(agent)
    if (!releaseUploadGuard) releaseUploadGuard = installMultipartImageUploadGuard()
    const systemPrompt = service(ctx, 'systemPrompt')
    if (wrapSystemPromptForCwd(systemPrompt)) promptServices.add(systemPrompt)
    if (!promptFork && typeof ctx?.inject === 'function') {
      promptFork = ctx.inject(['systemPrompt'], (sub) => {
        if (disposed) return
        const prompt = service(sub, 'systemPrompt')
        if (wrapSystemPromptForCwd(prompt)) promptServices.add(prompt)
      }) || true
    }
    if (consider(service(ctx, 'llm'))) announce()
    try {
      const engine = service(ctx, 'compaction')
      if (consider(engine?.ctx?.llm)) announce()
    } catch { /* compaction 未就绪 */ }
    if (!offAssemble && typeof ctx?.on === 'function') {
      try {
        const off = ctx.on('system-prompt/assemble', onCwdAssemble, { prepend: true })
        offAssemble = typeof off === 'function' ? off : true
      } catch (error) {
        log?.warn?.('dsh-workbench: cwd context strip cannot hook system-prompt/assemble', error?.name || 'error')
      }
    }
    if (!offStream && typeof ctx?.on === 'function') {
      try {
        const off = ctx.on('llm/stream', onLlmStream)
        offStream = typeof off === 'function' ? off : true
        announce()
      } catch (error) {
        log?.warn?.('dsh-workbench: google schema sanitize cannot hook llm/stream', error?.name || 'error')
      }
    }
    if (!injectFork && typeof ctx?.inject === 'function') {
      try {
        injectFork = ctx.inject(['llm', 'compaction'], (sub) => {
          if (disposed) return
          if (consider(service(sub, 'llm'))) announce()
          try {
            if (consider(service(sub, 'compaction')?.ctx?.llm)) announce()
          } catch { /* ignore */ }
        }) || true
      } catch (error) {
        log?.warn?.('dsh-workbench: google schema sanitize inject failed', error?.name || 'error')
      }
    }
  }

  return {
    sync,
    dispose() {
      disposed = true
      releaseUploadGuard?.()
      releaseUploadGuard = null
      if (typeof offStream === 'function') { try { offStream() } catch { /* ignore */ } }
      if (typeof offAssemble === 'function') { try { offAssemble() } catch { /* ignore */ } }
      for (const off of [offPreStep, offAgentCreated, offAgentDisposed]) {
        if (typeof off === 'function') { try { off() } catch { /* ignore */ } }
      }
      for (const agent of agentHooks.keys()) releaseAgent(agent)
      offPreStep = offAgentCreated = offAgentDisposed = null
      offStream = null
      offAssemble = null
      for (const llm of wrapped) unwrapLlmForGoogleSchemas(llm)
      wrapped.clear()
      for (const systemPrompt of promptServices) unwrapSystemPromptForCwd(systemPrompt)
      promptServices.clear()
      try { promptFork?.dispose?.() } catch { /* ignore */ }
      promptFork = null
      try { injectFork?.dispose?.() } catch { /* ignore */ }
      injectFork = null
    },
  }
}
