// describeImages：Gemini generateContent 路由（模拟 fetch，不联网）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeImages } from './vision.mjs'
import { GEMINI_API_BASE, INLINE_MAX_BYTES, redact } from './transcribe.mjs'
import { VIDEO_MODEL } from './video.mjs'

const GKEY = 'AIzaFAKEFAKEFAKEFAKEFAKEFAKEFAKE00000'
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b10000000049454e44ae426082', 'hex')

test('describeImages: key header, inline image, skips thought parts, redacts errors', async () => {
  const seen = []
  const fetchImpl = async (url, init) => {
    seen.push({ url, init })
    return {
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [
              { text: 'thinking', thought: true },
              { text: ' 一张红色方块 ' },
            ],
          },
        }],
      }),
    }
  }
  const r = await describeImages({
    fetchImpl,
    apiKey: GKEY,
    images: [{ mimeType: 'image/png', load: async () => PNG }],
    prompt: 'describe',
  })
  assert.deepEqual(r, { ok: true, text: '一张红色方块' })
  assert.equal(seen.length, 1)
  assert.match(seen[0].url, new RegExp(`${GEMINI_API_BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/v1beta/models/${VIDEO_MODEL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:generateContent$`))
  assert.equal(seen[0].init.headers['x-goog-api-key'], GKEY)
  assert.ok(!seen[0].url.includes(GKEY))
  const body = JSON.parse(seen[0].init.body)
  assert.equal(body.contents[0].parts[0].inlineData.mimeType, 'image/png')
  assert.equal(body.contents[0].parts[1].text, 'describe')
  assert.equal(body.generationConfig.thinkingConfig.thinkingBudget, 2048)

  const over = await describeImages({
    fetchImpl,
    apiKey: GKEY,
    images: [{ mimeType: 'image/png', load: async () => Buffer.alloc(INLINE_MAX_BYTES + 1) }],
    prompt: 'x',
  })
  assert.equal(over.ok, false)
  assert.match(over.error, /内联上限/)

  const bad = await describeImages({ fetchImpl: async () => { throw new Error(`key=${GKEY}`) }, apiKey: GKEY, images: [{ load: async () => PNG }], prompt: 'x' })
  assert.equal(bad.ok, false)
  assert.ok(!bad.error.includes(GKEY))
  assert.equal(redact(`x ${GKEY}`, GKEY), 'x ***')

  const safety = await describeImages({
    fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] }) }),
    apiKey: GKEY,
    images: [{ load: async () => PNG }],
    prompt: 'x',
  })
  assert.equal(safety.ok, false)
  assert.match(safety.error, /SAFETY/)
})