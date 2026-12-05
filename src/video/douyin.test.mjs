import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import {
  DOUYIN_CHROME_REQUIRED,
  allowedDouyinMediaUrl,
  createDouyin,
  douyinChromeStatus,
  douyinContentTypeOf,
  douyinVideoBasename,
  readDouyinPage,
} from './douyin.mjs'

const ID = '7710906517213416730'
const URL = `https://www.douyin.com/video/${ID}`
const MEDIA = 'https://v26-webf.douyinvod.com/test/video.mp4'
const PIC = 'https://p3-sign.douyinpic.com/tos-cn-i-test.jpg'
const DATA = Buffer.from('0000ftypisom0000video-test')
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0x00, 1, 2, 3, 4, 5, 6, 7, 8])
const temp = () => mkdtemp(join(tmpdir(), 'dsh-douyin-'))

test('allowedDouyinMediaUrl and douyinContentTypeOf', () => {
  assert.equal(allowedDouyinMediaUrl(MEDIA, 'video'), true)
  assert.equal(allowedDouyinMediaUrl(PIC, 'image'), true)
  assert.equal(allowedDouyinMediaUrl('http://127.0.0.1/x', 'video'), false)
  assert.equal(douyinContentTypeOf({ url: MEDIA, images: [] }), 'video')
  assert.equal(douyinContentTypeOf({ awemeType: 68, images: [PIC] }), 'images')
  assert.equal(douyinContentTypeOf({ contentType: 'images', images: [PIC] }), 'images')
})

test('readDouyinPage: video SSR vs 图文 images', () => {
  const old = { document: globalThis.document, location: globalThis.location, navigator: globalThis.navigator }
  try {
    globalThis.location = { pathname: `/video/${ID}`, href: URL }
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'test' } })
    globalThis.document = {
      title: 't',
      body: { innerText: '' },
      querySelectorAll(selector) {
        if (selector === 'video') return [{ currentSrc: 'blob:x', getBoundingClientRect: () => ({ width: 0, height: 0 }) }]
        if (selector.startsWith('script')) {
          return [{
            textContent: JSON.stringify({
              aweme_id: ID,
              aweme_type: 68,
              desc: '图文标题',
              images: [{ url_list: [PIC, 'https://evil.test/x.jpg'] }],
            }),
          }]
        }
        return []
      },
    }
    const note = readDouyinPage()
    assert.equal(note.contentType, 'images')
    assert.deepEqual(note.images, [PIC])
    assert.equal(note.title, '图文标题')

    globalThis.document.querySelectorAll = (selector) => {
      if (selector === 'video') return [{ currentSrc: 'blob:x', getBoundingClientRect: () => ({ width: 500, height: 500 }) }]
      if (selector.startsWith('script')) {
        return [{ textContent: JSON.stringify({ aweme_id: ID, aweme_type: 4, video: { playAddr: MEDIA, duration: 12 } }) }]
      }
      return []
    }
    const vid = readDouyinPage()
    assert.equal(vid.contentType, 'video')
    assert.equal(vid.url, MEDIA)
  } finally {
    globalThis.document = old.document
    globalThis.location = old.location
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: old.navigator })
  }
})

