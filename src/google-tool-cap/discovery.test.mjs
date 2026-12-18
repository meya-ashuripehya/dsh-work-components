import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rewriteOptions, wrapLlmForGoogleToolCap } from './wrap.mjs'
import { createPinStore } from './pins.mjs'
import { createSessionFindTools } from './find-tools.mjs'
import { googleToolCapSettings } from './index.mjs'
import { wrapLlmForImmersive } from '../immersive/wrap.mjs'

const mk = (name, extra = {}) => ({ name, description: name, parameters: { type: 'object', properties: {} }, ...extra })
const ownNames = new Set(['douyin', 'mm_send_image', 'mcp__chrome__navigate'])
const isOwned = (name) => ownNames.has(name)
const catalog = () => [mk('bash'), mk('mcp__external__search'), mk('douyin'), mk('mm_send_image'), mk('mcp__chrome__navigate')]
const names = (tools) => tools.map((t) => t.name)

for (const provider of ['deepseek', 'openai', 'anthropic', 'xai', 'google', 'google-vertex', 'custom-local']) {
  test(`${provider}: below 512, hides only this plugin and exposes session pins/history`, async () => {
    const pins = createPinStore()
    const deps = { pins, isOwned }
    const first = rewriteOptions({ provider, sessionId: 'a', tools: catalog() }, deps)
    assert.deepEqual(names(first.tools), ['bash', 'mcp__external__search', 'find_tools'])
    pins.add('a', ['douyin'])
    const next = rewriteOptions({ provider, sessionId: 'a', tools: catalog(), messages: [
      { role: 'assistant', content: [{ type: 'toolCall', name: 'mm_send_image' }] },
    ] }, deps)
    assert.deepEqual(names(next.tools), ['bash', 'mcp__external__search', 'douyin', 'mm_send_image', 'find_tools'])
    const separate = rewriteOptions({ provider, sessionId: 'b', tools: catalog() }, deps)
    assert.ok(!names(separate.tools).includes('douyin'))

    const seen = []
    const llm = {
      stream: (o) => seen.push(o),
      prepareCall: async () => ({ stream: (o) => seen.push(o) }),
      streamWithRegistration: (o) => seen.push(o),
    }
    wrapLlmForGoogleToolCap(llm, deps)
    const frozen = Object.freeze({ provider, sessionId: 'a', tools: catalog() })
    llm.stream(frozen)
    ;(await llm.prepareCall({ provider })).stream(frozen)
    llm.streamWithRegistration(frozen, {})
    for (const request of seen) assert.deepEqual(names(request.tools), ['bash', 'mcp__external__search', 'douyin', 'find_tools'])
    assert.equal(frozen.tools.length, 5)
  })
}

test('discovery defaults on; disabled preserves the complete original tool list/history', () => {
  assert.equal(googleToolCapSettings({}).enabled, true)
  const tools = catalog()
  const toolHistory = { tools, updates: [{ additions: [mk('douyin')] }] }
  const out = rewriteOptions({ provider: 'deepseek', tools, toolHistory }, { isOwned, isEnabled: false })
  assert.equal(out.tools, tools)
  assert.equal(out.toolHistory, toolHistory)
})

test('DeepSeek history cannot leak hidden declarations; external incremental declarations stay intact', () => {
  const external = mk('mcp__external__search', { deferLoading: true })
  const hidden = mk('mm_send_image')
  const pinned = mk('douyin', { deferLoading: true })
  const toolHistory = Object.freeze({ tools: [external, hidden], updates: [
    { afterMessageId: 'm1', additions: [external, pinned, hidden] },
  ] })
  const pins = createPinStore()
  pins.add('a', ['douyin'])
  const marks = []
  const out = rewriteOptions(Object.freeze({ provider: 'deepseek', sessionId: 'a', tools: [external, pinned, hidden], toolHistory }),
    { pins, isOwned, markAgentLoopRequest: (o) => marks.push(o) })
  assert.deepEqual(names(out.toolHistory.tools), ['mcp__external__search', 'douyin', 'find_tools'])
  assert.equal(out.toolHistory.tools[0], external)
  assert.equal(out.toolHistory.tools[1].deferLoading, undefined)
  assert.deepEqual(out.toolHistory.updates, [{ afterMessageId: 'm1', additions: [external] }])
  assert.equal(toolHistory.updates[0].additions.length, 3)
  assert.equal(marks[0], out)
})

test('external tools never get truncated even when they alone exceed the Google cap', () => {
  const external = Array.from({ length: 520 }, (_, i) => mk(`mcp__other__t${i}`))
  const out = rewriteOptions({ provider: 'google', tools: [...external, mk('douyin')] }, { isOwned })
  assert.deepEqual(names(out.tools).filter((n) => n !== 'find_tools'), names(external))
})

