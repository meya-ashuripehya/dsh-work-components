import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import {
  TELEGRAM_FILE_MAX_BYTES,
  classifyPreview,
  fileRefsFromToolResult,
  installFileDelivery,
  loadLocalFile,
  mmFileBlock,
  openFilePreview,
  readStoredFile,
  registerFilePreview,
  streamFilePreview,
} from './files.mjs'

test('loadLocalFile reads a local file and rejects a URL', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tg-file-'))
  try {
    const path = join(dir, 'note.txt')
    writeFileSync(path, 'hello')
    const loaded = loadLocalFile(path)
    assert.equal(loaded.name, 'note.txt')
    assert.equal(loaded.bytes, 5)
    assert.equal(loaded.mimeType, 'text/plain')
    assert.equal(Buffer.from(loaded.data).toString(), 'hello')
    assert.throws(() => loadLocalFile('https://example.com/a.pdf'), /remote URLs/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('fileRefsFromToolResult reads presentation meta and file blocks', () => {
  const refs = fileRefsFromToolResult({
    data: {
      meta: { telegramFile: { attachmentId: 'a', name: 'report.pdf', bytes: 12 } },
      message: { content: [{ type: 'file', attachment: { attachmentId: 'b', name: 'raw.bin', bytes: 4 } }] },
    },
  })
  assert.deepEqual(refs.map((ref) => ref.attachmentId), ['a', 'b'])
  assert.equal(fileRefsFromToolResult({
    data: { meta: { telegramFile: { attachmentId: 'big', name: 'huge.zip', bytes: TELEGRAM_FILE_MAX_BYTES + 1 } } },
  }).length, 0)
})

test('deliver sends a stored file as a document', async () => {
  const sent = []
  class Router {
    constructor() {
      this.pendingFiles = new Map()
      this.attachCtx = {
        get(name) {
          if (name !== 'attachments') return undefined
          return {
            async *readFileStream() {
              yield new Uint8Array([1, 2, 3])
            },
          }
        },
      }
      this.options = { replyContexts: { getTurn: () => true }, logger: { warn() {} } }
    }
    collectToolResultImages() {}
    async deliverTurnImages() {}
    dispose() {}
  }
  assert.equal(installFileDelivery(Router), true)
  const router = new Router()
  router.collectToolResultImages({ id: 's1' }, {
    data: {
      turn: 2,
      meta: { telegramFile: { attachmentId: 'file-1', name: 'note.txt', bytes: 3 } },
    },
  })
  await router.deliverTurnImages('s1', 2, {
    adapter: { capabilities: { file: true }, send: async (_target, message) => { sent.push(message) } },
    target: { conversationId: '-100' },
  })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].parts[0].type, 'file')
  assert.equal(sent[0].parts[0].name, 'note.txt')
  assert.equal(sent[0].parts[0].mimeType, 'text/plain')
  assert.deepEqual([...sent[0].parts[0].localData], [1, 2, 3])
})

test('deliver reads a local path when the attachment store has no files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tg-file-path-'))
  try {
    const path = join(dir, 'report.pdf')
    writeFileSync(path, '%PDF')
    const sent = []
    class Router {
      constructor() {
        this.options = { replyContexts: { getTurn: () => true }, logger: { warn() {} } }
      }
      collectToolResultImages() {}
      async deliverTurnImages() {}
      dispose() {}
    }
    assert.equal(installFileDelivery(Router), true)
    const router = new Router()
    router.collectToolResultImages({ id: 's2' }, {
      data: {
        turn: 1,
        meta: { telegramFile: { name: 'report.pdf', bytes: 4, path } },
      },
    })
    await router.deliverTurnImages('s2', 1, {
      adapter: { send: async (_target, message) => { sent.push(message) } },
      target: { conversationId: '1' },
    })
    assert.equal(sent.length, 1)
    assert.equal(sent[0].parts[0].mimeType, 'application/pdf')
    assert.equal(Buffer.from(sent[0].parts[0].localData).toString(), '%PDF')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('mmFileBlock picks a card kind from the file type', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tg-file-card-'))
  const previous = process.env.DSH_WORKBENCH_DATA_DIR
  process.env.DSH_WORKBENCH_DATA_DIR = dir
  try {
    assert.equal(classifyPreview('notes.txt'), 'text')
    assert.equal(classifyPreview('clip.mp4'), 'video')
    assert.equal(classifyPreview('sheet.xlsx'), 'sheet')
    const path = join(dir, 'notes.txt')
    writeFileSync(path, 'hello file')
    const id = registerFilePreview({ path, name: 'notes.txt', mimeType: 'text/plain', bytes: 10 })
    assert.equal(openFilePreview(id).size, 10)
    assert.equal(openFilePreview('nope'), null)
    const text = mmFileBlock({
      name: 'notes.txt', bytes: 10, mimeType: 'text/plain', previewKind: 'text', previewId: id, text: 'hello file',
    })
    assert.equal(text.type, 'mm')
    assert.equal(text.kind, 'document')
    assert.equal(text.file.previewKind, 'text')
    assert.equal(text.file.text, 'hello file')
    const video = mmFileBlock({
      name: 'clip.mp4', bytes: 4, mimeType: 'video/mp4', previewKind: 'video', previewId: id,
    })
    assert.equal(video.kind, 'video')
    const image = mmFileBlock({
      name: 'a.png', bytes: 4, mimeType: 'image/png', previewKind: 'image', previewId: id,
      image: { attachmentId: 'img', mediaType: 'image/png', bytes: 4, width: 8, height: 8, name: 'a.png' },
    })
    assert.equal(image.kind, 'image')
    assert.equal(image.asset.attachment.attachmentId, 'img')
  } finally {
    if (previous === undefined) delete process.env.DSH_WORKBENCH_DATA_DIR
    else process.env.DSH_WORKBENCH_DATA_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  }
})

