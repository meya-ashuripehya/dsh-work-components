/** 所有模型按需加载本插件工具；同时覆盖普通、prepared 和增量声明请求路径。 */
import {
  selectExposedTools,
  historyUsedToolNames,
  isGoogleToolCapProvider,
} from './expose.mjs'
import { SESSION_FIND_TOOLS } from './find-tools.mjs'
import { sanitizeToolSchemas } from '../chatroom/schema-sanitize.mjs'
import { withoutToolDeclarations } from '../host-context/tool-free.mjs'

const WRAP_FLAG = '__dshGoogleToolCapWrap'
const DEPS_FLAG = '__dshToolDiscoveryDeps'

function preserveAgentLoopMark(original, next, markAgentLoopRequest) {
  if (!next || next === original || typeof markAgentLoopRequest !== 'function') return next
  try { markAgentLoopRequest(next) } catch {}
  return next
}

function discoveryEnabled(deps) {
  const v = deps?.isEnabled
  if (typeof v === 'function') {
    try { return v() !== false } catch { return true }
  }
  if (v === false) return false
  return true
}

/** Rough UTF-8 / JSON size of transcript for latency diagnostics. */
function approxMessagesBytes(messages) {
  if (!Array.isArray(messages)) return 0
  try {
    return Buffer.byteLength(JSON.stringify(messages), 'utf8')
  } catch {
    return -1
  }
}

/** True when the latest message content is mostly tool results (post-tool continuation). */
function isPostToolContinuation(messages) {
  if (!Array.isArray(messages) || !messages.length) return false
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    const c = m?.content
    if (!Array.isArray(c) || !c.length) continue
    let toolish = 0
    let other = 0
    for (const b of c) {
      if (!b || typeof b !== 'object') continue
      const t = b.type
      if (t === 'toolResult' || t === 'tool-result' || t === 'functionResponse') toolish++
      else if (t === 'toolCall' || t === 'tool-call' || t === 'functionCall' || t === 'function_call') toolish++
      else other++
    }
    if (toolish > 0 && toolish >= other) return true
    if (other > 0) return false
  }
  return false
}

/**
 * Wrap stream return so we log TTFT (first chunk) for Google post-tool turns.
 * Supports async iterables and thenables that resolve to them.
 */
function instrumentStreamResult(result, meta, log) {
  if (!result || !log) return result

  const markFirst = () => {
    if (meta.firstAt) return
    meta.firstAt = Date.now()
    const ttft = meta.firstAt - meta.t0
    log.warn?.(
      `dsh-workbench google-tool-cap: LATENCY first_chunk_ms=${ttft} postTool=${meta.postTool} tools=${meta.toolCount} msgs=${meta.msgCount} msgBytes≈${meta.msgBytes} provider=${meta.provider} session=${meta.sessionId || '-'}`,
    )
  }

  const wrapAsyncIter = (iter) => ({
    [Symbol.asyncIterator]() {
      const it = iter[Symbol.asyncIterator]()
      return {
        async next() {
          const n = await it.next()
          if (!n.done) markFirst()
          return n
        },
        async return(v) {
          return typeof it.return === 'function' ? it.return(v) : { done: true, value: v }
        },
        async throw(e) {
          if (typeof it.throw === 'function') return it.throw(e)
          throw e
        },
      }
    },
  })

  if (typeof result[Symbol.asyncIterator] === 'function') {
    return wrapAsyncIter(result)
  }
  if (typeof result.then === 'function') {
    return result.then((resolved) => {
      if (resolved && typeof resolved[Symbol.asyncIterator] === 'function') {
        return wrapAsyncIter(resolved)
      }
      markFirst()
      return resolved
    })
  }
  markFirst()
  return result
}

function withLatencyProbe(streamFn, options, log) {
  const provider = String(options?.provider || '')
  if (!isGoogleToolCapProvider(provider)) return streamFn(options)

  const messages = options?.messages
  const tools = options?.tools
  const postTool = isPostToolContinuation(messages)
  const meta = {
    t0: Date.now(),
    firstAt: 0,
    postTool,
    toolCount: Array.isArray(tools) ? tools.length : 0,
    msgCount: Array.isArray(messages) ? messages.length : 0,
    msgBytes: approxMessagesBytes(messages),
    provider,
    sessionId: options?.sessionId,
  }
  log?.warn?.(
    `dsh-workbench google-tool-cap: LATENCY stream_start postTool=${postTool} tools=${meta.toolCount} msgs=${meta.msgCount} msgBytes≈${meta.msgBytes} provider=${provider} session=${meta.sessionId || '-'}`,
  )

  try {
    const out = streamFn(options)
    return instrumentStreamResult(out, meta, log)
  } catch (e) {
    log?.warn?.(
      `dsh-workbench google-tool-cap: LATENCY stream_throw_ms=${Date.now() - meta.t0} postTool=${postTool} err=${e?.message || e}`,
    )
    throw e
  }
}

// 保留外部工具的增量历史，只把本插件声明收敛为本次已加载的工具。
export function discoveryToolHistory(history, selected, isOwned) {
  if (!history || !Array.isArray(history.tools)) return history
  const injectedFinder = selected.includes(SESSION_FIND_TOOLS)
  const isLocal = (t) => isOwned(t?.name) || (injectedFinder && t?.name === 'find_tools')
  const activate = (t) => {
    if (!t.deferLoading) return t
    const next = { ...t }
    delete next.deferLoading
    return next
  }
  return {
    ...history,
    tools: [...history.tools.filter((t) => !isLocal(t)), ...selected.filter(isLocal).map(activate)],
    ...(Array.isArray(history.updates) ? { updates: history.updates.map((u) => Array.isArray(u?.additions)
      ? { ...u, additions: u.additions.filter((t) => !isLocal(t)) } : u) } : {}),
  }
}

