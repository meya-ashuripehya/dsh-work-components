import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { ReplyRouter } from '../../vendor/wsz987/channel-harness/lib/reply-router.js'

const events = [
  { type: 'turn/start', data: { turn: 1 } },
  { type: 'assistant/message', data: { turn: 1, stream: [{ type: 'text-chunks', texts: ['reply'] }] } },
]
function fixture() {
  const sent = [], released = [], errors = []
  const adapter = { capabilities: { text: true }, send: async (_target, message) => { sent.push(message.text) } }
  const router = new ReplyRouter({
    config: { maxTextLength: 4096 },
    logger: { warn() {}, error: (...args) => errors.push(args) },
    replyContexts: { getTurn: () => ({ conversationType: 'group' }), releaseTurn: (...args) => released.push(args) },
    getBinding: () => ({ sessionId: 'test', channelId: 'telegram', accountId: 'main', conversationId: 'chat' }),
    getAdapter: () => adapter,
  })
  return { router, sent, released, errors }
}

test('turn-end fallback uses async readEvents without touching retired getters', async () => {
  const f = fixture()
  let reads = 0
  const session = { id: 'test', async readEvents() { reads++; return events },
    get events() { assert.fail('retired Session.events read') },
    snapshotEvents() { assert.fail('deprecated snapshot read') },
  }
  await f.router.finishTurn(session, 1, { kind: 'completed' })
  assert.deepEqual(f.sent, ['reply'])
  assert.equal(reads, 1)
  assert.equal(f.released.length, 1)
})

test('shutdown reconciliation reads the new async session API once', async () => {
  const f = fixture()
  let reads = 0
  await f.router.reconcileSession({ id: 'test', async readEvents() { reads++; return events } })
  assert.equal(reads, 1)
  assert.deepEqual(f.sent, ['reply'])
})

test('older session snapshots and persisted event arrays remain supported', async () => {
  for (const session of [{ id: 'test', snapshotEvents: () => events }, { id: 'test', events }]) {
    const f = fixture()
    await f.router.finishTurn(session, 1, { kind: 'completed' })
    assert.deepEqual(f.sent, ['reply'])
  }
})

test('failed event reads release reply context and reject without falling back globally', async () => {
  const f = fixture()
  await assert.rejects(f.router.finishTurn({ id: 'test', readEvents: async () => { throw Error('read failed') },
    get events() { assert.fail('must not mask the read failure') },
  }, 1, { kind: 'completed' }), /read failed/)
  assert.equal(f.released.length, 1)
  assert.deepEqual(f.sent, [])
})

test('event-listener finalization rejection is logged and does not become an unhandled rejection', async () => {
  const f = fixture()
  f.router.onSessionEvent({ id: 'test', readEvents: async () => { throw Error('read failed') } },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
  await setImmediate()
  assert.equal(f.errors.length, 1)
  assert.match(f.errors[0][0], /turn finalization failed/)
  assert.equal(f.released.length, 1)
})
