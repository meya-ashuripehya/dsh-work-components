// Gemini / Vertex 工具 schema：元组 items 不得以数组形式离开本包。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toGeminiTools } from '../chatroom/gemini-seat.mjs'
import { callSeat } from '../chatroom/providers.mjs'
import { resetCwdOptOutSessions } from '../host-context/cwd.mjs'
import {
  applyGoogleToolSanitize,
  createGoogleSchemaGuard,
  isGoogleFamilyProvider,
  sanitizeGoogleRequest,
  unwrapLlmForGoogleSchemas,
  wrapLlmForGoogleSchemas,
} from './wrap.mjs'

const position = { type: 'array', items: [{ type: 'number' }, { type: 'number', description: 'y' }], additionalItems: false }

test('preset admission hooks cover open and newly created agents and are disposed exactly once', () => {
  const rootHooks = new Map(), agents = []
  const makeAgent = () => {
    const hooks = new Set()
    return { hooks, ctx: { on: (name, fn, options) => {
      assert.equal(name, 'agent/pre-step')
      assert.equal(options.prepend, true)
      hooks.add(fn)
      return () => assert.equal(hooks.delete(fn), true)
    } } }
  }
  const first = makeAgent(), second = makeAgent()
  agents.push(first)
  const guard = createGoogleSchemaGuard({
    get: (name) => name === 'agents' ? { list: () => agents } : null,
    on: (name, fn) => { rootHooks.set(name, fn); return () => rootHooks.delete(name) },
  })
  guard.sync()
  guard.sync()
  assert.equal(first.hooks.size, 1)
  rootHooks.get('agent/created')({ agent: second })
  assert.equal(second.hooks.size, 1)
  rootHooks.get('agent/disposed')({ agent: second })
  assert.equal(second.hooks.size, 0)
  guard.dispose()
  assert.equal(first.hooks.size, 0)
  assert.equal(rootHooks.size, 0)
})

test('guard filters cwd restored at admission and historical snapshots before sending', () => {
  resetCwdOptOutSessions()
  const cwd = { name: 'working-directory:current', text: 'Current working directory: test' }
  const systemPrompt = { refreshContext: (assembly) => ({ ...assembly, contexts: [cwd] }) }
  const original = systemPrompt.refreshContext
  let sent
  const llm = { stream: (options) => { sent = options } }
  const guard = createGoogleSchemaGuard({ get: (name) => ({ systemPrompt, llm })[name] }, () => ({ toolFreePresets: 'first50-find-tools' }))
  guard.sync()
  const context = { agent: { session: { id: 'first50-guard', header: { agentPreset: 'first50-find-tools' } } } }
  assert.deepEqual(systemPrompt.refreshContext({ contexts: [] }, context).contexts, [])
  const user = { role: 'user', content: [{ type: 'text', text: 'hi' }] }
  llm.stream(Object.freeze({ sessionId: 'first50-guard', messages: [
    { role: 'user', source: { kind: 'runtime-context', sections: [cwd] }, content: [{ type: 'text', text: cwd.text }] }, user,
  ] }))
  assert.deepEqual(sent.messages, [user])
  guard.dispose()
  assert.equal(systemPrompt.refreshContext, original)
})
const blocks = {
  type: 'object',
  properties: {
    blocks: { type: 'array', items: { type: 'object', properties: { position } } },
  },
}

function placeTool(extra = {}) {
  return { name: 'mcp__deepslate__place', description: 'place blocks', parameters: JSON.parse(JSON.stringify(blocks)), ...extra }
}

function noTuple(value) {
  assert.equal(JSON.stringify(value).includes('"items":['), false)
}

test('isGoogleFamilyProvider matches google, gemini, and vertex ids', () => {
  for (const id of ['google', 'Gemini', 'google-ai', 'google-gemini', 'google-generative-ai', 'google-vision', 'vertex', 'vertex-ai', 'google-vertex']) {
    assert.equal(isGoogleFamilyProvider(id), true, id)
  }
  for (const id of ['', 'deepseek', 'anthropic', 'openai', 'xai', 'openai-vision']) {
    assert.equal(isGoogleFamilyProvider(id), false, id)
  }
})

