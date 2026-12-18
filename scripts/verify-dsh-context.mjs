// Verify native model-selection middleware and scoped event ordering without an API request.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createGoogleSchemaGuard } from '../src/google-schema/wrap.mjs'
const arg = (name) => {
  const i = process.argv.indexOf(name)
  if (i < 0 || !process.argv[i + 1]) throw Error('Required: ' + name)
  return resolve(process.argv[i + 1])
}
const host = arg('--host-dir')
const load = (name) => import(pathToFileURL(join(host, 'node_modules', '@deepseek-ai', name, 'lib/index.js')).href)
const { Context } = await load('cordis')
const { createScope } = await load('dsh-scope')
const { agentEvents, installModelSelection } = await load('dsh-agent')
const ctx = new Context()
const guard = createGoogleSchemaGuard(ctx, () => ({ toolFreePresets: 'context-test' }))
guard.sync() // Existing plugin loads before per-agent model-selection listeners.
const session = { id: 'context-test-session', header: { agentPreset: 'context-test' },
  requestHeader: () => ({ config: { provider: 'deepseek-account', model: 'deepseek-v4-pro' } }) }
const agent = { id: session.id, session }
const scope = createScope(ctx, agent)
agent.ctx = scope.ctx
const offNative = installModelSelection(agent.ctx)
const dispatch = agentEvents(ctx, agent)
dispatch.emit('agent/created', {}) // Plugin attaches outside the native prepend listener.
const literal = { role: 'user', id: 'literal', source: { kind: 'user' },
  content: [{ type: 'text', text: '[model changed: this is user text]' }] }
const cwd = { role: 'user', id: 'cwd', source: { kind: 'runtime-context', form: 'snapshot',
  sections: [{ name: 'working-directory:current', text: 'Current working directory: test' }] },
  content: [{ type: 'text', text: 'Current working directory: test' }] }
const payload = { messages: [literal], signal: new AbortController().signal, turn: 1, step: 1,
  modelSelection: { provider: 'deepseek-account', model: 'deepseek-flash' } }
const run = () => dispatch.waterfall('agent/pre-step', payload,
  async () => ({ kind: 'enter', messages: [literal, cwd] }))
for (let turn = 1; turn <= 50; turn++) {
  payload.turn = turn
  const decision = await run()
  assert.deepEqual(decision.messages, [literal], 'native notice must be filtered before user/message admission')
}
session.header.agentPreset = 'normal'
assert.equal((await run()).messages.some(m => m.source.kind === 'model-selection'), true)
session.header.agentPreset = 'context-test'
assert.deepEqual((await run()).messages, [literal])
guard.dispose()
assert.equal((await run()).messages.some(m => m.source.kind === 'model-selection'), true)
offNative()
await scope.dispose()
const result = { runtime: JSON.parse(readFileSync(join(host, 'node_modules/@deepseek-ai/dsh-agent/package.json'))).version,
  network: 'none', nativeModelSelectionMiddleware: 'pass', scopedPrependOrdering: 'pass', turns: 50,
  beforeAdmissionFilter: 'pass', literalUserText: 'pass', presetSwitch: 'pass', unloadRestoresNativeBehavior: 'pass' }
writeFileSync(arg('--report'), JSON.stringify(result, null, 2) + '\n')
console.log(result)
