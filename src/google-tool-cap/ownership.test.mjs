import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Context, Service } from '@deepseek-ai/cordis'
import { trackPluginTools } from './ownership.mjs'

// 用真实 Cordis 服务代理验证调用上下文，避免把服务所有者误当成工具注册者。
class Registry extends Service {
  constructor(ctx) { super(ctx, 'tools'); this.items = new Map() }
  register(definition) {
    if (this.items.has(definition.name)) throw Error('duplicate')
    this.items.set(definition.name, definition)
    return this.ctx.effect(() => () => this.items.delete(definition.name))
  }
  get(name) { return this.items.get(name) }
  view(scope) { return { visible: new Map([...this.items, ...(scope?.overrides || [])]) } }
}

test('ownership tracks plugin descendants, excludes sibling MCP, and cleans up after unload', async () => {
  const host = new Context()
  new Registry(host)
  host.tools.register({ name: 'bash' })
  let tracker, unregister, child
  const workbench = host.plugin({ name: 'test-workbench', apply(ctx) {
    tracker = trackPluginTools(ctx)
    unregister = ctx.tools.register({ name: 'douyin' })
    child = ctx.plugin({ name: 'test-component', apply(sub) {
      sub.tools.register({ name: 'mcp__chrome__navigate' })
    } })
  } })
  const other = host.plugin({ name: 'other-plugin', apply(ctx) {
    ctx.tools.register({ name: 'mcp__external__search' })
    ctx.tools.register({ name: 'unrelated' })
  } })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(tracker.isOwned('douyin'), true)
  assert.equal(tracker.names({ overrides: new Map([['douyin', { name: 'douyin' }]]) }).has('douyin'), false)
  assert.equal(tracker.isOwned('mcp__chrome__navigate'), true)
  assert.equal(tracker.isOwned('mcp__external__search'), false)
  assert.equal(tracker.isOwned('unrelated'), false)
  assert.equal(tracker.isOwned('bash'), false)
  unregister()
  host.tools.register({ name: 'douyin' })
  assert.equal(tracker.isOwned('douyin'), false)
  await child.dispose()
  assert.equal(tracker.isOwned('mcp__chrome__navigate'), false)
  await workbench.dispose()
  assert.equal(host.tools.get('mcp__external__search').name, 'mcp__external__search')
  await other.dispose()
})

test('DSH getAll ownership follows host origin identity and respects scoped restrictions and shadows', async () => {
  class ModernRegistry extends Registry {
    view() { throw Error('legacy view removed') }
    getAll(scope) {
      const definitions = [...this.items.values()].map(origin => ({ ...origin, origin }))
      return definitions.filter(t => !scope?.denied?.has(t.name))
        .map(t => scope?.override?.name === t.name ? scope.override : t)
    }
  }
  const host = new Context()
  new ModernRegistry(host)
  host.tools.register({ name: 'external' })
  let tracker
  const plugin = host.plugin({ name: 'modern-owned', apply(ctx) {
    tracker = trackPluginTools(ctx)
    ctx.tools.register({ name: 'card_open' })
  } })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual([...tracker.names()], ['card_open'])
  assert.equal(tracker.names({ denied: new Set(['card_open']) }).size, 0)
  assert.equal(tracker.names({ override: { name: 'card_open' } }).size, 0)
  await plugin.dispose()
  assert.equal(tracker.names().size, 0)
})