test('createDouyin: chrome gate, video download, image carousel', async () => {
  const dir = await temp()
  try {
    const off = createDouyin({ getConfig: () => ({ chromeEnabled: false }), call: async () => ({ ok: false, missing: true }) })
    const blocked = await off.download(URL, dir, { maxBytes: 1000 })
    assert.equal(blocked.error, DOUYIN_CHROME_REQUIRED)

    const call = async (_t, _s, name) => {
      if (name === 'list_pages') return { ok: true, text: `2: ${URL} [selected]` }
      if (name === 'evaluate_script') {
        return { ok: true, text: '```json\n' + JSON.stringify({ pageUrl: URL, contentType: 'video', url: MEDIA, userAgent: 'ua' }) + '\n```' }
      }
      return { ok: true }
    }
    const fetchImpl = async () => new Response(DATA, { headers: { 'content-type': 'video/mp4', 'content-length': String(DATA.length) } })
    const video = createDouyin({ call, fetchImpl })
    const vr = await video.download(URL, dir, { maxBytes: 1000 })
    assert.equal(vr.ok, true)
    assert.equal(vr.contentType, 'video')
    assert.equal(basename(vr.path), douyinVideoBasename(ID))
    assert.deepEqual(await readFile(vr.path), DATA)

    const callImg = async (_t, _s, name) => {
      if (name === 'list_pages') return { ok: true, text: `2: ${URL} [selected]` }
      if (name === 'evaluate_script') {
        return { ok: true, text: '```json\n' + JSON.stringify({ pageUrl: URL, contentType: 'images', images: [PIC], userAgent: 'ua' }) + '\n```' }
      }
      return { ok: true }
    }
    const fetchImg = async (url) => {
      if (url === PIC) return new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } })
      throw new Error('unexpected ' + url)
    }
    const images = createDouyin({ call: callImg, fetchImpl: fetchImg })
    const ir = await images.download(URL, dir, { maxBytes: 500_000 })
    assert.equal(ir.ok, true)
    assert.equal(ir.contentType, 'images')
    assert.equal(ir.paths.length, 1)
    assert.equal(basename(ir.paths[0]), '1.jpg')
    assert.equal(ir.id, ID)
    assert.equal(ir.extname, 'jpg')

    assert.equal(douyinChromeStatus({ chromeEnabled: true }, { schemas: () => [{ name: 'mcp__chrome__list_pages' }] }).connected, true)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('image download: numeric mixed filenames and 200-image default safety cap', async () => {
  const dir = await temp()
  const urls = Array.from({ length: 201 }, (_, i) => `https://p3-sign.douyinpic.com/${i}.${i % 2 ? 'jpg' : 'webp'}`)
  const call = async (_t, _s, name) => {
    if (name === 'list_pages') return { ok: true, text: `2: ${URL} [selected]` }
    if (name === 'evaluate_script') return { ok: true, text: JSON.stringify({ pageUrl: URL, contentType: 'images', images: urls, userAgent: 'ua' }) }
    return { ok: true }
  }
  try {
    const douyin = createDouyin({ call, fetchImpl: async () => new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } }) })
    const r = await douyin.download(URL, dir, { maxBytes: 500_000 })
    assert.equal(r.ok, true)
    assert.equal(r.paths.length, 200)
    assert.equal(basename(r.paths[0]), '1.webp')
    assert.equal(basename(r.paths[1]), '2.jpg')
    assert.equal(basename(r.paths[199]), '200.jpg')
    assert.equal(r.extname, 'mixed')
    assert.equal(r.id, ID)
  } finally { await rm(dir, { recursive: true, force: true }) }
})


test('readDouyinPage: inline script recovers 22 pages, normalizes escaped slashes and deduplicates CDN paths', () => {
  const old = { document: globalThis.document, location: globalThis.location, navigator: globalThis.navigator }
  const urls = Array.from({ length: 22 }, (_, i) => `https://p3-pc-sign.douyinpic.com/aweme_images/page${i + 1}~tplv-dy-aweme-images:q75.webp?sign=test`)
  const mirrors = urls.map((url) => url.replace('p3-pc-sign', 'p9-pc-sign'))
  const jpeg = urls.map((url) => url.replace('.webp', '.jpeg'))
  const watermark = urls[0].replace('~tplv-dy-aweme-images', '~tplv-dy-water-v2')
  const escaped = (text) => text.replaceAll('/', String.fromCharCode(92) + '/')
  const unicodeEscaped = (text) => text.replaceAll('/', String.fromCharCode(92) + 'u002F')
  try {
    globalThis.location = { pathname: '/video/7709798239104551353', href: 'https://www.douyin.com/video/7709798239104551353' }
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'test' } })
    const scripts = [
      { textContent: JSON.stringify([urls[0], urls[1]]) },
      { textContent: 'window.pageData=' + escaped(JSON.stringify([watermark, ...urls, ...jpeg]).replaceAll('?sign=', '?biz_tag=aweme_images&sign=').replaceAll('&', String.fromCharCode(92) + 'u0026')) + unicodeEscaped(JSON.stringify(mirrors)) },
    ]
    globalThis.document = {
      title: '第六集', body: { innerText: '1/22' },
      querySelectorAll(selector) {
        if (selector === 'video') return []
        if (selector === 'script') return scripts
        if (selector === 'img') return [{ currentSrc: mirrors[0] }, { src: jpeg[1] }]
        if (selector.startsWith('script[')) return [{ textContent: JSON.stringify({ aweme_id: '7709798239104551353', aweme_type: 68, desc: '完整标题', images: mirrors.map((u) => ({ url_list: [u] })) }) }]
        return []
      },
    }
    const result = readDouyinPage()
    assert.equal(result.contentType, 'images')
    assert.equal(result.images.length, 22)
    assert.deepEqual(result.images, urls.map((u) => u.replace('?sign=', '?biz_tag=aweme_images&sign=')))
    assert.equal(result.title, '完整标题')
    const query = globalThis.document.querySelectorAll
    globalThis.document.querySelectorAll = (selector) => {
      if (selector === 'video') return [{ currentSrc: MEDIA, duration: 12, getBoundingClientRect: () => ({ width: 500, height: 500 }) }]
      if (selector.startsWith('script[')) return [{ textContent: JSON.stringify({ aweme_id: '7709798239104551353', aweme_type: 4, video: { playAddr: MEDIA, duration: 12 } }) }]
      return query(selector)
    }
    const video = readDouyinPage()
    assert.equal(video.contentType, 'video')
    assert.equal(video.url, MEDIA)

  } finally {
    globalThis.document = old.document
    globalThis.location = old.location
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: old.navigator })
  }
})
