import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getGlobalDispatcher } from 'undici'
import { isQQApiOrigin, QQDirectDispatcher, installQQDirectNetwork } from './network.mjs'
import { QQ_KEYS } from './index.mjs'

test('only exact official HTTPS QQ API origins bypass the proxy', () => {
  for (const host of ['bots.qq.com', 'api.sgroup.qq.com', 'sandbox.api.sgroup.qq.com']) assert.equal(isQQApiOrigin(`https://${host}`), true)
  for (const origin of ['https://api.telegram.org', 'https://api.deepseek.com', 'https://bots.qq.com.example.org', 'http://bots.qq.com', 'https://bots.qq.com:8443', 'invalid']) assert.equal(isQQApiOrigin(origin), false)
  const calls = []
  const previous = { dispatch: (...args) => { calls.push(['proxy', ...args]); return false } }
  const direct = { dispatch: (...args) => { calls.push(['direct', ...args]); return true } }
  let enabled = true
  const router = new QQDirectDispatcher(previous, direct, () => enabled)
  const handler = {}
  const options = { origin: new URL('https://bots.qq.com'), path: '/app/getAppAccessToken' }
  assert.equal(router.dispatch(options, handler), true)
  assert.equal(calls[0][1], options)
  assert.equal(calls[0][2], handler)
  router.dispatch({ origin: 'https://api.telegram.org' }, handler)
  enabled = false
  router.dispatch(options, handler)
  assert.deepEqual(calls.map((call) => call[0]), ['direct', 'proxy', 'proxy'])
})

test('multiple QQ mounts share one router and restore the host dispatcher on last disposal', async () => {
  const original = getGlobalDispatcher()
  const releaseA = installQQDirectNetwork()
  const router = getGlobalDispatcher()
  const releaseB = installQQDirectNetwork()
  assert.equal(getGlobalDispatcher(), router)
  await releaseA()
  await releaseA()
  assert.equal(getGlobalDispatcher(), router)
  await releaseB()
  assert.equal(getGlobalDispatcher(), original)
})

test('system proxy mode keeps the host dispatcher and the setting triggers a QQ restart', async () => {
  assert.ok(QQ_KEYS.includes('qqUseSystemProxy'))
  const original = getGlobalDispatcher()
  const release = installQQDirectNetwork({ useSystemProxy: true })
  assert.equal(getGlobalDispatcher(), original)
  await release()
  assert.equal(getGlobalDispatcher(), original)
  const stopDirect = installQQDirectNetwork({ useSystemProxy: false })
  assert.notEqual(getGlobalDispatcher(), original)
  await stopDirect()
  assert.equal(getGlobalDispatcher(), original)
})
