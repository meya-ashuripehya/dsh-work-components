import { configureCwdPolicy } from './cwd.mjs'
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  noteCwdOptOut,
  onCwdAssemble,
  resetCwdOptOutSessions,
  stripCwdMessages,
  wrapSystemPromptForCwd,
  unwrapSystemPromptForCwd,
  currentSessionPreset,
} from './cwd.mjs'

const cwd = { name: 'working-directory:current', text: 'Current working directory: "C:\\\\Program Files\\\\DSH Desktop".' }
const reminder = {
  role: 'user',
  content: [{ type: 'text', text: '<system-reminder>\nThe following information describes your current session:\n\nCurrent working directory: "C:\\\\Program Files\\\\DSH Desktop".\n</system-reminder>' }],
  source: { kind: 'runtime-context', form: 'snapshot', sections: [cwd] },
}
const cleared = {
  role: 'user',
  content: [{ type: 'text', text: '<system-reminder>\nCurrent runtime context: none. Earlier runtime-context snapshots no longer apply.\n</system-reminder>' }],
  source: { kind: 'runtime-context', form: 'snapshot', sections: [] },
}

function session(id, events = []) {
  const bySeq = new Map(events.map((event) => [event.seq, event]))
  return {
    id,
    header: { agentPreset: 'example_persona' },
    surface: { nodes: events.map((event) => event.seq) },
    eventAt: (seq) => bySeq.get(seq),
  }
}

test('preset selection events override the immutable session header', () => {
  const selected = { header: { agentPreset: 'example_persona' }, snapshotEvents: () => [
    { type: 'agent-preset/selected', data: { agentPreset: 'guest' } },
    { type: 'agent-preset/selected', data: { agentPreset: 'first50-find-tools' } },
  ] }
  assert.equal(currentSessionPreset(selected), 'first50-find-tools')
  assert.equal(currentSessionPreset(session('old')), 'example_persona')
})

test('new opted-out session drops working-directory before the first snapshot', async () => {
  resetCwdOptOutSessions()
  const assembly = { contexts: [cwd, { name: 'other', text: 'keep' }] }
  const context = { agent: { session: session('s-new') } }
  const out = await onCwdAssemble(assembly, context, () => assembly)
  assert.deepEqual(out.contexts.map((entry) => entry.name), ['other'])
  const messages = [reminder, { role: 'user', content: [{ type: 'text', text: 'hi' }] }]
  const stripped = stripCwdMessages({ sessionId: 's-new', messages })
  assert.equal(stripped.length, 1)
  assert.equal(stripped[0].content[0].text, 'hi')
  assert.equal(messages.length, 2)
  assert.equal(stripCwdMessages({ sessionId: 's-other', messages }), null)
})

test('existing snapshot is left in place and still removed from the request', () => {
  resetCwdOptOutSessions()
  const existing = {
    seq: 10,
    type: 'user/message',
    data: { source: { kind: 'runtime-context', form: 'snapshot', sections: [cwd] } },
  }
  const assembly = { contexts: [cwd] }
  const changed = noteCwdOptOut(assembly, { agent: { session: session('s-old', [existing]) } })
  assert.equal(changed, false)
  assert.equal(assembly.contexts.length, 1)
  const stripped = stripCwdMessages({
    sessionId: 's-old',
    messages: [reminder, cleared, { role: 'user', content: [{ type: 'text', text: 'next' }] }],
  })
  assert.deepEqual(stripped.map((message) => message.content[0].text), ['next'])
})

test('presets that keep runtime context are unchanged', () => {
  resetCwdOptOutSessions()
  const assembly = { contexts: [cwd] }
  const changed = noteCwdOptOut(assembly, { agent: { session: { ...session('qq'), header: { agentPreset: 'qq-bare' } } } })
  assert.equal(changed, false)
  assert.equal(assembly.contexts[0], cwd)
  assert.equal(stripCwdMessages({ sessionId: 'qq', messages: [reminder] }), null)
})

test('request admission cannot restore required cwd for first50, including existing snapshots', async () => {
  resetCwdOptOutSessions()
  const existing = { seq: 10, type: 'user/message', data: reminder }
  const context = { agent: { session: { ...session('first50', [existing]), header: { agentPreset: 'first50-find-tools' } } } }
  const other = { name: 'other', text: 'keep' }
  const accepted = await onCwdAssemble({ contexts: [cwd, other], sections: [], tools: [] }, context, () => ({ contexts: [cwd, other], sections: [], tools: [] }))
  const systemPrompt = {
    refreshContext(assembly) {
      assert.equal(this, systemPrompt)
      return { ...assembly, contexts: [cwd, other] }
    },
  }
  const original = systemPrompt.refreshContext
  assert.equal(wrapSystemPromptForCwd(systemPrompt), true)
  const wrapped = systemPrompt.refreshContext
  wrapSystemPromptForCwd(systemPrompt)
  assert.equal(systemPrompt.refreshContext, wrapped)
  const refreshed = systemPrompt.refreshContext(Object.freeze(accepted), context)
  assert.deepEqual(refreshed.contexts, [other])
  assert.equal(refreshed.tools, accepted.tools)
  assert.deepEqual(stripCwdMessages({ sessionId: 'first50', messages: [reminder, cleared] }), [])
  const normal = systemPrompt.refreshContext(accepted, { agent: { session: { ...session('normal'), header: { agentPreset: 'qq-bare' } } } })
  assert.deepEqual(normal.contexts, [cwd, other])
  unwrapSystemPromptForCwd(systemPrompt)
  assert.equal(systemPrompt.refreshContext, original)
})

beforeEach(() => configureCwdPolicy({ cwdOptOutPresets: 'example_persona example_persona-chat guest claude chatgpt gemini grok', toolFreePresets: 'first50-find-tools' }))
