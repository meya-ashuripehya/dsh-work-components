import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trackRewriteHandles, withReleasedSession } from './rewrite.mjs'
import { mkdtempSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeSessionLog, readSessionLog } from './zstd-log.mjs'
import { handleSessionApi } from './index.mjs'

function environment() {
  const active = new Map(), sessions = new Map(), steps = []
  const agents = {
    get: (id) => active.get(id),
    async resume({ resumeSessionId: id }) {
      const session = { id, append() {}, snapshotEvents() { return [] } }
      const agent = { id, session, cancel: (_cause, options) => { assert.equal(options.keepInbox, false); steps.push('cancel') },
        whenIdle: async () => steps.push('idle'), followup() { throw new Error('restore must not send a prompt') } }
      active.set(id, agent)
      sessions.set(id, session)
      return { agent, dispose: async () => { steps.push('close-writer'); active.delete(id); sessions.delete(id) } }
    },
  }
  const persistence = { coldLogMemo: new Map([['s', 'stale']]) }
  const services = { agents, sessions: { get: (id) => sessions.get(id) }, sessionPersistence: persistence }
  return { ctx: { get: (name) => services[name] }, agents, active, steps, persistence }
}

test('retract closes the owned writer before rewrite, invalidates memo, and allows clean resume', async () => {
  const env = environment()
  trackRewriteHandles(env.agents)
  await env.agents.resume({ resumeSessionId: 's' })
  const result = await withReleasedSession(env.ctx, 's', async () => {
    env.steps.push('delete')
    await assert.rejects(env.agents.resume({ resumeSessionId: 's' }), /正在删除/)
    return 'deleted'
  })
  assert.equal(result, 'deleted')
  assert.deepEqual(env.steps, ['cancel', 'idle', 'close-writer', 'delete'])
  assert.equal(env.persistence.coldLogMemo.has('s'), false)
  await env.agents.resume({ resumeSessionId: 's' })
  assert.ok(env.active.has('s'))
})

test('an old uncaptured live writer prevents deletion without changing the session', async () => {
  const env = environment()
  await env.agents.resume({ resumeSessionId: 's' })
  let changed = false
  await assert.rejects(withReleasedSession(env.ctx, 's', () => { changed = true }), /重启 DSH/)
  assert.equal(changed, false)
  assert.ok(env.active.has('s'))
  assert.deepEqual(env.steps, [])
})

test('failed disk rewrite releases the admission lock', async () => {
  const env = environment()
  await assert.rejects(withReleasedSession(env.ctx, 's', () => { throw new Error('disk failure') }), /disk failure/)
  await env.agents.resume({ resumeSessionId: 's' })
  assert.ok(env.active.has('s'))
})

test('SQLite or an unknown backend refuses physical recall before closing a live writer', async () => {
  for (const snapshot of [{ location: { kind: 'sqlite', path: 'sessions.sqlite' } }, {}, undefined]) {
    const env = environment()
    env.persistence.stat = async () => snapshot
    trackRewriteHandles(env.agents)
    await env.agents.resume({ resumeSessionId: 's' })
    let changed = false
    await assert.rejects(withReleasedSession(env.ctx, 's', () => { changed = true }), /仅支持 JSONL/)
    assert.equal(changed, false)
    assert.ok(env.active.has('s'))
    assert.deepEqual(env.steps, [])
  }
})

test('a host JSONL location different from the discovered file refuses a rewrite', async () => {
  const env = environment()
  env.persistence.stat = async () => ({ location: { kind: 'jsonl', path: 'different-session.jsonl' } })
  await assert.rejects(withReleasedSession(env.ctx, 's', () => assert.fail('must not write')), /不一致/)
})

test('retract API deletes the persisted turn rather than appending a hidden marker', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsw-delete-api-'))
  process.env.DSH_HOME = home
  const dir = join(home, 'sessions', 'project', 's')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'session.v4.jsonl.zstd')
  writeSessionLog(file, { id: 's', version: 4, cwd: 'C:/test', createdAt: 1 }, [
    { seq: 0, type: 'session/title', time: 1, data: { title: 'keep' } },
    { seq: 1, type: 'turn/start', time: 1, data: { turn: 1 } },
    { seq: 2, type: 'user/message', time: 1, data: { content: [{ type: 'text', text: 'remove' }] } },
    { seq: 3, type: 'turn/end', time: 1, data: { turn: 1 } },
  ])
  const env = environment()
  trackRewriteHandles(env.agents)
  await env.agents.resume({ resumeSessionId: 's' })
  let response
  await handleSessionApi(env.ctx, null, { method: 'POST', headers: {} }, {}, '/session/retract', {
    getConfig: () => ({ sessionControlsEnabled: true }),
    readBody: async () => JSON.stringify({ sessionId: 's', userMessageSeq: 2 }),
    sendJson: (_res, status, body) => { response = { status, body } },
  })
  assert.equal(response.status, 200)
  assert.equal(response.body.applied, 'deleted')
  assert.equal(response.body.backup, null)
  assert.equal(response.body.userText, undefined)
  assert.deepEqual(readSessionLog(file).events.map((e) => e.type), ['session/title'])
  assert.equal(existsSync(join(home, 'repair-backups')), false)
  assert.equal(response.body.restored, true)
  assert.equal(env.active.has('s'), true)
})
