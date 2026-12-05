import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, open, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createDouyinTools, formatRange, pickEvictions } from './douyin-tools.mjs'
import { douyinVideoBasename } from './douyin.mjs'
import { videoSettings } from './index.mjs'

const ID = '7710906517213416730'
const URL = `https://www.douyin.com/video/${ID}`
const DATA = Buffer.from('0000ftypisom0000video-test')
const TEXT = '图文描述'

test('douyin tool: stable filenames, download reuse, answer cache', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-douyin-tool-'))
  let downloads = 0
  let generates = 0
  const cfg = { videoGeminiKey: 'douyin-tool-test', douyinCacheDir: dir }
  const douyin = {
    async download(url, into) {
      downloads++
      const path = join(into, douyinVideoBasename(ID))
      await writeFile(path, DATA)
      return { ok: true, contentType: 'video', path, bytes: DATA.length, title: '标题', duration: 12, canonicalUrl: URL }
    },
  }
  const g = {
    resolveKey: async () => ({ key: cfg.videoGeminiKey }),
    fetch: () => async (_url, init) => {
      generates++
      JSON.parse(init.body)
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: TEXT }] } }] }))
    },
  }
  const tools = createDouyinTools({ getSettings: () => videoSettings(cfg), getConfig: () => cfg, getGemini: () => g, douyin, videosRoot: () => dir })
  const tool = tools[0]
  try {
    const first = await tool.execute({ source: URL })
    assert.notEqual(first.cached, true)
    assert.equal(first.contentType, 'video')
    assert.equal(first.text, TEXT)
    assert.equal(first.bytes, DATA.length)
    assert.equal(first.title, '标题')
    assert.equal(first.duration, 12)
    assert.equal(first.canonicalUrl, URL)
    assert.equal(downloads, 1)
    assert.equal(generates, 1)
    const saved = join(dir, ID, douyinVideoBasename(ID))
    assert.equal((await stat(saved)).size, DATA.length)

    const second = await tool.execute({ source: URL })
    assert.equal(second.cached, true)
    assert.equal(second.text, TEXT)
    assert.equal(downloads, 1)
    assert.equal(generates, 1)

    const third = await tool.execute({ source: URL, question: '有什么不同？' })
    assert.notEqual(third.cached, true)
    assert.equal(downloads, 1)
    assert.equal(generates, 2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('douyin tool: image carousel naming and cache', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-douyin-tool-'))
  let downloads = 0
  const cfg = { videoGeminiKey: 'douyin-img-test', douyinCacheDir: dir }
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0x00, 1, 2, 3])
  const douyin = {
    async download(url, into) {
      downloads++
      const p = join(into, '1.jpg')
      await writeFile(p, JPEG)
      return { ok: true, contentType: 'images', paths: [p], bytes: JPEG.length, title: '图', canonicalUrl: url, imageCount: 1 }
    },
  }
  const g = {
    resolveKey: async () => ({ key: cfg.videoGeminiKey }),
    fetch: () => async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })),
  }
  const tools = createDouyinTools({ getSettings: () => videoSettings(cfg), getConfig: () => cfg, getGemini: () => g, douyin, videosRoot: () => dir })
  try {
    await tools[0].execute({ source: URL })
    const again = await tools[0].execute({ source: URL })
    assert.equal(again.cached, true)
    assert.equal(downloads, 1)
    assert.equal(again.imageCount, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('formatRange: single, uniform and mixed extensions', () => {
  assert.equal(formatRange(1, 'webp'), '1.webp')
  assert.equal(formatRange(29, 'webp'), '1~29.webp')
  assert.equal(formatRange(29, ['webp', 'jpg', 'webp']), '1~29（jpg/webp 混合）')
  assert.equal(formatRange(29, 'mixed'), '1~29（jpg/webp 混合）')
})

test('pickEvictions: oldest first, current folder survives even when over budget', () => {
  const entries = [
    { name: 'new', bytes: 60, mtimeMs: 3 },
    { name: 'old', bytes: 60, mtimeMs: 1 },
    { name: 'middle', bytes: 60, mtimeMs: 2 },
  ]
  assert.deepEqual(pickEvictions({ entries, maxBytes: 120, keep: 'new' }), ['old'])
  assert.deepEqual(pickEvictions({ entries, maxBytes: 50, keep: 'old' }), ['middle', 'new'])
  assert.deepEqual(pickEvictions({ entries: [entries[0]], maxBytes: 1, keep: 'new' }), [])
})

test('describe=false: persists images without Gemini, restarts reuse disk in numeric order', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-douyin-tool-'))
  const cfg = { douyinCacheDir: root, videoCredentialSource: 'serviceAccount' }
  let downloads = 0
  const deps = {
    getSettings: () => videoSettings(cfg), getConfig: () => cfg,
    getGemini: () => { throw new Error('Gemini must not be accessed') },
    douyin: { async download(url, dir) {
      downloads++
      const paths = []
      for (let i = 1; i <= 12; i++) {
        const p = join(dir, `${i}.${i % 2 ? 'jpg' : 'webp'}`)
        await writeFile(p, Buffer.from([i]))
        paths.push(p)
      }
      return { ok: true, contentType: 'images', paths, title: 'saved title', canonicalUrl: url }
    } },
  }
  try {
    const first = await createDouyinTools(deps)[0].execute({ source: URL, describe: false })
    assert.equal(first.dir, join(root, ID))
    assert.equal(first.files, '1~12（jpg/webp 混合）')
    assert.equal(first.count, 12)
    assert.equal(first.imageCount, 12)
    assert.equal(Object.hasOwn(first, 'text'), false)
    assert.equal(Object.hasOwn(first, 'cached'), false)
    assert.equal((await readdir(first.dir)).filter((f) => /^\d+\./.test(f)).length, 12)
    assert.deepEqual(await readFile(join(first.dir, '12.webp')), Buffer.from([12]))

    const order = []
    cfg.videoCredentialSource = 'apiKey'
    deps.getGemini = () => ({
      resolveKey: async () => ({ key: 'test-key' }),
      fetch: () => async (_url, init) => {
        const body = JSON.parse(init.body)
        for (const part of body.contents.flatMap((c) => c.parts)) {
          if (part.inlineData) order.push(Buffer.from(part.inlineData.data, 'base64')[0])
        }
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'abcdefghijkl' }] } }] }))
      },
    })
    const tool = createDouyinTools(deps)[0]
    const second = await tool.execute({ source: URL, maxChars: 5 })
    assert.equal(second.text, 'abcde\n…（已截断）')
    assert.equal(second.truncated, true)
    assert.equal(second.title, 'saved title')
    assert.notEqual(second.cached, true)
    assert.deepEqual(order, Array.from({ length: 12 }, (_, i) => i + 1))
    const third = await tool.execute({ source: URL, maxChars: 100 })
    assert.equal(third.cached, true)
    assert.equal(third.text, 'abcdefghijkl')
    assert.equal(Object.hasOwn(third, 'truncated'), false)
    assert.equal(downloads, 1)
    assert.ok(tool.output.render({}, first).every((part) => part.type === 'text'))
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('LRU: only new writes prune, oldest victim removed, oversized current folder retained', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-douyin-tool-'))
  const cfg = { douyinCacheDir: root, douyinCacheMaxMB: 1 }
  async function sizedFile(path, mb) {
    const f = await open(path, 'w')
    try { await f.truncate(mb * 1024 * 1024) } finally { await f.close() }
  }
  const deps = { getSettings: () => videoSettings(cfg), getConfig: () => cfg,
    douyin: { async download(url, dir) {
      const path = join(dir, douyinVideoBasename(ID))
      await sizedFile(path, 60)
      return { ok: true, contentType: 'video', path }
    } },
  }
  try {
    for (const [name, time] of [['old', 1000], ['middle', 2000]]) {
      const dir = join(root, name)
      await mkdir(dir)
      await sizedFile(join(dir, '1.jpg'), 30)
      await utimes(dir, new Date(time), new Date(time))
    }
    const tool = createDouyinTools(deps)[0]
    await tool.execute({ source: URL, describe: false })
    assert.deepEqual((await readdir(root)).sort(), [ID, 'middle'].sort())
    await sizedFile(join(root, ID, douyinVideoBasename(ID)), 110)
    await tool.execute({ source: URL, describe: false })
    assert.ok((await readdir(root)).includes('middle'))
    const nextID = '7710906517213416731'
    const next = await tool.execute({ source: URL.replace(ID, nextID), describe: false })
    assert.equal(next.dir, join(root, nextID))
    assert.deepEqual(await readdir(root), [nextID])
    // 超限的当前作品依然保留；不把容量限制变成下载失败。
    deps.douyin.download = async (url, dir) => {
      const path = join(dir, douyinVideoBasename(ID))
      await sizedFile(path, 110)
      return { ok: true, contentType: 'video', path }
    }
    await tool.execute({ source: URL, describe: false })
    assert.deepEqual(await readdir(root), [ID])
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('download failure leaves completed files on disk', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-douyin-tool-'))
  try {
    const cfg = { douyinCacheDir: root }
    const tool = createDouyinTools({ getSettings: () => videoSettings(cfg), getConfig: () => cfg,
      douyin: { async download(url, dir) {
        await writeFile(join(dir, '1.jpg'), DATA)
        return { ok: false, error: 'second image failed' }
      } },
    })[0]
    await assert.rejects(tool.execute({ source: URL, describe: false }), /second image failed/)
    assert.deepEqual(await readFile(join(root, ID, '1.jpg')), DATA)
  } finally { await rm(root, { recursive: true, force: true }) }
})


test('short links use resolved work ID, missing ID falls back without interrupting download', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-douyin-tool-'))
  let calls = 0
  const cfg = { douyinCacheDir: root }
  const douyin = {
    extract: async () => ({ id: ID }),
    async download(url, dir) {
      calls++
      const path = join(dir, douyinVideoBasename(ID))
      await writeFile(path, DATA)
      return { ok: true, contentType: 'video', path, canonicalUrl: URL }
    },
  }
  try {
    const tool = createDouyinTools({ getSettings: () => videoSettings(cfg), getConfig: () => cfg, douyin })[0]
    const short = await tool.execute({ source: 'https://v.douyin.com/abc123/', describe: false })
    assert.equal(short.dir, join(root, ID))
    const canonical = await tool.execute({ source: URL, describe: false })
    assert.equal(canonical.dir, short.dir)
    assert.equal(calls, 1)
    douyin.extract = async () => ({})
    const unknown = await tool.execute({ source: 'https://v.douyin.com/xyz123/', describe: false })
    assert.match(unknown.dir, /unknown-\d+$/)
    assert.equal(calls, 2)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('description failure preserves downloaded media', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-douyin-tool-'))
  const cfg = { douyinCacheDir: root }
  try {
    const tool = createDouyinTools({
      getSettings: () => videoSettings(cfg), getConfig: () => cfg,
      getGemini: () => ({ resolveKey: async () => ({ key: 'test-key' }), fetch: () => async () => new Response('{}', { status: 400 }) }),
      douyin: { async download(url, dir) {
        const path = join(dir, '1.jpg')
        await writeFile(path, DATA)
        return { ok: true, contentType: 'images', paths: [path] }
      } },
    })[0]
    await assert.rejects(tool.execute({ source: URL }), /图文理解失败/)
    assert.deepEqual(await readFile(join(root, ID, '1.jpg')), DATA)
  } finally { await rm(root, { recursive: true, force: true }) }
})
