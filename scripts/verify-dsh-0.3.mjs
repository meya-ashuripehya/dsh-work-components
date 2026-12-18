import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Use an isolated installation of the official host; never add it to production dependencies.
function option(name) {
  const index = process.argv.indexOf(name)
  if (index < 0 || !process.argv[index + 1]) throw Error('Required: ' + name)
  return resolve(process.argv[index + 1])
}
const hostDir = option('--host-dir')
async function hostImport(path) { return import(pathToFileURL(join(hostDir, 'node_modules', path)).href) }

const { Context } = await hostImport('@deepseek-ai/cordis/lib/index.js')
const { buildSessionHeader, checkSessionLog } = await hostImport('@deepseek-ai/dsh-session/lib/index.js')
const { Session } = await hostImport('@deepseek-ai/dsh-session-store/lib/index.js')
const { ArraySessionData } = await hostImport('@deepseek-ai/dsh-session-data/lib/index.js')
const { JsonlSessionPersistence } = await hostImport('@deepseek-ai/dsh-session-persistence-jsonl/lib/index.js')
const { currentSessionMessageProjections } = await hostImport('@deepseek-ai/dsh-session-format-catalog/lib/types/message-projections.js')
import { truncateSession } from '../src/session-controls/ops.mjs'
import { withReleasedSession } from '../src/session-controls/rewrite.mjs'
import { currentSessionPreset } from '../src/host-context/cwd.mjs'

const home = option('--home')
if (existsSync(home)) throw Error('--home must be a new directory for isolated test data')
mkdirSync(home, { recursive: true })
process.env.DSH_HOME = home
const ctx = new Context()
const persistence = new JsonlSessionPersistence(ctx, { root: join(home, 'sessions') })
const id = 'session-compat-' + Date.now()
const header = buildSessionHeader(id, { cwd: home, agentPreset: 'initial' })
const make = (events) => Session.fromData(new ArraySessionData(
  checkSessionLog(id, header, events, 0, 'snapshot'), {}),
  { mode: 'restore', projections: currentSessionMessageProjections })
let live = make([])
live.append('agent-preset/selected', { agentPreset: 'compatibility-test' })
for (let turn = 1; turn <= 50; turn++) {
  live.append('turn/start', { turn })
  live.append('user/message', { role: 'user', source: { kind: 'user' }, id: 'user-' + turn,
    content: [{ type: 'text', text: 'turn-' + turn }] }, { surfaceOp: 'append' })
  live.append('turn/end', { turn, reason: { kind: 'completed' } })
}
assert.equal(currentSessionPreset(live), 'compatibility-test')
const original = live.snapshotEvents()
let writer = await persistence.create(header)
await writer.append(original)
await writer.flush()
await writer.close()
const target = original.find(e => e.type === 'user/message' && e.data.id === 'user-50')
const result = await withReleasedSession({ sessionPersistence: persistence }, id,
  () => truncateSession(id, target.seq, { createBackup: false }))
assert.equal(result.deletedEvents, 3)
writer = await persistence.open(id, 'write')
const read = await writer.read()
live = make(read.events)
assert.equal(live.snapshotEvents().some(e => e.data?.id === 'user-50'), false)
const before = read.events.length
live.append('turn/start', { turn: 50 })
live.append('user/message', { role: 'user', source: { kind: 'user' }, id: 'replacement',
  content: [{ type: 'text', text: 'continues after recall' }] }, { surfaceOp: 'append' })
live.append('turn/end', { turn: 50, reason: { kind: 'completed' } })
await writer.append(live.snapshotEvents(before))
await writer.flush()
await writer.close()
const reader = await persistence.open(id, 'read')
const final = await reader.read()
assert.equal(final.events.length, original.length + 1) // Official restore adds a resume marker.
assert.equal(final.events.some(e => e.data?.id === 'replacement'), true)
await reader.close()
const evidence = { runtime: JSON.parse(readFileSync(join(hostDir, 'node_modules/@deepseek-ai/dsh/package.json'))).version, node: process.version, turns: 50,
  presetSelection: 'pass', jsonlWriteAndRead: 'pass', physicalRecall: 'pass',
  officialReopenAfterRecall: 'pass', appendAfterRecall: 'pass' }
writeFileSync(option('--report'), JSON.stringify(evidence, null, 2))
console.log(evidence)
