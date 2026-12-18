import test from 'node:test'
import assert from 'node:assert/strict'
import { createTelegramChannel } from './telegram/index.mjs'
import { accountRouteOf as telegramRoute, groupPresetMap } from './telegram/accounts.mjs'
import { createQQChannel } from './qq/index.mjs'
import { accountRouteOf as qqRoute } from './qq/accounts.mjs'

function context() {
  return {
    logger: { warn() {} },
    plugin() {},
    get(name) { return name === 'credentials' ? { resolve: async () => ({ value: 'test-credential' }) } : null },
  }
}

for (const channel of ['telegram', 'qq']) {
  test(`${channel}: sync follows bound seat route edits and deletion, ignoring unrelated seats`, async () => {
    let cfg = {
      telegramEnabled: true, telegramBots: [{ id: 'main', seatId: 'selected', preset: 'fallback' }],
      qqEnabled: true, qqAppId: 'test-app', qqSeatId: 'selected', qqPreset: 'fallback',
      chatroomSeats: [{ id: 'selected', preset: 'a', provider: 'p', model: 'm', reasoningEffort: 'low' },
        { id: 'unrelated', preset: 'other' }],
    }
    const starts = []
    let stops = 0
    const runtime = {
      applyAccessPolicy: async () => 'written',
      readAccessPolicy: async () => ({}),
      resolveAuthorizedIds: () => [],
      accountRouteOf: qqRoute,
      startTelegram(_ctx, options) {
        starts.push(telegramRoute(options.accounts[0], options.seats))
        return { dispose: async () => { stops++ } }
      },
      startQQ(_ctx, options) {
        starts.push(options.defaultRoute)
        return { dispose: async () => { stops++ } }
      },
    }
    const feature = (channel === 'telegram' ? createTelegramChannel : createQQChannel)(context(), () => cfg, {
      loadRuntime: async () => runtime,
    })
    try {
      await feature.sync()
      assert.equal(starts.length, 1)
      for (const [field, value] of [['preset', 'b'], ['provider', 'q'], ['model', 'n'], ['reasoningEffort', 'off']]) {
        cfg = { ...cfg, chatroomSeats: cfg.chatroomSeats.map((s) => s.id === 'selected' ? { ...s, [field]: value } : s) }
        const before = starts.length
        await feature.sync()
        assert.equal(starts.length, before + 1, `${field} edit must sync`)
        assert.equal(starts.at(-1)[field], value)
      }
      const before = starts.length
      cfg = { ...cfg, chatroomSeats: cfg.chatroomSeats.map((s) => s.id === 'unrelated' ? { ...s, preset: 'changed' } : s) }
      await feature.sync()
      assert.equal(starts.length, before)
      cfg = { ...cfg, chatroomSeats: cfg.chatroomSeats.filter((s) => s.id !== 'selected') }
      await feature.sync()
      assert.equal(starts.length, before + 1)
      assert.equal(starts.at(-1).preset, 'fallback')
      assert.equal(stops, starts.length - 1)
    } finally { await feature.dispose() }
  })
}

test('listing legacy Telegram bots is read-only and preserves separate group routes and effort', async () => {
  const cfg = {
    telegramBots: [{ id: 'main', preset: 'private', groupPreset: 'group', provider: 'p', model: 'm', reasoningEffort: 'low' }],
    chatroomSeats: [{ id: 'existing', preset: 'private', provider: 'p', model: 'm', reasoningEffort: 'high' }],
  }
  const original = structuredClone(cfg)
  let saves = 0
  const feature = createTelegramChannel(context(), () => cfg, {
    persistBots: async () => { saves++ }, persistSeats: async () => { saves++ },
  })
  try {
    const bots = await feature.listBots()
    await feature.listBots()
    assert.equal(saves, 0)
    assert.deepEqual(cfg, original)
    assert.equal(bots[0].seatId, '')
    assert.equal(telegramRoute(bots[0], cfg.chatroomSeats).reasoningEffort, 'low')
    assert.deepEqual(groupPresetMap(bots, cfg.chatroomSeats), { main: 'group' })
  } finally { await feature.dispose() }
})
