import test from 'node:test'
import assert from 'node:assert/strict'
import { handleDownloadProxy, handlePathPick, localOnlyRefusal } from './path-pick.mjs'

function req(addr, site) {
  return { method: 'POST', socket: { remoteAddress: addr }, headers: site ? { 'sec-fetch-site': site } : {} }
}

test('path pick accepts only loopback requests', () => {
  assert.equal(localOnlyRefusal(req('127.0.0.1')), null)
  assert.equal(localOnlyRefusal(req('::ffff:127.0.0.1')), null)
  assert.match(localOnlyRefusal(req('192.168.1.8')), /本机/)
  assert.match(localOnlyRefusal(req('10.0.0.2')), /本机/)
  assert.match(localOnlyRefusal(req('127.0.0.1', 'cross-site')), /cross-site/)
  assert.match(localOnlyRefusal(req('127.0.0.1', 'same-site')), /cross-site/)
})

test('a refused request never opens the picker', async () => {
  let called = false
  const sent = []
  await handlePathPick(req('192.168.0.2'), {}, {
    sendJson: (_res, status, body) => sent.push({ status, body }),
    readBody: async () => '{"kind":"file"}',
    pick: async () => { called = true; return 'S:\\secret.txt' },
  })
  assert.equal(called, false)
  assert.equal(sent[0].status, 403)
})

test('a successful pick returns the absolute path and not file contents', async () => {
  const sent = []
  await handlePathPick(req('127.0.0.1'), {}, {
    sendJson: (_res, status, body) => sent.push({ status, body }),
    readBody: async () => '{"kind":"dir"}',
    pick: async ({ kind }) => kind === 'dir' ? 'S:\\TRIX\\dsh-workbench' : '',
  })
  assert.equal(sent[0].status, 200)
  assert.deepEqual(sent[0].body, { ok: true, path: 'S:\\TRIX\\dsh-workbench' })
  assert.equal(JSON.stringify(sent[0].body).includes('function'), false)
})

test('a non-absolute pick result is refused', async () => {
  const sent = []
  await handlePathPick(req('::1'), {}, {
    sendJson: (_res, status, body) => sent.push({ status, body }),
    readBody: async () => '{}',
    pick: async () => 'relative\\file.txt',
  })
  assert.equal(sent[0].status, 400)
})

test('download proxy is also loopback-only', () => {
  const sent = []
  handleDownloadProxy(req('8.8.8.8'), {}, { sendJson: (_res, status, body) => sent.push({ status, body }) })
  assert.equal(sent[0].status, 403)
})
