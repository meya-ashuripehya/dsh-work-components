import { Agent, Dispatcher, getGlobalDispatcher, setGlobalDispatcher } from 'undici'

const KEY = Symbol.for('dsh-workbench.qq-direct-network')
const HOSTS = new Set(['bots.qq.com', 'api.sgroup.qq.com', 'sandbox.api.sgroup.qq.com'])

export function isQQApiOrigin(origin) {
  try {
    const url = new URL(String(origin))
    return url.protocol === 'https:' && (!url.port || url.port === '443') && HOSTS.has(url.hostname)
  } catch { return false }
}

/** Route only official QQ HTTP APIs directly; all other traffic keeps its dispatcher. */
export class QQDirectDispatcher extends Dispatcher {
  constructor(previous, direct, enabled = () => true) {
    super()
    this.previous = previous
    this.direct = direct
    this.enabled = enabled
  }
  dispatch(options, handler) {
    const target = this.enabled() && isQQApiOrigin(options.origin) ? this.direct : this.previous
    return target.dispatch(options, handler)
  }
  // This wrapper owns only the direct pool, never the host's existing dispatcher.
  close(...args) { return this.direct.close(...args) }
  destroy(...args) { return this.direct.destroy(...args) }
}

export function installQQDirectNetwork({ useSystemProxy = false } = {}) {
  if (useSystemProxy) return async () => {}
  let state = globalThis[KEY]
  if (!state || state.users === 0) {
    const previous = getGlobalDispatcher()
    state = { users: 0, previous, direct: new Agent() }
    state.router = new QQDirectDispatcher(previous, state.direct, () => state.users > 0)
    setGlobalDispatcher(state.router)
    globalThis[KEY] = state
  }
  state.users++
  let released = false
  return async () => {
    if (released) return
    released = true
    if (--state.users !== 0) return
    if (getGlobalDispatcher() === state.router) setGlobalDispatcher(state.previous)
    await state.direct.close()
  }
}
