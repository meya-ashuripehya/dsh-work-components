import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createImageTools, ImageToolError } from './tools.mjs'

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b10000000049454e44ae426082', 'hex')

test('describe_image: local absolute path → Gemini text', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-img-'))
  const file = join(dir, 'a.png')
  await writeFile(file, PNG)
  const calls = []
  const tools = createImageTools({
    getSettings: () => ({ enabled: true, model: 'gemini-test' }),
    getConfig: () => ({ videoCredentialSource: 'apiKey' }),
    getGemini: () => ({
      resolveKey: async () => ({ key: 'test-key', via: 'test' }),
      fetch: () => async (url, init) => {
        calls.push({ url, init })
        return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'red pixel' }] } }] }) }
      },
    }),
  })
  try {
    const tool = tools[0]
    const r = await tool.execute({ paths: [file] })
    assert.equal(r.text, 'red pixel')
    assert.deepEqual(r.paths, ['a.png'])
    assert.equal(calls.length, 1)
    assert.equal(calls[0].init.headers['x-goog-api-key'], 'test-key')
    await assert.rejects(tool.execute({ paths: ['relative.png'] }), (e) => e instanceof ImageToolError && /绝对路径/.test(e.message))
    await assert.rejects(tool.execute({ paths: ['https://x/y.png'] }), (e) => e instanceof ImageToolError && /远程/.test(e.message))
  } finally { await rm(dir, { recursive: true, force: true }) }
})