import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../../lib/client.js', import.meta.url), 'utf8')
const block = source.split('// <reasoning-off-option>')[1].split('// </reasoning-off-option>')[0]
const { reasoningOffChoice, ReasoningOffOption, mountReasoningOffOption } = vm.runInNewContext(block +
  '\n({ reasoningOffChoice, ReasoningOffOption, mountReasoningOffOption })', {
  React: { useSyncExternalStore: (_subscribe, snapshot) => snapshot() },
  h: (tag, props, ...children) => ({ tag, props, children }),
})

function snapshot(provider = 'deepseek-account', model = 'deepseek-flash') {
  return { current: { provider, model, reasoningEffort: 'low' }, routable: true, status: 'ready', pending: null,
    groups: [{ id: provider, models: [{ id: model, reasoning: {
      efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }], defaultEffort: 'high',
    } }] }] }
}

function fixture() {
  let state = snapshot()
  const selected = [], failures = [], dismissed = []
  const directory = { store: { getSnapshot: () => state }, select: async (selection) => { selected.push(selection); return { ok: true } } }
  const props = { _directory: directory, locked: false,
    dismiss: () => dismissed.push(true), reportFailure: (message) => failures.push(message) }
  return { directory, props, selected, failures, dismissed, set: (value) => { state = value } }
}

test('Off is offered only for supported DeepSeek routes where the host hides it', () => {
  for (const provider of ['deepseek-account', 'deepseek-official']) assert.ok(reasoningOffChoice(snapshot(provider)))
  assert.equal(reasoningOffChoice(snapshot('anthropic')), null)
  assert.equal(reasoningOffChoice(null), null)
  assert.equal(reasoningOffChoice({ ...snapshot(), routable: false }), null)
  const disabled = snapshot()
  disabled.groups[0].models[0].reasoning.defaultEffort = 'off'
  assert.equal(reasoningOffChoice(disabled), null, 'native Off must not be duplicated')
  disabled.groups[0].models[0].reasoning = { efforts: [{ id: 'low' }], defaultEffort: 'low' }
  assert.equal(reasoningOffChoice(disabled), null, 'never invent unsupported effort')
})

test('mounting and rendering never changes model selection; clicking preserves the route', async () => {
  const f = fixture()
  const row = ReasoningOffOption(f.props)
  assert.equal(row.props.role, 'menuitemradio')
  assert.equal(row.props['aria-checked'], false)
  assert.equal(f.selected.length, 0)
  await row.props.onClick()
  assert.deepEqual(JSON.parse(JSON.stringify(f.selected)), [{ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'off' }])
  assert.equal(f.dismissed.length, 1)
})

test('click reads the latest route and refuses locked, pending, unsupported or already Off sessions', async () => {
  const f = fixture()
  const row = ReasoningOffOption(f.props)
  f.set(snapshot('deepseek-official', 'deepseek-v4-pro'))
  await row.props.onClick()
  assert.equal(f.selected[0].model, 'deepseek-v4-pro')
  assert.equal(f.selected[0].provider, 'deepseek-official')
  for (const state of [snapshot('anthropic'), { ...snapshot(), pending: {} },
    { ...snapshot(), status: 'selecting' }, { ...snapshot(), current: { ...snapshot().current, reasoningEffort: 'off' } }]) {
    f.set(state)
    await row.props.onClick()
  }
  f.set(snapshot())
  f.props.locked = true
  await row.props.onClick()
  assert.equal(f.selected.length, 1)
})

test('host rejection and network errors remain visible and do not dismiss the menu', async () => {
  const f = fixture()
  f.directory.select = async () => ({ ok: false, error: { message: 'writer held' } })
  await ReasoningOffOption(f.props).props.onClick()
  f.directory.select = async () => { throw new Error('disconnected') }
  await ReasoningOffOption(f.props).props.onClick()
  assert.deepEqual(f.failures, ['writer held', 'disconnected'])
  assert.equal(f.dismissed.length, 0)
})

test('registration waits for the optional host service and uses its shared directory', () => {
  let callback, registered, component
  const directory = {}
  const off = () => {}
  mountReasoningOffOption({ inject(names, run) { assert.equal(names.join(), 'modelDirectories'); callback = run } })
  assert.equal(registered, undefined)
  callback({ effect: (run) => run(), modelDirectories: { directoryFor: (id) => { assert.equal(id, 'session-a'); return directory } },
    slots: { inject: (name, run) => { assert.equal(name, 'conversation.input.model.options'); return run() },
      register: (options, view) => { registered = options; component = view; return off } } })
  assert.equal(component, ReasoningOffOption)
  assert.equal(registered.inject('session-a')._directory, directory)
  assert.match(source, /function apply\(ctx\)\s*\{\s*mountReasoningOffOption\(ctx\);/)
})
