import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import vm from 'node:vm'
import { writeSessionLog, readSessionLog } from './zstd-log.mjs'
import { handleSessionApi } from './index.mjs'
import { trackRewriteHandles } from './rewrite.mjs'

const source = readFileSync(new URL('../../lib/client.js', import.meta.url), 'utf8')
function helpers(scPost) {
  const start = source.indexOf('// <sc-rewrite-recovery>'), end = source.indexOf('// </sc-rewrite-recovery>')
  assert.ok(start >= 0 && end > start)
  const timers = new Set()
  const ctx = { scPost, setTimeout: (fn) => { timers.add(fn); return fn }, clearTimeout: (fn) => timers.delete(fn) }
  vm.runInNewContext(source.slice(start, end) + '\nthis.api={installScRewriteRecovery,scRetractAndRecover,settleSession};', ctx)
  return { ...ctx.api, timers }
}

test('60-round session can retract its last turn and send again without a sticky removed latch', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsw-long-retract-'))
  process.env.DSH_HOME = home
  const id = 'long-session', dir = join(home, 'sessions', 'project', id)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'session.v4.jsonl.zstd')
  const header = { id, version: 4, cwd: 'C:/test', createdAt: 1 }
  const events = []
  const push = (type, data) => { const event = { seq: events.length, type, data, time: 1 }; events.push(event); return event.seq }
  let lastUser
  for (let turn = 1; turn <= 60; turn++) {
    push('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [{ content: [{ type: 'text', text: 'question ' + turn }] }] })
    push('turn/start', { turn })
    push('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
    lastUser = push('user/message', { role: 'user', content: [{ type: 'text', text: 'question ' + turn }] })
    push('assistant/message', { turn, message: { role: 'assistant', content: [{ type: 'text', text: 'answer ' + turn }] } })
    push('turn/end', { turn })
  }
  writeSessionLog(file, header, events)
  const active = new Map(), sessions = new Map()
  const front = { removed: false, openState: 'open', projectionSeq: events.length - 1, resyncs: 0,
    projections: { clear() { front.projectionSeq = -1 } },
    async resync() {
      // Matches the stock client: resync rebuilds history but never clears removed.
      front.history = readSessionLog(file).events
      front.projectionSeq = front.history.at(-1)?.seq ?? -1
      front.resyncs++
    },
    getSnapshot() { return { removed: front.removed, openState: front.openState } },
  }
  const client = { binding: () => ({ session: front }), handleSessionRemoved() { front.removed = true } }
  const agents = { get: (id) => active.get(id), async resume({ resumeSessionId: id }) {
    const session = { id, append() {}, snapshotEvents: () => readSessionLog(file).events }
    const agent = { id, session, cancel() {}, whenIdle: async () => {}, followup(text) {
      const log = readSessionLog(file)
      const turn = log.events.filter((event) => event.type === 'turn/start').length + 1
      for (const [type, data] of [['turn/start', { turn }], ['user/message', { content: [{ type: 'text', text }] }], ['turn/end', { turn }]]) {
        log.events.push({ seq: log.events.length, type, data, time: 2 })
      }
      writeSessionLog(file, log.header, log.events)
    } }
    active.set(id, agent); sessions.set(id, session)
    return { agent, dispose: async () => { active.delete(id); sessions.delete(id); client.handleSessionRemoved(id) } }
  } }
  const ctx = { get: (name) => ({ agents, sessions: { get: (id) => sessions.get(id) } })[name] }
  trackRewriteHandles(agents)
  await agents.resume({ resumeSessionId: id })
  const api = helpers(async (path, body) => {
    let response
    await handleSessionApi(ctx, null, { method: 'POST', headers: {} }, {}, '/session' + path.replace('/session', ''), {
      getConfig: () => ({ sessionControlsEnabled: true }), readBody: async () => JSON.stringify(body),
      sendJson: (_res, status, result) => { response = { status, result } },
    })
    if (response.status !== 200) throw new Error(response.result.error)
    return response.result
  })
  const result = await api.scRetractAndRecover(client, id, lastUser)
  assert.equal(result.restored, true)
  assert.equal(result.clientRefreshed, true)
  assert.equal(front.removed, false)
  assert.equal(front.resyncs, 1)
  assert.equal(front.history.filter((event) => event.type === 'turn/start').length, 59)
  active.get(id).followup('new question')
  const final = readSessionLog(file).events
  assert.equal(final.filter((event) => event.type === 'turn/start').length, 60)
  assert.ok(final.every((event, seq) => event.seq === seq))
  assert.equal(JSON.stringify(final).includes('question 60'), false)
  client.__dswRewriteRecovery.dispose()
})

test('a delayed removal is intercepted after HTTP completion; other sessions and real removals still propagate', () => {
  const removed = [], client = { handleSessionRemoved: (id) => removed.push(id) }
  const original = client.handleSessionRemoved
  const api = helpers(async () => {})
  const guard = api.installScRewriteRecovery(client)
  const end = guard.begin('rewrite')
  end()
  client.handleSessionRemoved('other')
  client.handleSessionRemoved('rewrite')
  assert.deepEqual(removed, ['other'])
  client.handleSessionRemoved('rewrite')
  assert.deepEqual(removed, ['other', 'rewrite'])
  guard.dispose()
  assert.equal(client.handleSessionRemoved, original)
  assert.equal(api.timers.size, 0)
})

test('resync with an open error or a pre-existing removed latch is not reported as recovered', async () => {
  const api = helpers(async () => {})
  for (const snapshot of [{ removed: true }, { openState: 'error' }]) {
    assert.equal(await api.settleSession({ binding: () => ({ session: { resync: async () => {}, getSnapshot: () => snapshot } }) }, 's'), false)
  }
})
