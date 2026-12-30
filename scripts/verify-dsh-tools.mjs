// Exercise card discovery through the official DSH 0.3 registry, without game downloads or model calls.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createCardsFeature } from '../src/cards/index.mjs'
import { trackPluginTools } from '../src/google-tool-cap/ownership.mjs'
import { createSessionFindTools } from '../src/google-tool-cap/find-tools.mjs'
import { createPinStore } from '../src/google-tool-cap/pins.mjs'
import { listCatalog } from '../src/chatroom/tool-selector.mjs'
import { mountPlugin, pluginReady } from '../src/cordis-compat.mjs'
const arg = (name) => {
  const i = process.argv.indexOf(name)
  if (i < 0 || !process.argv[i + 1]) throw Error('Required: ' + name)
  return resolve(process.argv[i + 1])
}
const host = arg('--host-dir')
const load = name => import(pathToFileURL(join(host, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href)
const { Context, Service } = await load('cordis')
const { ToolsService } = await load('dsh-tools')
const { NativeToolRegistry } = await load('dsh-tool-registry-native')
const { createScope } = await load('dsh-scope')
// The registry's prompt contribution is irrelevant to catalog lookup.
class Prompt extends Service {
  constructor(ctx) { super(ctx, 'systemPrompt') }
  tools() { return () => {} }
}
const ctx = new Context()
new Prompt(ctx)
new ToolsService(ctx)
const offRoot = ctx.tools.setRoot(new NativeToolRegistry())
let feature, tracker
const config = { cardsEnabled: false }
const plugin = mountPlugin(ctx, { name: 'tool-catalog-verification', apply(sub) {
  tracker = trackPluginTools(sub)
  feature = createCardsFeature(sub, () => config)
} })
await pluginReady(plugin)
const agent = { id: 'card-discovery-test' }
const scope = createScope(ctx, agent)
const finder = createSessionFindTools({ getTools: () => ctx.tools, pins: createPinStore(),
  getOwnedNames: subject => tracker.names(subject) })
await feature.sync()
assert.equal(listCatalog(ctx.tools, agent).length, 0)
config.cardsEnabled = true
await feature.sync()
for (let i = 0; i < 20 && ctx.tools.getAll(agent).length !== 5; i++) await new Promise(setImmediate)
assert.equal(ctx.tools.getAll(agent).length, 5)
assert.equal(tracker.names(agent).size, 5)
const result = await finder.execute({ query: 'play a card game with the user, deal cards, poker deck' }, { agent })
assert.equal(result.ok, true)
assert.ok(result.tools.includes('card_play'))
assert.deepEqual((await finder.execute({ query: 'card_open' }, { agent })).tools, ['card_open'])
const lift = scope.ctx.tools.restrict({ deny: ['card_open'] })
assert.equal(listCatalog(ctx.tools, agent).some(t => t.name === 'card_open'), false)
assert.equal(tracker.names(agent).has('card_open'), false)
lift()
// A chat/tool-free scope must not regain tools through catalog discovery or old pins.
const denyAll = scope.ctx.tools.restrict({ deny: ctx.tools.getAll(agent).map(tool => tool.name) })
assert.equal(listCatalog(ctx.tools, agent).length, 0)
assert.equal(tracker.names(agent).size, 0)
const deniedLookup = await finder.execute({ query: 'card_open' }, { agent })
assert.deepEqual(deniedLookup.tools || [], [])
denyAll()
config.cardsEnabled = false
await feature.sync()
assert.equal(ctx.tools.getAll(agent).length, 0)
assert.equal(tracker.names(agent).size, 0)
await feature.dispose()
await plugin.dispose()
await scope.dispose()
offRoot()
const report = { runtime: JSON.parse(readFileSync(join(host, 'node_modules/@deepseek-ai/dsh-tools/package.json'))).version,
  network: 'none', registry: 'official ToolsService + NativeToolRegistry', cardToolCount: 5,
  enabledDiscovery: 'pass', reportedQuery: 'pass', exactCardOpen: 'pass', scopedRestrictions: 'pass', allToolsDenied: 'pass', disabledRemoval: 'pass' }
writeFileSync(arg('--report'), JSON.stringify(report, null, 2) + '\n')
console.log(report)
