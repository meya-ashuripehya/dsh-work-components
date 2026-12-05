import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { HIDDEN_FEATURES, withHiddenFeatureDefaults } from './feature-policy.mjs'

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const start = source.indexOf('var FEATURES = ['), end = source.indexOf('\n];', start)
const policyStart = source.indexOf('// <feature-maturity-policy>'), policyEnd = source.indexOf('// </feature-maturity-policy>')
const ctx = { ICONS: new Proxy({}, { get: () => '' }) }
vm.runInNewContext(source.slice(start, end + 3) + '\n' + source.slice(policyStart, policyEnd) + '\nthis.features=FEATURES; this.maturity=featureMaturity;', ctx)

test('every hidden feature stays opt-in and uses the development label', () => {
  const hidden = ctx.features.filter((feature) => feature.hidden === true)
  assert.deepEqual(Array.from(hidden, (f) => f.id).sort(), Object.keys(HIDDEN_FEATURES).sort())
  const defaults = withHiddenFeatureDefaults({ calendarEnabled: true })
  for (const feature of hidden) {
    assert.equal(ctx.maturity(feature), 'development')
    const key = HIDDEN_FEATURES[feature.id]
    if (key) assert.equal(defaults[key], false)
  }
  assert.equal(defaults.calendarEnabled, true)
  assert.equal(withHiddenFeatureDefaults({ chatroomEnabled: true }).chatroomEnabled, true)
})

test('visible features without individual end-to-end evidence are experimental', () => {
  for (const feature of ctx.features.filter((f) => !f.hidden)) assert.equal(ctx.maturity(feature), 'experimental')
  assert.equal(ctx.maturity({ maturity: 'verified' }), 'experimental')
  assert.equal(ctx.maturity({ maturity: 'verified', verificationEvidence: 'record' }), null)
  assert.equal(ctx.maturity({ hidden: true, maturity: 'verified', verificationEvidence: 'record' }), 'development')
})

test('hidden runtime enable schemas default to false', () => {
  const host = readFileSync(new URL('./index.mjs', import.meta.url), 'utf8')
  const chat = readFileSync(new URL('./chatroom/seats.mjs', import.meta.url), 'utf8')
  for (const key of Object.values(HIDDEN_FEATURES).filter(Boolean)) {
    assert.match(host + chat, new RegExp(`['"]?${key}['"]?: z\\.boolean\\(\\)\\.default\\(false\\)`))
  }
  assert.match(chat, /chatroomSeats: z\.array\(z\.any\(\)\)\.default\(\[\]\)/)
})