test('toGeminiTools folds blocks.position tuple items from parameters, inputSchema, and input_schema', () => {
  const fromParameters = toGeminiTools([placeTool()])
  noTuple(fromParameters)
  const decl = fromParameters[0].functionDeclarations[0]
  assert.equal(decl.name, 'mcp__deepslate__place')
  assert.deepEqual(decl.parametersJsonSchema.properties.blocks.items.properties.position, { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 })

  const raw = { name: 'mcp__deepslate__place', description: 'd', inputSchema: JSON.parse(JSON.stringify(blocks)) }
  const fromInput = toGeminiTools([raw])
  noTuple(fromInput)
  assert.equal(Array.isArray(raw.inputSchema.properties.blocks.items.properties.position.items), true)

  const snake = { name: 'place2', input_schema: { type: 'array', prefixItems: [{ type: 'string' }, { type: 'integer' }] } }
  const fromSnake = toGeminiTools([snake])
  noTuple(fromSnake)
  assert.equal('prefixItems' in fromSnake[0].functionDeclarations[0].parametersJsonSchema, false)
  assert.equal(fromSnake[0].functionDeclarations[0].parametersJsonSchema.minItems, 2)
  assert.equal(toGeminiTools([]), undefined)
  assert.equal(toGeminiTools(null), undefined)
})

test('sanitizeGoogleRequest folds tuple items for every provider', () => {
  const tool = placeTool()
  const google = { provider: 'vertex-ai', model: 'm', tools: [tool], system: 's' }
  const out = sanitizeGoogleRequest(google)
  assert.notEqual(out, google)
  assert.equal(out.system, 's')
  noTuple(out.tools)
  assert.equal(Array.isArray(tool.parameters.properties.blocks.items.properties.position.items), true)
  const plain = { provider: 'deepseek-official', model: 'm', tools: [tool] }
  const ds = sanitizeGoogleRequest(plain)
  assert.notEqual(ds, plain)
  noTuple(ds.tools)
  assert.equal(Array.isArray(tool.parameters.properties.blocks.items.properties.position.items), true)
  const noTools = { provider: 'google', model: 'm' }
  assert.equal(sanitizeGoogleRequest(noTools), noTools)
})

test('sanitizeGoogleRequest folds DeepSeek toolHistory, which is what the adapter sends', () => {
  const size = { type: 'array', minItems: 3, maxItems: 3, items: [{ type: 'number' }, { type: 'number' }, { type: 'number' }], description: 'Structure dimensions [width, height, depth]' }
  const tool = { name: 'mcp__deepslate__render_blocks', description: 'render', parameters: { type: 'object', properties: { size }, required: ['size'], additionalProperties: false } }
  const history = { tools: [tool], updates: [{ messageId: 'm1', additions: [tool] }] }
  const frozen = Object.freeze({
    provider: 'deepseek-account',
    model: 'deepseek-flash',
    tools: Object.freeze([tool]),
    toolHistory: history,
    sessionId: 's',
  })
  const out = sanitizeGoogleRequest(frozen)
  assert.notEqual(out, frozen)
  assert.equal(out.sessionId, 's')
  noTuple(out.tools)
  noTuple(out.toolHistory)
  assert.deepEqual(out.toolHistory.tools[0].parameters.properties.size.items, { type: 'number' })
  assert.deepEqual(out.toolHistory.updates[0].additions[0].parameters.properties.size.items, { type: 'number' })
  assert.equal(out.toolHistory.updates[0].messageId, 'm1')
  assert.equal(Array.isArray(tool.parameters.properties.size.items), true)
  assert.equal(Array.isArray(frozen.tools[0].parameters.properties.size.items), true)
})

