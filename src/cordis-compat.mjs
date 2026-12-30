/** New Cordis uses ctx.use(); keep older DSH hosts supported. */
function method(ctx, name) {
  // Older Cordis contexts throw on reading an unknown, uninjected property.
  try { return typeof ctx?.[name] === 'function' ? ctx[name] : null }
  catch { return null }
}

export function canMountPlugin(ctx) {
  return !!(method(ctx, 'use') || method(ctx, 'plugin'))
}

export function mountPlugin(ctx, ...args) {
  const mount = method(ctx, 'use') || method(ctx, 'plugin')
  if (typeof mount !== 'function') throw new Error('宿主不支持挂载子插件')
  return mount.apply(ctx, args)
}

export function pluginReady(fiber) {
  if (typeof fiber?.await === 'function') return fiber.await()
  return Promise.resolve(fiber)
}
