import { configureCwdPolicy } from './cwd.mjs'
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  noteCwdOptOut,
  onCwdAssemble,
  onPresetPreStep,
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

test('tool-free presets suppress PTC reminders before admission and in historical requests', async () => {
  configureCwdPolicy({ toolFreePresets: 'no-tools' })
  const session = { id: 'ptc-test', header: { agentPreset: 'no-tools' } }
  const text = '<system-reminder>\nThis session has a fresh persistent PTC environment for `cua_run_code`. Recreate variables and object handles before using them. Check files and completed external actions before repeating work.\n</system-reminder>'
  const notice = { role: 'user', source: { kind: 'ptc-mode' }, content: [{ type: 'text', text }] }
  const literal = { ...notice, source: { kind: 'user' } }
  const original = { kind: 'enter', messages: [notice, literal] }
  for (let i = 0; i < 50; i++) {
    const decision = await onPresetPreStep({ session }, async () => original)
    assert.deepEqual(decision.messages, [literal])
    assert.deepEqual(stripCwdMessages({ sessionId: session.id, messages: original.messages }), [literal])
  }
  assert.equal(original.messages.length, 2)
  session.header.agentPreset = 'normal'
  assert.equal(await onPresetPreStep({ session }, async () => original), original)
  assert.equal(stripCwdMessages({ sessionId: session.id, messages: original.messages }), null)
})

test('cwd/model-only opt-outs retain PTC recovery instructions when tools remain allowed', async () => {
  configureCwdPolicy({ cwdOptOutPresets: 'context-only', modelNoticeOptOutPresets: 'context-only' })
  const notice = { role: 'user', source: { kind: 'ptc-mode' }, content: [] }
  const decision = { kind: 'enter', messages: [notice] }
  assert.equal(await onPresetPreStep({ session: { id: 'ptc-allowed', header: { agentPreset: 'context-only' } } }, async () => decision), decision)
})

test('DSH session-only assembly filters cwd and tools and remembers model notice policy', async () => {
  configureCwdPolicy({ toolFreePresets: 'compatibility-test' })
  const live = { ...session('direct-session'), header: { agentPreset: 'compatibility-test' } }
  const direct = { session: live, scope: live }
  const prompt = {
    async assemble(context) {
      assert.equal(context, direct)
      return { contexts: [cwd], tools: [{ name: 'find_tools' }] }
    },
    refreshContext(assembly) { return { ...assembly, contexts: [cwd] } },
  }
  wrapSystemPromptForCwd(prompt)
  const assembled = await prompt.assemble(direct)
  assert.deepEqual(assembled.contexts, [])
  assert.deepEqual(assembled.tools, [])
  const refreshed = prompt.refreshContext(assembled, direct)
  assert.deepEqual(refreshed.contexts, [])
  assert.deepEqual(stripCwdMessages({ sessionId: live.id, messages: [reminder,
    { role: 'user', source: { kind: 'model-selection' }, content: [] }] }), [])
  unwrapSystemPromptForCwd(prompt)
})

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

test('pre-step removes newly generated notices before admission while preserving literal user text', async () => {
  const live = { id: 'before-admission', header: { agentPreset: 'first50-find-tools' } }
  const payload = { agent: { session: live }, signal: new AbortController().signal }
  const literal = { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '[model changed: a to b]' }] }
  const notice = { ...literal, source: { kind: 'model-selection', form: 'notice' } }
  const decision = Object.freeze({ kind: 'enter', messages: Object.freeze([literal, notice, reminder]), marker: 'preserve' })
  const filtered = await onPresetPreStep(payload, async () => decision)
  assert.deepEqual(filtered.messages, [literal])
  assert.equal(filtered.marker, 'preserve')
  assert.equal(decision.messages.length, 3)
  live.header.agentPreset = 'normal'
  assert.equal(await onPresetPreStep(payload, async () => decision), decision)
  assert.equal(stripCwdMessages({ sessionId: live.id, messages: decision.messages }), null)
})

