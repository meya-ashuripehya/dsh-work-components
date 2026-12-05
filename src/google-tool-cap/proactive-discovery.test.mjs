import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Context, Service } from '@deepseek-ai/cordis'
import { trackPluginTools } from './ownership.mjs'
import { createSessionFindTools } from './find-tools.mjs'
import { createPinStore } from './pins.mjs'
import { createProactiveSendFeature } from '../channels/proactive-send.mjs'

const sessionScopes = new WeakMap()
class ScopedRegistry extends Service {
  constructor(ctx) { super(ctx, 'tools'); this.scopes = new Map() }
  register(definition) {
    let id = ''
    for (let fiber = this.ctx.fiber; fiber; fiber = fiber.parent?.fiber) {
      if (sessionScopes.has(fiber)) { id = sessionScopes.get(fiber); break }
    }
    if (!this.scopes.has(id)) this.scopes.set(id, new Map())
    const items = this.scopes.get(id)
    items.set(definition.name, definition)
    return this.ctx.effect(() => () => items.delete(definition.name))
  }
  view(agent) {
    return { visible: new Map([...(this.scopes.get('') || []), ...(this.scopes.get(agent?.id) || [])]) }
  }
  get(name, agent) { return this.view(agent).visible.get(name) }
  schemas(agent) { return [...this.view(agent).visible.values()] }
}

test('scoped Telegram and QQ tools enter discovery only for eligible sessions and disappear when disabled', async () => {
  const host = new Context()
  new ScopedRegistry(host)
  let tracker, feature, sender, guest, finder
  let cfg = {
    telegramProactiveSendEnabled: true,
    telegramBots: [{ id: 'main', enabled: true, preset: 'owner' }],
    qqProactiveSendEnabled: true, qqPreset: 'owner',
  }
  // 智能体和插件是平级上下文；普通插件后代检测无法认出会话工具的创建方。
  const senderFork = host.plugin({ name: 'sender-session', apply(ctx) {
    sessionScopes.set(ctx.fiber, 'sender')
    sender = { id: 'sender', ctx, presetId: 'owner' }
  } })
  const guestFork = host.plugin({ name: 'guest-session', apply(ctx) {
    sessionScopes.set(ctx.fiber, 'guest')
    guest = { id: 'guest', ctx, presetId: 'guest' }
  } })
  const workbench = host.plugin({ name: 'workbench', apply(ctx) {
    tracker = trackPluginTools(ctx)
    feature = createProactiveSendFeature(ctx, () => cfg, {
      ownTool: tracker.own, presetOf: (agent) => agent?.presetId,
    })
    finder = createSessionFindTools({
      getTools: () => ctx.tools, getOwnedNames: tracker.names,
      getLlm: () => null, getFinder: () => ({}), pins: createPinStore(),
    })
  } })
  await new Promise((resolve) => setImmediate(resolve))
  try {
    assert.deepEqual(feature.consider(sender).sort(), ['qq_proactive_send', 'telegram_proactive_send'])
    feature.consider(guest)
    await new Promise((resolve) => setImmediate(resolve))
    for (const name of ['telegram_proactive_send', 'qq_proactive_send']) {
      assert.ok(tracker.names(sender).has(name))
      assert.ok(!tracker.names(guest).has(name))
      assert.ok(!tracker.names().has(name), 'must not register globally')
      const result = await finder.execute({ query: name }, { agent: sender })
      assert.deepEqual(result.tools, [name])
      assert.deepEqual((await finder.execute({ query: name }, { agent: guest })).tools || [], [])
    }
    cfg = { ...cfg, telegramProactiveSendEnabled: false, qqProactiveSendEnabled: false }
    feature.sync()
    assert.equal(tracker.names(sender).size, 0)
    assert.deepEqual((await finder.execute({ query: 'telegram_proactive_send' }, { agent: sender })).tools || [], [])
  } finally {
    await feature.dispose()
    await workbench.dispose()
    await senderFork.dispose()
    await guestFork.dispose()
  }
})