test('finder only searches owned tools and includes plugin session-only tools', async () => {
  const pins = createPinStore()
  const tool = createSessionFindTools({
    pins, isOwned, getTools: () => ({ schemas: catalog }), getSessionId: () => 'a',
    getLlm: () => null, getFinder: () => ({}),
  })
  const result = await tool.execute({ query: 'mm_send_image' })
  assert.deepEqual(result.tools, ['mm_send_image'])
  assert.equal(result.limit.reserved, 3)
  const external = await tool.execute({ query: 'external' })
  assert.deepEqual(external.tools, [])
})


test('hot reload refreshes ownership without stacking wrappers', () => {
  const seen = []
  const llm = { stream: (o) => seen.push(o) }
  wrapLlmForGoogleToolCap(llm, { isOwned: () => false })
  const stream = llm.stream
  wrapLlmForGoogleToolCap(llm, { isOwned })
  assert.equal(llm.stream, stream)
  llm.stream({ provider: 'deepseek', tools: catalog() })
  assert.deepEqual(names(seen[0].tools), ['bash', 'mcp__external__search', 'find_tools'])
})

test('another plugin finder retains its own deferred history', () => {
  const finder = mk('find_tools', { deferLoading: true })
  const out = rewriteOptions({ provider: 'deepseek', tools: [...catalog(), finder], toolHistory: { tools: [finder], updates: [] } }, { isOwned })
  assert.equal(out.toolHistory.tools[0], finder)
  assert.equal(out.toolHistory.tools[0].deferLoading, true)
})


test('request ownership uses one scoped registry snapshot', () => {
  let snapshots = 0
  const out = rewriteOptions({ provider: 'deepseek', sessionId: 'scoped-agent', tools: catalog() }, {
    getOwnedNames: (sessionId) => {
      assert.equal(sessionId, 'scoped-agent')
      snapshots++
      return new Set(['douyin'])
    },
    isOwned: () => { throw Error('per-tool lookup must not run') },
  })
  assert.equal(snapshots, 1)
  assert.deepEqual(names(out.tools), ['bash', 'mcp__external__search', 'mm_send_image', 'mcp__chrome__navigate', 'find_tools'])
})


test('pinned plugin tools activate immediately while external deferral stays unchanged', () => {
  const owned = mk('douyin', { deferLoading: true })
  const external = mk('external', { deferLoading: true })
  const pins = createPinStore()
  pins.add('a', ['douyin'])
  const out = rewriteOptions({ provider: 'anthropic', sessionId: 'a', tools: [external, owned] }, { pins, isOwned })
  assert.equal(out.tools[0], external)
  assert.equal(out.tools[1].deferLoading, undefined)
  assert.equal(owned.deferLoading, true)
})


test('immersive and discovery compose in either wrapper order without hiding the door or kept tools', () => {
  for (const order of ['discovery-first', 'immersive-first']) {
    for (const [sessionId, role, direct] of [
      ['owner', 'persona', true], ['guest', 'persona', false],
      ['visitor-helper', 'helper-open', false], ['owner-helper', 'helper-owner', false],
    ]) {
      const seen = []
      const llm = { stream: (o) => seen.push(o) }
      const pins = createPinStore()
      pins.add(sessionId, ['douyin'])
      const local = (name) => ['errand', 'sticker_search', 'douyin', 'find_tools'].includes(name)
      const installDiscovery = () => wrapLlmForGoogleToolCap(llm, {
        pins, isOwned: local, shouldDiscover: () => !['persona', 'helper-open'].includes(role),
      })
      const installImmersive = () => wrapLlmForImmersive(llm, {
        roleOf: () => role, directOf: () => direct, keep: () => ['sticker_search'],
        pinsOf: () => pins.list(sessionId),
      })
      if (order === 'discovery-first') { installDiscovery(); installImmersive() }
      else { installImmersive(); installDiscovery() }
      llm.stream({ provider: 'deepseek', sessionId, tools: [
        mk('bash'), mk('errand'), mk('sticker_search'), mk('douyin'), mk('find_tools'),
      ] })
      const visible = names(seen[0].tools)
      if (role === 'persona' && direct) {
        assert.deepEqual(visible, ['find_tools', 'sticker_search', 'douyin'])
      } else if (role === 'persona') {
        assert.deepEqual(visible, ['errand', 'sticker_search'])
      } else if (role === 'helper-open') {
        // Open helpers may discover tools; actual execution still has its own gate.
        assert.deepEqual(visible, ['sticker_search', 'find_tools'])
      } else {
        assert.deepEqual(visible, ['bash', 'douyin', 'find_tools'])
      }
    }
  }
})
