import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createQQMediaFetcher, installQQImageDiagnostics } from './media.mjs'
import { hydrateMediaParts } from '../../../vendor/wsz987/channel-qq/lib/media-hydrator.js'
import { toHarnessUserMessage } from '../../../vendor/wsz987/channel-harness/lib/message-converter.js'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlS8AAAAASUVORK5CYII=', 'base64')

test('QQ proxy-off downloads use direct dispatcher and produce a real attachment end to end', async () => {
  const records = [], direct = { close: async () => {} }
  const fetcher = createQQMediaFetcher({ direct, report: (entry) => records.push(entry), fetchImpl: async (_url, options) => {
    assert.equal(options.dispatcher, direct)
    assert.equal(options.redirect, 'manual')
    return new Response(png, { headers: { 'content-type': 'application/octet-stream' } })
  } })
  const parts = [{ type: 'image', url: 'https://multimedia.nt.qq.com.cn/download?rkey=secret', alt: 'photo.png' }]
  await hydrateMediaParts(parts, fetcher)
  assert.equal(parts[0].localData.byteLength, png.length)
  const message = await toHarnessUserMessage({ channel: 'qq', message: { content: parts } }, {
    saveImage: async (input) => ({ attachmentId: 'sha256:test', mediaType: input.mediaType, bytes: input.data.length, name: input.name }),
  })
  assert.equal(message.content[0].type, 'image')
  assert.equal(message.content[0].attachment.mediaType, 'image/png')
  assert.equal(records[0].stage, 'download')
  assert.equal(JSON.stringify(records).includes('secret'), false)
  await fetcher.dispose()
})

test('QQ proxy-on inherits host routing; download failures are recorded without URL credentials', async () => {
  const records = []
  const fetcher = createQQMediaFetcher({ useSystemProxy: true, direct: { close: async () => {} }, report: (entry) => records.push(entry),
    fetchImpl: async (_url, options) => {
      assert.equal(options.dispatcher, undefined)
      throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
    } })
  const parts = [{ type: 'image', url: 'https://multimedia.nt.qq.com.cn/download?rkey=secret', alt: 'photo.png' }]
  await hydrateMediaParts(parts, fetcher)
  assert.equal(parts[0].localData, undefined)
  assert.equal(records[0].code, 'ECONNRESET')
  assert.equal(records[0].ok, false)
  assert.equal(JSON.stringify(records).includes('secret'), false)
  await fetcher.dispose()
})

test('diagnostics distinguish missing download bytes from attachment-store failures', async () => {
  const records = []
  class Bridge {
    saveImageHook() { return async () => { throw Object.assign(new Error('save failed'), { code: 'ATTACHMENT_WRITE_FAILED' }) } }
  }
  installQQImageDiagnostics(Bridge, (entry) => records.push(entry))
  const bridge = new Bridge()
  const commit = bridge.saveImageHook({ channel: 'qq', message: { content: [{ type: 'image', localData: png }] } }, 's')
  await assert.rejects(commit({ data: png }), /save failed/)
  assert.equal(records[0].stage, 'ingress')
  assert.equal(records[0].bytes, png.length)
  assert.deepEqual(records[1], { stage: 'attachment', ok: false, code: 'ATTACHMENT_WRITE_FAILED' })
})
