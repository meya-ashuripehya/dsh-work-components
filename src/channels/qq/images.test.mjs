import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hydrateMediaParts } from '../../../vendor/wsz987/channel-qq/lib/media-hydrator.js'
import { toHarnessUserMessage } from '../../../vendor/wsz987/channel-harness/lib/message-converter.js'

test('QQ extensionless CDN images remain attachments with generic or incorrect MIME hints', async () => {
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlS8AAAAASUVORK5CYII=', 'base64')
  for (const mimeType of ['application/octet-stream', 'text/plain', undefined]) {
    const parts = [{ type: 'image', url: 'https://qq.example/download?rkey=opaque', alt: 'photo.png' }]
    await hydrateMediaParts(parts, { fetchBounded: async () => ({ data: bytes, mimeType }) })
    let saved
    const message = await toHarnessUserMessage({ channel: 'qq', sender: { id: 'owner' }, message: { content: parts } }, {
      saveImage: async (input) => {
        saved = input
        return { attachmentId: 'sha256:test', mediaType: input.mediaType, name: input.name, width: 1, height: 1, bytes: bytes.length }
      },
    })
    assert.equal(saved.mediaType, 'image/png')
    assert.deepEqual(saved.data, bytes)
    assert.equal(message.content[0].type, 'image')
    assert.equal(message.content[0].attachment.name, 'photo.png')
  }
})