test('pre-step retains rejections, aborted decisions and independently allowed context', async () => {
  configureCwdPolicy({ modelNoticeOptOutPresets: 'model-only' })
  const payload = { session: { id: 'model-only', header: { agentPreset: 'model-only' } } }
  const notice = { role: 'user', source: { kind: 'model-selection' }, content: [] }
  const accepted = { kind: 'enter', messages: [notice, reminder] }
  assert.deepEqual((await onPresetPreStep(payload, async () => accepted)).messages, [reminder])
  const rejected = { kind: 'reject' }
  assert.equal(await onPresetPreStep(payload, async () => rejected), rejected)
  assert.equal(await onPresetPreStep({ ...payload, signal: { aborted: true } }, async () => accepted), accepted)
})

test('final assembly strips required cwd even without a refresh and filters historical model notices', async () => {
  const actual = { ...session('regression'), header: { agentPreset: 'lingsnow' }, snapshotEvents: () => [
    { type: 'agent-preset/selected', data: { agentPreset: 'first50-find-tools' } },
  ] }
  const prompt = { refreshContext: (value) => value, assemble: async () => ({ contexts: [cwd], tools: [{ name: 'find_tools' }] }) }
  wrapSystemPromptForCwd(prompt)
  const out = await prompt.assemble({ agent: { session: actual } })
  assert.deepEqual(out.contexts, [])
  assert.deepEqual(out.tools, [])
  const text = '[model changed: a to b]'
  const user = { role: 'user', content: [{ type: 'text', text }] }
  const notice = { ...user, source: { kind: 'model-selection', form: 'notice' } }
  assert.deepEqual(stripCwdMessages({ sessionId: actual.id, messages: [reminder, notice, user] }), [user])
  assert.equal(stripCwdMessages({ sessionId: 'unrelated', messages: [notice] }), null)
  unwrapSystemPromptForCwd(prompt)
})

test('mixed runtime snapshots lose only cwd, preserving other context and the input', () => {
  noteCwdOptOut({ contexts: [] }, { agent: { session: session('mixed') } })
  const mixed = { ...reminder, source: { ...reminder.source, sections: [cwd, { name: 'clock', text: 'Time: noon' }] },
    content: [{ type: 'text', text: cwd.text + '\nTime: noon' }] }
  const result = stripCwdMessages({ sessionId: 'mixed', messages: [mixed] })
  assert.equal(result[0].content[0].text, '\nTime: noon')
  assert.deepEqual(result[0].source.sections.map((s) => s.name), ['clock'])
  assert.ok(mixed.content[0].text.includes('Current working directory'))
})

test('preset rules independently control cwd and model notices and follow preset changes', async () => {
  configureCwdPolicy({ cwdOptOutPresets: 'cwd-only', modelNoticeOptOutPresets: 'model-only' })
  const state = { id: 'switching', header: { agentPreset: 'model-only' } }
  const notice = { role: 'user', source: { kind: 'model-selection' }, content: [{ type: 'text', text: 'model changed' }] }
  const prompt = { refreshContext: (value) => value, assemble: async () => ({ contexts: [cwd], tools: [{ name: 'keep' }] }) }
  wrapSystemPromptForCwd(prompt)
  const run = async () => {
    const out = await prompt.assemble({ agent: { session: state } })
    return { out, messages: stripCwdMessages({ sessionId: state.id, messages: [reminder, notice] }) }
  }
  let result = await run()
  assert.deepEqual(result.out.contexts, [cwd])
  assert.deepEqual(result.messages, [reminder])
  state.header.agentPreset = 'cwd-only'
  result = await run()
  assert.deepEqual(result.out.contexts, [])
  assert.deepEqual(result.messages, [notice])
  state.header.agentPreset = 'normal'
  result = await run()
  assert.equal(result.messages, null)
  assert.deepEqual(result.out.tools, [{ name: 'keep' }])
  unwrapSystemPromptForCwd(prompt)
})
