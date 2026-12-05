import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { wrapLlmForGoogleToolCap, rewriteOptions } from './wrap.mjs'
import { createPinStore } from './pins.mjs'
import { VERTEX_FUNCTION_DECLARATIONS_CAP } from './expose.mjs'

const mk = (n) => ({ name: n, description: n, parameters: { type: 'object', properties: {} } })

it('filtered incremental messages keep definitions and references consistent on continuing turns', () => {
  const external = mk('host_tool'), hidden = mk('note_save'), pinned = mk('note_get')
  const messages = Object.freeze([{ id: 'update', role: 'developer', content: Object.freeze([
    { type: 'tool-addition', toolName: 'note_save' },
    { type: 'tool-addition', toolName: 'note_get' },
    { type: 'tool-addition', toolName: 'host_tool' },
    { type: 'tool-removal', toolName: 'note_old' },
    { type: 'text', text: 'keep this' },
  ]) }, { role: 'user', content: [{ type: 'text', text: 'continue' }] }])
  for (const discoveryOnly of [() => true, () => false]) {
    const pins = createPinStore()
    pins.add('s', ['note_get'])
    const request = Object.freeze({ sessionId: 's', provider: 'deepseek-account', messages,
      tools: [external, hidden, pinned], toolHistory: { tools: [external],
        updates: [{ messageId: 'update', additions: [external, hidden, pinned] }] } })
    const out = rewriteOptions(request, { pins, discoveryOnly, isOwned: (n) => n.startsWith('note_') })
    const definitions = new Map(out.toolHistory.updates[0].additions.map((t) => [t.name, t]))
    const update = out.messages.find((m) => m.id === 'update')
    for (const block of update.content) {
      if (block.type === 'tool-addition') assert.ok(definitions.has(block.toolName), block.toolName)
    }
    assert.ok(update.content.some((b) => b.text === 'keep this'))
    assert.equal(out.messages[1], messages[1])
    assert.equal(messages[0].content.length, 5)
    assert.ok(out.tools.some((t) => t.name === 'note_get'))
  }
})

it('first50 sends no tools, including finder and pins, even when discovery is disabled', () => {
  const tools = [mk('working_directory'), mk('list_mcp_resources'), mk('note_get'), mk('note_save')]
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'deepseek~' }] }]
  const deps = { isOwned: (name) => name.startsWith('note_'), withoutTools: (id) => id === 'first50', pins: createPinStore() }
  const input = Object.freeze({ sessionId: 'first50', provider: 'deepseek-account', tools, messages,
    toolHistory: { tools, updates: [{ messageId: 'old', additions: tools }] } })
  const out = rewriteOptions(input, deps)
  assert.deepEqual(out.tools, [])
  assert.deepEqual(out.toolHistory.tools, [])
  assert.deepEqual(out.toolHistory.updates, [])
  assert.deepEqual(out.messages, messages)
  deps.pins.add('first50', ['note_get'])
  const pinned = rewriteOptions(input, deps)
  assert.deepEqual(pinned.tools, [])
  assert.deepEqual(rewriteOptions(input, { ...deps, isEnabled: false }).tools, [])
  const normal = rewriteOptions({ ...input, sessionId: 'normal' }, deps)
  assert.deepEqual(normal.tools.map((t) => t.name), ['working_directory', 'list_mcp_resources', 'find_tools'])
})

function makeHugeTools(nCore = 70, nMcp = 675) {
  const tools = []
  for (let i = 0; i < nCore; i++) tools.push(mk('core_' + i))
  for (let i = 0; i < nMcp; i++) tools.push(mk('mcp__srv__t' + i))
  return tools
}