/** 与被收敛的增量定义同步移除消息引用，保留消息 ID 供宿主核对历史完整性。 */
export function discoveryMessages(messages, selected, isOwned) {
  if (!Array.isArray(messages)) return messages
  const injectedFinder = selected.includes(SESSION_FIND_TOOLS)
  let changed = false
  const next = messages.map((message) => {
    if (message?.role !== 'developer' || !Array.isArray(message.content)) return message
    const content = message.content.filter((block) => {
      if (block.type !== 'tool-addition' && block.type !== 'tool-removal') return true
      return !isOwned(block.toolName) && !(injectedFinder && block.toolName === 'find_tools')
    })
    if (content.length === message.content.length) return message
    changed = true
    return { ...message, content }
  })
  return changed ? next : messages
}

export function rewriteOptions(options, { pins, log, markAgentLoopRequest, isEnabled, isOwned = () => false, getOwnedNames, shouldDiscover, discoveryOnly, withoutTools } = {}) {
  if (options && withoutTools?.(options.sessionId) === true) {
    return preserveAgentLoopMark(options, withoutToolDeclarations(options), markAgentLoopRequest)
  }
  if (!options || !Array.isArray(options.tools)) return options
  const ownedNames = getOwnedNames?.(options.sessionId)
  if (ownedNames) isOwned = (name) => ownedNames.has(name)
  // 空白测试预设的发现模式也收敛宿主声明，不依赖沉浸模式或额外系统提示。
  if (discoveryOnly?.(options.sessionId) === true) isOwned = () => true
  const tools = options.tools
  let nextTools = tools
  let history = options.toolHistory
  let messages = options.messages
  if (discoveryEnabled({ isEnabled }) && shouldDiscover?.(options.sessionId) !== false) {
    const pinList = pins?.list?.(options.sessionId) || []
    const result = selectExposedTools({
      tools, provider: options.provider, pins: pinList,
      historyUsed: historyUsedToolNames(options.messages), findToolsSchema: SESSION_FIND_TOOLS, isOwned,
    })
    nextTools = result.tools
    history = discoveryToolHistory(history, nextTools, isOwned)
    messages = discoveryMessages(messages, nextTools, isOwned)
    if (result.mode === 'discovery') {
      if (result.dropped) log?.debug?.(`dsh-workbench tool-discovery: provider=${options.provider} hidden=${result.dropped} sent=${nextTools.length}`)
    }
  }
  // 参数净化已有独立全模型守卫；这里保留原有 Google 路径。
  if (isGoogleToolCapProvider(options.provider)) nextTools = sanitizeToolSchemas(nextTools)
  const patch = { tools: nextTools, ...(history !== options.toolHistory ? { toolHistory: history } : {}),
    ...(messages !== options.messages ? { messages } : {}) }
  if (!Object.isFrozen(options)) {
    try { Object.assign(options, patch); return options } catch {}
  }
  return preserveAgentLoopMark(options, { ...options, ...patch }, markAgentLoopRequest)
}

/**
 * @param {object} llm
 * @param {{ pins: ReturnType<import('./pins.mjs').createPinStore>, log?: any, markAgentLoopRequest?: Function, isEnabled?: boolean|(() => boolean) }} deps
 */
export function wrapLlmForGoogleToolCap(llm, deps) {
  if (!llm || typeof llm.stream !== 'function') return false
  if (llm[DEPS_FLAG]) {
    llm[DEPS_FLAG].deps = deps
    return true
  }
  // 热重载时更新归属判断，不能让旧包装一直读取已卸载插件的空目录。
  const holder = { deps }
  llm[DEPS_FLAG] = holder
  const log = deps.log
  const rewrite = (options) => rewriteOptions(options, holder.deps)

  const boundStream = llm.stream.bind(llm)
  const boundPrepare = typeof llm.prepareCall === 'function' ? llm.prepareCall.bind(llm) : null
  const boundReg = typeof llm.streamWithRegistration === 'function'
    ? llm.streamWithRegistration.bind(llm)
    : null

  function cappedStream(options) {
    const rewritten = rewrite(options)
    return withLatencyProbe(boundStream, rewritten, log)
  }

  async function cappedPrepareCall(config, signal, configure) {
    // prepareCall usually has no tools yet (agent-loop attaches them later).
    // Still rewrite if present; always wrap the returned stream entrypoint.
    const prepared = boundPrepare
      ? await boundPrepare(rewrite(config), signal, configure)
      : null
    if (!prepared || typeof prepared.stream !== 'function') return prepared
    const innerStream = prepared.stream.bind(prepared)
    return Object.freeze({
      ...prepared,
      stream: (options) => {
        const rewritten = rewrite(options)
        return withLatencyProbe(innerStream, rewritten, log)
      },
      ...(typeof prepared.configure === 'function'
        ? { configure: prepared.configure.bind(prepared) }
        : {}),
    })
  }

  llm.stream = cappedStream
  llm[WRAP_FLAG] = cappedStream
  if (boundPrepare) llm.prepareCall = cappedPrepareCall

  // Always rewrite options — even when a prepared call is passed through.
  if (boundReg) {
    llm.streamWithRegistration = function streamWithRegistration(options, prepared) {
      const rewritten = rewrite(options)
      return withLatencyProbe((opts) => boundReg(opts, prepared), rewritten, log)
    }
  }
  return true
}

export function unwrapLlmGoogleToolCap(llm) {
  if (!llm || !llm[WRAP_FLAG]) return false
  delete llm[WRAP_FLAG]
  return true
}

export { rewriteOptions as rewriteOptionsForTest }
