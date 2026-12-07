import { configureCwdPolicy } from './cwd.mjs'
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { noteCwdOptOut, resetCwdOptOutSessions, wrapSystemPromptForCwd, unwrapSystemPromptForCwd } from './cwd.mjs'
import { applyGoogleToolSanitize, sanitizeGoogleRequest, wrapLlmForGoogleSchemas, unwrapLlmForGoogleSchemas } from '../google-schema/wrap.mjs'

function markTestSession() {
  resetCwdOptOutSessions()
  noteCwdOptOut({ contexts: [] }, { agent: { session: { id: 'test-no-tools', header: { agentPreset: 'example_persona' },
    snapshotEvents: () => [{ type: 'agent-preset/selected', data: { agentPreset: 'first50-find-tools' } }] } } })
}

function request() {
  const finder = { name: 'find_tools', deferLoading: true }
  return Object.freeze({ sessionId: 'test-no-tools', provider: 'deepseek-account',
    tools: [finder, { name: 'working_directory' }], toolHistory: { tools: [finder], updates: [{ messageId: 'update', additions: [finder] }] },
    messages: [{ id: 'update', role: 'developer', content: [{ type: 'tool-addition', toolName: 'find_tools' }] },
      { role: 'user', content: [{ type: 'text', text: 'hello' }] }] })
}

function assertEmptyTools(out) {
  assert.deepEqual(out.tools, [])
  assert.deepEqual(out.toolHistory.tools, [])
  assert.deepEqual(out.toolHistory.updates, [])
  assert.equal(out.messages.length, 1)
  assert.equal(out.messages[0].role, 'user')
}

test('final request guard removes finder and incremental references independently of discovery settings', () => {
  markTestSession()
  const input = request()
  assertEmptyTools(sanitizeGoogleRequest(input))
  const mutable = { ...input }
  assert.equal(applyGoogleToolSanitize(mutable), true)
  assertEmptyTools(mutable)
  assert.equal(input.tools.length, 2)
  assert.equal(input.messages.length, 2)
  const normal = sanitizeGoogleRequest({ ...input, sessionId: 'normal' })
  assert.equal(normal.tools.length, 2)
})

test('stream, prepared stream and registration all send zero declarations for the blank preset', async () => {
  markTestSession()
  const sent = []
  const llm = { stream: (options) => sent.push(options), prepareCall: async () => ({ stream: (options) => sent.push(options) }),
    streamWithRegistration: (options) => sent.push(options) }
  wrapLlmForGoogleSchemas(llm)
  const input = request()
  llm.stream(input)
  ;(await llm.prepareCall({ sessionId: input.sessionId })).stream(input)
  llm.streamWithRegistration(input)
  assert.equal(sent.length, 3)
  sent.forEach(assertEmptyTools)
  unwrapLlmForGoogleSchemas(llm)
})

test('late MCP registrations never enter the test preset assembly used by request/header', async () => {
  resetCwdOptOutSessions()
  let catalog = [{ name: 'find_tools' }]
  const service = {
    async assemble(context) {
      assert.equal(this, service)
      assert.ok(context.agent)
      // Native SystemPrompt restores registered tools AFTER its waterfall.
      return Object.freeze({ sections: [], contexts: [], tools: catalog })
    },
    refreshContext: (assembly) => assembly,
  }
  const originalAssemble = service.assemble
  wrapSystemPromptForCwd(service)
  const wrapped = service.assemble
  wrapSystemPromptForCwd(service)
  assert.equal(service.assemble, wrapped)
  const context = { agent: { session: { id: 'late-tools', header: { agentPreset: 'first50-find-tools' } } } }
  const first = await service.assemble(context)
  catalog = [...catalog, ...['docs', 'execute', 'search', 'submit_feedback', 'whoami'].map((name) => ({ name: 'mcp__cloudflare__' + name }))]
  const second = await service.assemble(context)
  assert.deepEqual(first.tools, [])
  assert.deepEqual(second.tools, [])
  // The AgentLoop compares these lists to form tool-addition blocks.
  const previousNames = new Set(first.tools.map((tool) => tool.name))
  assert.deepEqual(second.tools.filter((tool) => !previousNames.has(tool.name)), [])
  const normal = await service.assemble({ agent: { session: { id: 'normal', header: { agentPreset: 'example_persona' } } } })
  assert.equal(normal.tools, catalog)
  assert.equal(normal.tools.length, 6)
  unwrapSystemPromptForCwd(service)
  assert.equal(service.assemble, originalAssemble)
})

beforeEach(() => configureCwdPolicy({ cwdOptOutPresets: 'example_persona example_persona-chat guest claude chatgpt gemini grok', toolFreePresets: 'first50-find-tools' }))