describe('google tool cap wrap', () => {
  it('rewriteOptions caps google-vertex over 512', () => {
    const tools = makeHugeTools()
    assert.ok(tools.length > VERTEX_FUNCTION_DECLARATIONS_CAP)
    const pins = createPinStore()
    const out = rewriteOptions({ provider: 'google-vertex', tools, sessionId: 's1' }, { isOwned: (name) => name.startsWith('mcp__'), pins, log: console })
    assert.ok(out.tools.length <= VERTEX_FUNCTION_DECLARATIONS_CAP)
    assert.ok(out.tools.some((t) => t.name === 'find_tools') || out.tools.some((t) => t.name.startsWith('core_')))
  })

  it('preparedCall.stream path rewrites tools (the Vertex 512 bug)', async () => {
    const seen = []
    const llm = {
      async prepareCall(config) {
        return Object.freeze({
          config,
          stream(options) {
            seen.push(options?.tools?.length ?? -1)
            return { async *[Symbol.asyncIterator]() { yield { type: 'text', text: 'ok' } } }
          },
        })
      },
      stream(options) {
        seen.push(options?.tools?.length ?? -1)
        return { async *[Symbol.asyncIterator]() {} }
      },
      streamWithRegistration(options, prepared) {
        if (prepared?.stream) return prepared.stream(options)
        return this.stream(options)
      },
    }
    const pins = createPinStore()
    assert.equal(wrapLlmForGoogleToolCap(llm, { isOwned: (name) => name.startsWith('mcp__'), pins, log: null }), true)

    const prepared = await llm.prepareCall({ provider: 'google-vertex', model: 'gemini-3.8-flash' })
    const huge = makeHugeTools()
    assert.ok(huge.length > VERTEX_FUNCTION_DECLARATIONS_CAP)
    await prepared.stream({ provider: 'google-vertex', tools: huge, sessionId: 'session-9f9' })
    assert.equal(seen.length, 1)
    assert.ok(seen[0] <= VERTEX_FUNCTION_DECLARATIONS_CAP, 'prepared.stream sent ' + seen[0] + ' tools')
    assert.ok(seen[0] > 0)
  })

  it('streamWithRegistration always rewrites even with prepared != null', async () => {
    const seen = []
    const llm = {
      stream(options) {
        seen.push(options?.tools?.length ?? -1)
        return { async *[Symbol.asyncIterator]() {} }
      },
      streamWithRegistration(options, prepared) {
        return this.stream(options)
      },
    }
    const pins = createPinStore()
    wrapLlmForGoogleToolCap(llm, { isOwned: (name) => name.startsWith('mcp__'), pins, log: null })
    const huge = makeHugeTools()
    await llm.streamWithRegistration({ provider: 'google-vertex', tools: huge }, { stream: llm.stream })
    assert.equal(seen.length, 1)
    assert.ok(seen[0] <= VERTEX_FUNCTION_DECLARATIONS_CAP)
  })

  it('rewriteOptions skips cap when isEnabled is false (full tool list)', () => {
    const tools = makeHugeTools()
    assert.ok(tools.length > VERTEX_FUNCTION_DECLARATIONS_CAP)
    const pins = createPinStore()
    const out = rewriteOptions(
      { provider: 'google-vertex', tools, sessionId: 's-off' },
      { isOwned: (name) => name.startsWith('mcp__'), pins, log: null, isEnabled: false },
    )
    assert.equal(out.tools.length, tools.length)
    // schemas may be sanitized copies; discovery off must not cap
  })

  it('rewriteOptions skips cap when isEnabled getter returns false', () => {
    const tools = makeHugeTools()
    const pins = createPinStore()
    let on = true
    const outOn = rewriteOptions(
      { provider: 'google-vertex', tools: tools.slice(), sessionId: 's-tog' },
      { isOwned: (name) => name.startsWith('mcp__'), pins, log: null, isEnabled: () => on },
    )
    assert.ok(outOn.tools.length <= VERTEX_FUNCTION_DECLARATIONS_CAP)
    on = false
    const outOff = rewriteOptions(
      { provider: 'google-vertex', tools, sessionId: 's-tog' },
      { isOwned: (name) => name.startsWith('mcp__'), pins, log: null, isEnabled: () => on },
    )
    assert.equal(outOff.tools.length, tools.length)
  })

  it('sanitizes tuple items even under cap', () => {
    const tools = [{
      name: 't1',
      description: 't',
      parameters: {
        type: 'object',
        properties: {
          position: { type: 'array', items: [{ type: 'number' }, { type: 'number' }] },
        },
      },
    }]
    const out = rewriteOptions({ provider: 'google', tools, sessionId: 's-san' }, { pins: createPinStore(), log: null })
    assert.deepEqual(out.tools[0].parameters.properties.position.items, { type: 'number' })
  })

})
