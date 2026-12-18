// Exercise reply finalization against an isolated official host, without external sends.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve, join } from 'node:path'
import { ReplyRouter } from '../vendor/wsz987/channel-harness/lib/reply-router.js'
function option(name) {
  const index = process.argv.indexOf(name)
  if (index < 0 || !process.argv[index + 1]) throw Error('Required: ' + name)
  return resolve(process.argv[index + 1])
}
const host = option('--host-dir')
const load = name => import(pathToFileURL(join(host, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href)
const { buildSessionHeader, checkSessionLog } = await load('dsh-session')
const { Session } = await load('dsh-session-store')
const { ArraySessionData } = await load('dsh-session-data')
const { currentSessionMessageProjections } = await import(pathToFileURL(join(host, 'node_modules/@deepseek-ai/dsh-session-format-catalog/lib/types/message-projections.js')).href)
const id = 'session-channel-reader-test'
const session = Session.fromData(new ArraySessionData(checkSessionLog(id, buildSessionHeader(id, { cwd: process.cwd() }), [], 0, 'snapshot'), {}),
  { mode: 'restore', projections: currentSessionMessageProjections })
session.append('turn/start', { turn: 1 })
session.append('assistant/message', { turn: 1, stream: [{ type: 'text-chunks', texts: ['native reply'] }],
  message: { id: 'assistant-1', role: 'assistant', content: [{ type: 'text', text: 'native reply' }] } }, { surfaceOp: 'append' })
assert.equal(typeof session.readEvents, 'function')
for (const channelId of ['telegram', 'qq']) {
  const sent = []
  const router = new ReplyRouter({ config: {}, logger: { warn() {}, error() {} },
    replyContexts: { getTurn: () => ({ conversationType: 'group' }), releaseTurn() {} },
    getBinding: () => ({ sessionId: id, channelId, accountId: 'main', conversationId: 'chat' }),
    getAdapter: () => ({ capabilities: { text: true }, send: async (_target, message) => sent.push(message.text) }),
  })
  await router.finishTurn(session, 1, { kind: 'completed' })
  await router.reconcileSession(session)
  assert.deepEqual(sent, ['native reply', 'native reply'])
}
const report = { runtime: JSON.parse(readFileSync(join(host, 'node_modules/@deepseek-ai/dsh/package.json'))).version,
  node: process.version, network: 'mocked', session: 'official Session + ArraySessionData',
  telegramFinalReply: 'pass', qqFinalReply: 'pass', shutdownReplyReconciliation: 'pass' }
writeFileSync(option('--report'), JSON.stringify(report, null, 2) + '\n')
console.log(report)
