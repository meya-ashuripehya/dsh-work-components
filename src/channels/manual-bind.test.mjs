import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { applyManualBind, keepManualSession, resolveBindTarget, confirmBindTarget } from '../../vendor/wsz987/channel-harness/lib/bind-support.js'
import { createBindCommand } from '../../vendor/wsz987/channel-harness/lib/commands/bind.js'
import { ChannelHarnessBridge } from '../../vendor/wsz987/channel-harness/lib/bridge.js'

test('settings rebind preserves empty target presets and an explicitly empty seat anchor', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-bind-regression-'))
  t.after(() => {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()))
    rmSync(root, { recursive: true, force: true })
  })
  const moduleUrl = new URL('./session-binding.mjs', import.meta.url).href
  const script = `
    import assert from 'node:assert/strict';
    import {homedir} from 'node:os';
    import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
    import {join,resolve} from 'node:path';
    import {rebindChannelConversation} from ${JSON.stringify(moduleUrl)};
    assert.equal(resolve(homedir()),resolve(process.env.BIND_TEST_HOME));
    const home=join(homedir(),'.dsh');
    const projections=join(home,'storages','session_projcache','sessions');
    mkdirSync(projections,{recursive:true});
    mkdirSync(join(home,'dsh-channels'),{recursive:true});
    const file=join(home,'dsh-channels','bindings.json');
    const key='telegram:main:1';
    for(const [preset,anchor] of [['','seat'],['target','']]) {
      writeFileSync(join(projections,'target.json'),JSON.stringify({record:{rows:{agentPreset:{val:preset}}}}));
      writeFileSync(file,JSON.stringify({[key]:{channelId:'telegram',accountId:'main',conversationId:'1',sessionId:'old',manualAgainst:'target',route:{preset:'stale'}}}));
      const result=await rebindChannelConversation({key,sessionId:'target',seatPresetOf:()=>anchor});
      assert.equal(result.binding.manualPreset,true);
      assert.equal(result.binding.manualAgainst,anchor);
      assert.equal(result.binding.route.preset,preset||undefined);
      assert.equal(JSON.parse(readFileSync(file,'utf8'))[key].sessionId,'target');
    }
  `
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, USERPROFILE: root, HOME: root, DSH_HOME: join(root, '.dsh'), BIND_TEST_HOME: root },
    encoding: 'utf8', timeout: 15000,
  })
  assert.equal(child.status, 0, child.stderr || child.error?.message)
})

test('empty target or seat presets are compared and preserved without stale route presets', () => {
  for (const [preset, against] of [[undefined, 'seat'], ['', 'seat'], [null, 'seat'], ['target', '']]) {
    const binding = applyManualBind({ sessionId: 'old', route: { preset: 'stale', provider: 'p' } }, { sessionId: 'target', preset, against })
    assert.equal(binding.manualPreset, true)
    assert.equal(binding.route.preset, preset || undefined)
    assert.equal(binding.route.provider, 'p')
    const kept = keepManualSession(binding, { preset: 'new-seat', provider: 'q', model: 'm' })
    assert.equal(kept.sessionId, 'target')
    assert.equal(kept.route.preset, preset || undefined)
    assert.equal(kept.route.provider, 'q')
    assert.equal(kept.manualAgainst, against)
  }
  const same = applyManualBind({ manualPreset: true, route: { preset: 'stale' } }, { preset: '', against: '' })
  assert.equal(same.manualPreset, undefined)
  assert.equal(same.route.preset, undefined)
})

test('/bind previews and confirms a different preset through the actual binding support', async () => {
  let current = { channelId: 'telegram', accountId: 'main', conversationId: '1', sessionId: 'old', route: { preset: 'seat' } }
  let elsewhere = false
  let ids = ['target']
  let writes = 0
  const gateway = { listPersistedSessionIds: async () => ids, persistedPresetOf: async () => 'target-preset' }
  const store = {
    findBySessionId: async (id) => id === current.sessionId ? current : elsewhere ? { ...current, conversationId: '2', sessionId: id } : null,
    put: async (row) => { current = row; writes++ },
  }
  const command = createBindCommand({ bind: {
    resolve: (agent, query) => resolveBindTarget(gateway, store, agent, query),
    confirm: (agent, id) => confirmBindTarget(gateway, store, agent, id),
  } })
  const invoke = (rawInput) => command.handler({ rawInput, agent: { id: 'old' } })
  const preview = await invoke('target')
  assert.equal(preview.kind, 'success')
  assert.match(preview.text, /保留目标会话自己的预设/)
  assert.equal(writes, 0)
  elsewhere = true
  assert.equal((await invoke('target confirm')).kind, 'error')
  assert.equal(writes, 0)
  elsewhere = false
  ids = []
  assert.equal((await invoke('target confirm')).kind, 'error')
  assert.equal(writes, 0)
  ids = ['target', 'target-two']
  assert.equal((await invoke('targ confirm')).kind, 'error')
  assert.equal(writes, 0)
  ids = ['target']
  assert.equal((await invoke('target confirm')).kind, 'success')
  assert.equal(writes, 1)
  assert.equal(current.sessionId, 'target')
  assert.equal(current.route.preset, 'target-preset')
  assert.equal(current.manualPreset, true)
})

