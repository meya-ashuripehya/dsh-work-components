import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../../lib/client.js', import.meta.url), 'utf8')
function client(overrides = {}) {
  const states = [], clicks = [], revoked = [], timers = []
  const context = {
    React: { useState: (initial) => [initial, (value) => states.push(value)] },
    h: (type, props, ...children) => ({ type, props, children }),
    mmPreviewUrl: (id) => '/api/file-preview/' + id,
    fetch: async () => ({ ok: true, blob: async () => new Blob(['original image']) }),
    URL: { createObjectURL: () => 'blob:download', revokeObjectURL: (u) => revoked.push(u) },
    document: {
      body: { appendChild: (a) => { a.attached = true } },
      createElement: () => ({ style: {}, click() { clicks.push(this) }, remove() { this.removed = true } }),
    },
    setTimeout: (callback, ms) => timers.push({ callback, ms }),
    ...overrides,
  }
  vm.runInNewContext(source.slice(source.indexOf('function mmDownloadName('), source.indexOf('function MmCard(')), context)
  return { context, states, clicks, revoked, timers }
}

test('download links use original registered file for each file preview type', () => {
  const { context } = client()
  for (const previewKind of ['image', 'video', 'audio', 'pdf', 'word', 'sheet', 'slides', 'text', 'archive']) {
    const node = context.MmMediaDownload({ mm: { file: { previewKind, previewId: 'abc', name: '报告.pdf' } } })
    assert.equal(node.type, 'a')
    assert.equal(node.props.href, '/api/file-preview/abc?download=1')
    assert.equal(node.props.download, '报告.pdf')
    let stopped = false
    node.props.onClick({ stopPropagation() { stopped = true } })
    assert.equal(stopped, true)
  }
})

test('no download control for incomplete or missing media', () => {
  const { context } = client()
  for (const status of ['pending', 'error', 'canceled']) {
    assert.equal(context.MmMediaDownload({ mm: { status, file: { previewId: 'abc' } } }), null)
  }
  assert.equal(context.MmMediaDownload({ mm: {} }), null)
  assert.equal(context.MmMediaDownload({ mm: { asset: { attachment: { attachmentId: 'a' } } } }), null)
})

test('image download saves attachment bytes, preserves filename and releases temporary URL', async () => {
  const { context, clicks, states, revoked, timers } = client()
  const attachment = { attachmentId: 'a', name: 'C:\\images\\原图.png', mediaType: 'image/png' }
  const node = context.MmMediaDownload({ mm: { asset: { attachment } }, loadImage: async (ref) => {
    assert.equal(ref, attachment)
    return 'blob:original'
  } })
  let stopped = false
  await node.props.onClick({ stopPropagation() { stopped = true } })
  assert.equal(stopped, true)
  assert.equal(clicks[0].href, 'blob:download')
  assert.equal(clicks[0].download, '原图.png')
  assert.equal(clicks[0].attached, true)
  assert.equal(clicks[0].removed, true)
  assert.deepEqual(states, [true, '', false])
  assert.equal(revoked.length, 0)
  timers[0].callback()
  assert.deepEqual(revoked, ['blob:download'])
})

test('image download failure restores button and reports a retryable error', async () => {
  const { context, clicks, states } = client({ fetch: async () => ({ ok: false, status: 404 }) })
  const node = context.MmMediaDownload({ mm: { asset: { attachment: { attachmentId: 'a' } } }, loadImage: async () => 'blob:gone' })
  await node.props.onClick({ stopPropagation() {} })
  assert.equal(clicks.length, 0)
  assert.match(states[2], /404/)
  assert.equal(states[3], false)
})