test('callSeat sanitizes tuple items for Google, Vertex, and DeepSeek', async () => {
  const seen = []
  const llm = {
    stream(req) {
      seen.push(req)
      return (async function* () { yield { type: 'finish', reason: { kind: 'stop' } } })()
    },
  }
  const prompt = { system: '', messages: [{ role: 'user', content: 'hi' }] }
  const tools = [placeTool(), { name: 'raw', description: 'd', inputSchema: JSON.parse(JSON.stringify(blocks)) }]
  const before = JSON.parse(JSON.stringify(tools))
  await callSeat({ seat: { name: 'Gemini', provider: 'google', model: 'gemini-x' }, prompt, llm, tools })
  noTuple(seen[0].tools)
  assert.deepEqual(seen[0].tools[0].parameters.properties.blocks.items.properties.position.items, { type: 'number' })
  noTuple(seen[0].tools[1].inputSchema)
  assert.deepEqual(tools, before)

  const vertexTools = [{ name: 'v', description: '', parametersJsonSchema: { type: 'array', items: [{ type: 'integer' }, { type: 'integer' }] } }]
  await callSeat({ seat: { name: 'Vertex', provider: 'vertex', model: 'gemini-x' }, prompt, llm, tools: vertexTools })
  noTuple(seen[1].tools)
  assert.equal(seen[1].tools[0].parametersJsonSchema.items.type, 'integer')
  assert.equal(Array.isArray(vertexTools[0].parametersJsonSchema.items), true)

  const kept = [placeTool()]
  await callSeat({ seat: { name: 'DS', provider: 'deepseek-official', model: 'm' }, prompt, llm, tools: kept })
  assert.notEqual(seen[2].tools, kept)
  noTuple(seen[2].tools)
  assert.deepEqual(seen[2].tools[0].parameters.properties.blocks.items.properties.position.items, { type: 'number' })
  assert.equal(Array.isArray(kept[0].parameters.properties.blocks.items.properties.position.items), true)
})

test('streamWithRegistration folds a frozen DeepSeek toolHistory before the adapter', () => {
  const seen = []
  const llm = {
    stream(options) { return this.streamWithRegistration(options) },
    streamWithRegistration(options) { seen.push(options); return 'reg' },
  }
  assert.equal(wrapLlmForGoogleSchemas(llm), true)
  const size = { type: 'array', minItems: 3, maxItems: 3, items: [{ type: 'number' }, { type: 'number' }, { type: 'number' }] }
  const tool = { name: 'mcp__deepslate__render_blocks', description: 'render', parameters: { type: 'object', properties: { size } } }
  const frozen = Object.freeze({
    provider: 'deepseek-account',
    model: 'deepseek-flash',
    tools: [tool],
    toolHistory: { tools: [tool], updates: [{ messageId: 'm1', additions: [tool] }] },
  })
  assert.equal(llm.streamWithRegistration(frozen, { registration: true }), 'reg')
  assert.notEqual(seen[0], frozen)
  noTuple(seen[0].toolHistory)
  assert.deepEqual(seen[0].toolHistory.tools[0].parameters.properties.size, { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 })
  assert.equal(Array.isArray(tool.parameters.properties.size.items), true)
  unwrapLlmForGoogleSchemas(llm)
  llm.streamWithRegistration(frozen)
  assert.equal(seen[1], frozen)
})

test('wrapLlmForGoogleSchemas rewrites stream and prepareCall, then unwraps', async () => {
  const seen = []
  const llm = {
    stream(options) { seen.push(['stream', options]); return 's' },
    async prepareCall(config) {
      seen.push(['prepare', config])
      return Object.freeze({
        model: config?.model,
        stream(options) { seen.push(['prepared-stream', options]); return 'p' },
      })
    },
  }
  assert.equal(wrapLlmForGoogleSchemas(llm), true)
  assert.equal(wrapLlmForGoogleSchemas(llm), true)
  const tool = placeTool()
  assert.equal(llm.stream({ provider: 'google', model: 'g', tools: [tool] }), 's')
  noTuple(seen[0][1].tools)
  assert.equal(Array.isArray(tool.parameters.properties.blocks.items.properties.position.items), true)
  const openai = { provider: 'deepseek-account', model: 'o', tools: [tool] }
  assert.equal(llm.stream(openai), 's')
  assert.notEqual(seen[1][1], openai)
  noTuple(seen[1][1].tools)
  assert.equal(Array.isArray(tool.parameters.properties.blocks.items.properties.position.items), true)

  const prepared = await llm.prepareCall({ provider: 'vertex-ai', model: 'v', tools: [tool] })
  noTuple(seen[2][1].tools)
  assert.equal(Object.isFrozen(prepared), true)
  assert.equal(prepared.stream({ provider: 'vertex-ai', model: 'v', tools: [{ name: 'snake', input_schema: { type: 'array', items: [{ type: 'string' }, { type: 'integer' }] } }] }), 'p')
  noTuple(seen[3][1].tools)
  assert.equal(seen[3][1].tools[0].input_schema.items.anyOf.length, 2)

  const frozen = Object.freeze({ provider: 'gemini', model: 'g', tools: [placeTool()] })
  llm.stream(frozen)
  noTuple(seen[4][1].tools)
  assert.equal(Array.isArray(frozen.tools[0].parameters.properties.blocks.items.properties.position.items), true)

  unwrapLlmForGoogleSchemas(llm)
  const again = { provider: 'google', model: 'g', tools: [placeTool()] }
  llm.stream(again)
  assert.equal(seen[5][1], again)
  assert.equal(Array.isArray(again.tools[0].parameters.properties.blocks.items.properties.position.items), true)
})