test('a different preset is kept and marked manual', () => {
  const next = applyManualBind(
    { route: { preset: 'seat', provider: 'old' }, sessionId: 'old' },
    { sessionId: 'hand', preset: 'hand-preset', against: 'seat' },
  )
  assert.equal(next.manualPreset, true)
  assert.equal(next.manualAgainst, 'seat')
  assert.equal(next.sessionId, 'hand')
  assert.equal(next.route.preset, 'hand-preset')
  assert.equal(next.route.provider, 'old')
})

test('the next message keeps the hand-picked session when the seat preset changes', () => {
  const kept = keepManualSession(
    { manualPreset: true, manualAgainst: 'seat', route: { preset: 'hand-preset', provider: 'old' } },
    { preset: 'seat', provider: 'new', model: 'm' },
  )
  assert.equal(kept.route.preset, 'hand-preset')
  assert.equal(kept.route.provider, 'new')
  assert.equal(kept.route.model, 'm')
  assert.equal(kept.manualPreset, true)
  assert.equal(keepManualSession({ route: { preset: 'seat' } }, { preset: 'other' }), null)
})

test('rebinding to the seat preset clears the manual mark', () => {
  const next = applyManualBind(
    { manualPreset: true, manualAgainst: 'seat', route: { preset: 'hand-preset' } },
    { sessionId: 'fresh', preset: 'seat', against: 'seat' },
  )
  assert.equal(next.manualPreset, undefined)
  assert.equal(next.manualAgainst, undefined)
  assert.equal(next.route.preset, 'seat')
})

test('/new uses the current seat route rather than the manual binding snapshot', async () => {
  const old = { channelId: 'telegram', accountId: 'main', conversationId: '1', conversationType: 'dm',
    sessionId: 'manual', manualPreset: true, route: { preset: 'manual-preset' } }
  let created
  await ChannelHarnessBridge.prototype.startNewSession.call({ options: {
    agentManager: { bindingFor: () => old },
    agentRouter: { resolve: () => ({ preset: 'current-seat' }) },
  }, sessionFactory: { create: async (input, route) => { created = { input, route } } } }, { id: 'manual' })
  assert.equal(created.route.preset, 'current-seat')
  assert.equal(created.input.manualPreset, undefined)
  assert.equal(created.input.sessionId, undefined)
})

test('queued inbound borrows the manual session using its empty preset, not the new seat preset', async () => {
  let binding = { sessionId: 'manual', manualPreset: true, manualAgainst: 'old-seat', route: { provider: 'old' } }
  let borrowed
  const stop = new Error('stop after route resolution')
  const bridge = {
    isGenerationCurrent: () => true,
    options: {
      agentRouter: { resolve: () => ({ preset: 'new-seat', provider: 'new', model: 'm' }) },
      workspaceResolver: { isSessionArchived: () => false },
      bindingStore: { get: async () => binding, put: async (row) => { binding = row } },
      agentManager: { borrowIfLive: async (sessionId, route) => { borrowed = { sessionId, route }; throw stop } },
    },
  }
  await assert.rejects(ChannelHarnessBridge.prototype.handleQueuedMessage.call(bridge,
    { channel: 'telegram', accountId: 'main', conversation: { id: '1' } }, 'key', 'hello', null, 0), (e) => e === stop)
  assert.equal(borrowed.sessionId, 'manual')
  assert.equal(borrowed.route.preset, undefined)
  assert.equal(borrowed.route.provider, 'new')
  assert.equal(binding.route.preset, undefined)
})