test('readStoredFile falls back to fileHostPath', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tg-file-host-'))
  try {
    const path = join(dir, 'a.bin')
    writeFileSync(path, Buffer.from([9, 8]))
    const data = await readStoredFile({
      readFileStream() { throw new Error('unsupported') },
      fileHostPath() { return path },
    }, { attachmentId: 'x', name: 'a.bin', bytes: 2 })
    assert.deepEqual([...data], [9, 8])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})


test('media download returns original bytes and attachment disposition; previews and Range remain inline', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'media-download-'))
  const previous = process.env.DSH_WORKBENCH_DATA_DIR
  process.env.DSH_WORKBENCH_DATA_DIR = dir
  let server
  try {
    const data = Buffer.from('original-file-bytes')
    const path = join(dir, '测试 文件.mp4')
    writeFileSync(path, data)
    const id = registerFilePreview({ path, name: '测试 文件.mp4', mimeType: 'video/mp4', bytes: data.length })
    server = createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost')
      streamFilePreview(req, res, url.pathname.slice(1), { download: url.searchParams.get('download') === '1' })
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const base = `http://127.0.0.1:${server.address().port}/${id}`
    const downloaded = await fetch(base + '?download=1')
    assert.equal(downloaded.status, 200)
    assert.match(downloaded.headers.get('content-disposition'), /^attachment;/)
    assert.ok(downloaded.headers.get('content-disposition').includes(encodeURIComponent('测试 文件.mp4')))
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), data)
    const head = await fetch(base + '?download=1', { method: 'HEAD' })
    assert.equal(head.headers.get('content-length'), String(data.length))
    assert.match(head.headers.get('content-disposition'), /^attachment;/)
    const ranged = await fetch(base, { headers: { Range: 'bytes=1-4' } })
    assert.equal(ranged.status, 206)
    assert.match(ranged.headers.get('content-disposition'), /^inline;/)
    assert.deepEqual(Buffer.from(await ranged.arrayBuffer()), data.subarray(1, 5))
    const missing = await fetch(base.replace(id, '0'.repeat(32)) + '?download=1')
    assert.equal(missing.status, 404)
    await missing.text()
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve))
    if (previous === undefined) delete process.env.DSH_WORKBENCH_DATA_DIR
    else process.env.DSH_WORKBENCH_DATA_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  }
})
