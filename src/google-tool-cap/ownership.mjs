/** 按 Cordis 注册上下文识别本插件及其子插件，避免误隐藏其它插件的同类 MCP 工具。 */
export function trackPluginTools(ctx) {
  const service = ctx.tools
  const target = service?.[Symbol.for('cordis.original')] || service
  const definitions = new WeakSet()
  const live = new Map()
  if (!target || typeof target.register !== 'function') return { isOwned: () => false, own: (definition) => definition }
  const original = target.register
  const root = ctx.fiber
  function belongs(caller) {
    if (caller === ctx) return true
    const seen = new Set()
    for (let fiber = caller?.fiber; fiber && !seen.has(fiber); fiber = fiber.parent?.fiber) {
      if (fiber === root) return true
      seen.add(fiber)
    }
    return false
  }
  function register(definition) {
    const undo = original.call(this, definition)
    if (!belongs(this.ctx) && !definitions.has(definition)) return undo
    definitions.add(definition)
    const entry = { definition }
    if (!live.has(definition.name)) live.set(definition.name, new Set())
    live.get(definition.name).add(entry)
    const forget = () => {
      const entries = live.get(definition.name)
      entries?.delete(entry)
      if (!entries?.size) live.delete(definition.name)
    }
    this.ctx.effect(() => forget)
    return () => { try { return undo?.() } finally { forget() } }
  }
  target.register = register
  ctx.effect(() => () => {
    if (target.register === register) target.register = original
    live.clear()
  })
  function names(scope) {
    let agent = scope
    if (typeof scope === 'string') {
      try { agent = ctx.agents?.get?.(scope) } catch { agent = undefined }
    }
    // 一次读取整个视图，避免对数千工具逐个 get 导致反复遍历注册表。
    const visible = typeof service.getAll === 'function'
      ? new Map(service.getAll(agent).map((definition) => [definition.name, definition]))
      : service.view?.(agent)?.visible
    const owned = new Set()
    for (const name of live.keys()) {
      const current = visible ? visible.get(name) : service.get?.(name, agent)
      if (current ? isDefinitionOwned(current) : !visible) owned.add(name)
    }
    return owned
  }
  function isDefinitionOwned(definition) {
    const seen = new Set()
    while (definition && !seen.has(definition)) {
      if (definitions.has(definition)) return true
      seen.add(definition)
      definition = definition.origin
    }
    return false
  }
  // 会话工具注册在智能体上下文，而非插件子上下文；由创建方显式标记定义。
  // 仍只返回当前会话视图中实际可见的同一个定义，不按工具名扩大归属。
  function own(definition) {
    definitions.add(definition)
    return definition
  }
  return { names, own, isOwned: (name) => names().has(name) }
}