test('wrap again after another replacement still sanitizes', () => {
  const seen = []
  const llm = { stream(options) { seen.push(options) } }
  wrapLlmForGoogleSchemas(llm)
  function replaced(options) { seen.push(['inner', options]) }
  llm.stream = replaced
  wrapLlmForGoogleSchemas(llm)
  llm.stream({ provider: 'google', model: 'm', tools: [placeTool()] })
  assert.equal(seen[0][0], 'inner')
  noTuple(seen[0][1].tools)
})

test('llm/stream listener sanitizes writable google options and still continues when frozen', () => {
  let listener = null
  const ctx = {
    on(name, fn) { if (name === 'llm/stream') listener = fn; return () => { listener = null } },
    get() { return null },
    logger: {},
  }
  const guard = createGoogleSchemaGuard(ctx)
  guard.sync()
  guard.sync()
  assert.equal(typeof listener, 'function')
  const tool = placeTool()
  const tools = [tool]
  const options = { provider: 'vertex', model: 'm', tools }
  assert.equal(listener(options, () => 'next'), 'next')
  assert.notEqual(options.tools, tools)
  noTuple(options.tools)
  assert.equal(Array.isArray(tool.parameters.properties.blocks.items.properties.position.items), true)

  const other = { provider: 'deepseek-official', model: 'm', tools }
  assert.equal(listener(other, () => 1), 1)
  assert.notEqual(other.tools, tools)
  noTuple(other.tools)
  assert.equal(Array.isArray(tool.parameters.properties.blocks.items.properties.position.items), true)

  const frozen = Object.freeze({ provider: 'google', model: 'm', tools: [placeTool()] })
  let called = 0
  assert.equal(listener(frozen, () => { called++; return 7 }), 7)
  assert.equal(called, 1)
  assert.equal(Array.isArray(frozen.tools[0].parameters.properties.blocks.items.properties.position.items), true)
  const size = { type: 'object', properties: { size: { type: 'array', items: [{ type: 'number' }, { type: 'number' }, { type: 'number' }] } } }
  const render = { name: 'mcp__deepslate__render_blocks', parameters: size }
  const deepseek = { provider: 'deepseek-official', tools: [render] }
  assert.equal(applyGoogleToolSanitize(deepseek), true)
  assert.deepEqual(deepseek.tools[0].parameters.properties.size, { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 })
  assert.equal(Array.isArray(render.parameters.properties.size.items), true)
  guard.dispose()
  assert.equal(listener, null)
})

test('guard wraps ctx.llm and injected llm', () => {
  const seen = []
  const llm = { stream(options) { seen.push(options) } }
  let injected = null
  const ctx = {
    llm,
    on() { return () => {} },
    get(name) { return name === 'llm' ? llm : null },
    inject(deps, fn) { injected = fn; return { dispose() { injected = null } } },
    logger: {},
  }
  const guard = createGoogleSchemaGuard(ctx)
  guard.sync()
  llm.stream({ provider: 'google', model: 'm', tools: [placeTool()] })
  noTuple(seen[0].tools)
  const late = { stream(options) { seen.push(['late', options]) } }
  injected({ get: (name) => (name === 'llm' ? late : null) })
  late.stream({ provider: 'google-vertex', model: 'm', tools: [placeTool()] })
  noTuple(seen[1][1].tools)
  guard.dispose()
  const raw = { provider: 'google', model: 'm', tools: [placeTool()] }
  llm.stream(raw)
  assert.equal(seen[2], raw)
})
