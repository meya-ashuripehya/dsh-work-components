// Keep the factory's owned disposer: cancelling a turn alone does not release its writer.
import { resolve } from 'node:path'
import { findSessionLogPath } from './zstd-log.mjs'
const HOLDER = Symbol.for('dsh-workbench.session-rewrite-handles')

function service(ctx, name) {
  try { return ctx.get?.(name) ?? ctx[name] } catch { return null }
}

export function trackRewriteHandles(agents) {
  if (!agents) return null
  const target = agents[Symbol.for('cordis.original')] || agents
  if (target[HOLDER]) return target[HOLDER]
  const holder = { handles: new WeakMap(), blocked: new Set() }
  for (const method of ['create', 'resume']) {
    if (typeof target[method] !== 'function') continue
    const original = target[method]
    target[method] = async function (options, ...rest) {
      const id = options?.resumeSessionId || options?.sessionId
      if (holder.blocked.has(id)) throw new Error('会话正在删除撤回内容，请稍后重试')
      const handle = await original.call(this, options, ...rest)
      if (handle?.agent && typeof handle.dispose === 'function') holder.handles.set(handle.agent, handle)
      return handle
    }
  }
  Object.defineProperty(target, HOLDER, { value: holder })
  return holder
}

/** Refuse file rewrites when the host owns a different backend or artifact. */
export async function assertFileRewriteSupported(ctx, sessionId) {
  const persistence = service(ctx, 'sessionPersistence')
  if (typeof persistence?.stat !== 'function') return // Older hosts lack this observation API.
  const snapshot = await persistence.stat(sessionId)
  const location = snapshot?.location
  if (location?.kind !== 'jsonl') {
    throw Object.assign(new Error('当前会话存储不支持物理撤回（仅支持 JSONL），未修改记录。'), { status: 409 })
  }
  const file = findSessionLogPath(sessionId)
  if (!file || resolve(file) !== resolve(location.path)) {
    throw Object.assign(new Error('宿主会话文件与插件定位结果不一致，未修改记录。'), { status: 409 })
  }
}

/** Run a disk rewrite only after the exact agent and write handle have gone away. */
export async function withReleasedSession(ctx, sessionId, operation) {
  await assertFileRewriteSupported(ctx, sessionId)
  const agents = service(ctx, 'agents')
  const sessions = service(ctx, 'sessions')
  const holder = trackRewriteHandles(agents)
  if (holder?.blocked.has(sessionId)) throw Object.assign(new Error('会话正在撤回，请稍后重试'), { status: 409 })
  holder?.blocked.add(sessionId)
  try {
    const agent = agents?.get?.(sessionId)
    const handle = agent && holder?.handles.get(agent)
    if ((agent || sessions?.get?.(sessionId)) && !handle) {
      throw Object.assign(new Error('该会话由旧版运行时持有，无法安全删除。请重启 DSH 后重新打开会话，再撤回；本次未修改记录。'), { status: 409 })
    }
    if (agent) {
      agent.cancel({ kind: 'user' }, { keepInbox: false })
      await agent.whenIdle?.()
      await handle.dispose()
    }
    if (agents?.get?.(sessionId) || sessions?.get?.(sessionId)) {
      throw Object.assign(new Error('会话写入句柄尚未释放，未删除记录，请稍后重试'), { status: 409 })
    }
    const result = await operation()
    const persistence = service(ctx, 'sessionPersistence')
    persistence?.coldLogMemo?.delete?.(sessionId)
    return result
  } finally {
    holder?.blocked.delete(sessionId)
  }
}
