/**
 * 抖音单一入口：Chrome 取页 → 自动判别视频 / 图文 → 直连下载。
 * TikTok 仍在 browser-video.mjs；此处只处理 kind === 'douyin' 的链接。
 */
import { open, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Agent, fetch as httpFetch, ProxyAgent } from 'undici'
import { videoDownloadProxy } from './download-proxy.mjs'
import { callMcpTool, jsonOf, mcpToolNames } from '../connect-lib.mjs'
import { shortVideoLink } from '../chatroom/video.mjs'

/** 抖音识别的前置条件：Chrome 组件须已连接。未连接时原样展示，不打开页面。 */
export const DOUYIN_CHROME_REQUIRED = '抖音作品识别（视频或图文）必须有已连接的「工作组件 › Chrome」。请先连接后再试。'

export function douyinChromeBlock(cfg, tools) {
  if (cfg?.chromeEnabled === false) return DOUYIN_CHROME_REQUIRED
  const names = mcpToolNames(tools, 'chrome')
  if (Array.isArray(names) && !names.includes('mcp__chrome__list_pages')) return DOUYIN_CHROME_REQUIRED
  return ''
}

/** 会话/聊天室落盘用的稳定文件名（不含目录）。 */
export function douyinVideoBasename(id) {
  const safe = String(id || '').replace(/[^\w-]/g, '_')
  return `douyin-${safe}.mp4`
}

export function douyinChromeStatus(cfg, tools) {
  if (cfg?.videoDouyin === false) return { linkEnabled: false, connected: null }
  if (douyinChromeBlock(cfg, tools)) return { linkEnabled: true, connected: false }
  if (!Array.isArray(mcpToolNames(tools, 'chrome'))) return { linkEnabled: true, connected: null }
  return { linkEnabled: true, connected: true }
}

/** Douyin 图文 aweme_type（含图集 / 笔记）。 */
export const DOUYIN_IMAGE_AWEME_TYPES = new Set([2, 68, 69, 151, 152])

const VIDEO_HOSTS = ['douyinvod.com', 'douyin.com', 'douyincdn.com', 'idouyinvod.com']
const IMAGE_HOSTS = ['douyinpic.com', 'douyincdn.com', 'byteimg.com', 'ibyteimg.com', 'douyinstatic.com']

function hostAllowed(hostname, hosts) {
  const h = String(hostname || '').toLowerCase()
  return hosts.some((x) => h === x || h.endsWith('.' + x))
}

/** @param {'video'|'image'} kind */
export function allowedDouyinMediaUrl(raw, kind = 'video') {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false
    const hosts = kind === 'image' ? IMAGE_HOSTS : VIDEO_HOSTS
    return hostAllowed(u.hostname, hosts)
  } catch { return false }
}

/** 浏览器内执行：判别视频 / 图文并提取媒体地址；不读取或导出 Cookie。 */
export function readDouyinPage() {
  const id = location.pathname.match(/\/(?:video|share\/video|note)\/(\d+)/)?.[1]
    || location.pathname.match(/\/(\d{15,25})\/?$/)?.[1]
  let contentType = ''
  let url = ''
  const images = []
  let title = document.title
  let duration = 0
  let awemeType = 0

  function pickMediaUrl(addr) {
    if (typeof addr === 'string') return addr
    if (Array.isArray(addr)) return addr.find((s) => typeof s === 'string' && /^https:\/\//.test(s)) || ''
    const list = addr?.url_list || addr?.urlList || []
    return list.find((s) => typeof s === 'string' && /^https:\/\//.test(s)) || list[0] || ''
  }
  function pushImage(raw) {
    if (typeof raw !== 'string' || !/^https:\/\//.test(raw)) return
    if (raw.includes('douyinstatic.com/avatar')) return
    if (!images.includes(raw)) images.push(raw)
  }
  function collectImages(node) {
    for (const img of node?.images || node?.image_list || []) {
      pushImage(pickMediaUrl(img?.url_list || img?.urlList || img?.download_url_list || img))
    }
    for (const img of node?.image_post_info?.images || []) {
      pushImage(pickMediaUrl(img?.display_image || img?.url_list))
    }
  }

  const candidates = [...document.querySelectorAll('video')].map((v) => ({ v, r: v.getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0 && r.height > 0)
    .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)
  const fromVideo = candidates.map(({ v }) => v.currentSrc || v.src).find((s) => /^https:\/\//.test(s) && !s.includes('douyinstatic.com'))
  if (fromVideo) { url = fromVideo; duration = candidates[0]?.v.duration || 0 }

  // 首选：作品图完整清单内联在一个无 id 的 <script> 里（约 150 KB）。
  // 页面 DOM 只渲染当前页那几张（图文是分页轮播），靠 DOM 永远拿不全。
  // 注意两个坑：① 斜杠可能被转义成 \/ 或 \u002F，先还原；② 同一张图有 p3/p9
  // 两个 CDN 镜像，只有主机名不同，必须按路径去重，否则数量直接翻倍。
  let 图文脚本 = ''
  for (const s of document.querySelectorAll('script')) {
    const t = s.textContent || ''
    if (t.length > 500 && t.includes('aweme_images') && t.length > 图文脚本.length) 图文脚本 = t
  }
  if (图文脚本) {
    const 规范化 = 图文脚本.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/\\u0026/gi, '&')
    const 候选 = [...规范化.matchAll(/https?:\/\/[^"'\\\s]*aweme_images[^"'\\\s]*/g)].map((m) => m[0])
    const 已见路径 = new Set()
    for (const u of 候选) {
      // `dy-water-v2` 是带水印版本，`dy-aweme-images` 才是干净原图
      if (!u.includes('~tplv-dy-aweme-images')) continue
      let 路径 = u
      // 同一页还会同时提供 webp/jpeg 等转换版本，原图标识在 ~tplv 之前。
      try { 路径 = new URL(u).pathname.split('~tplv')[0] } catch {}
      if (已见路径.has(路径)) continue
      已见路径.add(路径)
      pushImage(u)
    }
  }

  const 图文脚本命中 = images.length > 0
  // 完整清单命中后不能再混入 DOM 的镜像、格式或签名变体。
  if (!图文脚本命中) {
    for (const img of document.querySelectorAll('img')) {
      const src = img.currentSrc || img.src || ''
      if (/aweme_images/.test(src)) pushImage(src)
    }
  }

  let visited = 0
  const walk = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 35) return
    // 抖音的底部 JSON 有几 MB、嵌套几十层，不设访问上限会把 evaluate 的时间耗光。
    if ((visited += 1) > 200000) return
    const aid = String(node.aweme_id || node.awemeId || node.id || '')
    const hit = !id || !aid || aid === id
    if (hit && node.aweme_type != null) awemeType = Number(node.aweme_type ?? node.awemeType) || awemeType
    if (hit && node.desc) title = node.desc
    if (hit && node.video) {
      const v = node.video
      duration = Number(v.duration || duration) || duration
      const addr = v.playAddr || v.play_addr || v.downloadAddr || v.download_addr
      const s = typeof addr === 'string' ? addr : pickMediaUrl(addr)
      if (s && /^https:\/\//.test(s)) url = s
    }
    if (hit && !图文脚本命中) collectImages(node)
    for (const child of Object.values(node)) if (child && typeof child === 'object') walk(child, depth + 1)
  }

  for (const s of document.querySelectorAll('script[type="application/json"],script#RENDER_DATA,script#SIGI_STATE,script#__UNIVERSAL_DATA_FOR_REHYDRATION__')) {
    try {
      const t = s.textContent.trim()
      walk(JSON.parse(t.startsWith('%') ? decodeURIComponent(t) : t))
    } catch {}
  }

  const imageTypes = new Set([2, 68, 69, 151, 152])
  if (images.length && (!url || imageTypes.has(awemeType))) contentType = 'images'
  else if (url) contentType = 'video'
  else if (images.length) contentType = 'images'

  return {
    pageUrl: location.href,
    contentType,
    url,
    images,
    title: String(title).slice(0, 300),
    duration: Number.isFinite(duration) ? duration : 0,
    awemeType,
    userAgent: navigator.userAgent,
    blocked: /验证码|验证后|verify to continue|log in to watch/i.test(document.body?.innerText || ''),
  }
}

export function douyinContentTypeOf(state) {
  if (!state) return ''
  if (state.contentType === 'video' || state.contentType === 'images') return state.contentType
  const t = Number(state.awemeType)
  if (DOUYIN_IMAGE_AWEME_TYPES.has(t) && Array.isArray(state.images) && state.images.length) return 'images'
  if (state.url) return 'video'
  if (Array.isArray(state.images) && state.images.length) return 'images'
  return ''
}

export function createDouyin({
  getTools,
  getConfig = () => ({}),
  call = callMcpTool,
  fetchImpl = httpFetch,
  wait = delay,
  timeoutMs = 120000,
} = {}) {
  let tail = Promise.resolve()
  const resolvedLinks = new Map()

  const invoke = async (name, args, timeout = 15000) => {
    const r = await call(getTools?.(), 'chrome', name, args, timeout)
    if (!r.ok || r.value?.isError) {
      throw new Error(r.missing ? DOUYIN_CHROME_REQUIRED : `Chrome ${name} 失败，请检查浏览器连接后重试。`)
    }
    return r
  }

  async function extract(link, signal) {
    signal?.throwIfAborted()
    const blocked = douyinChromeBlock(getConfig(), getTools?.())
    if (blocked) throw new Error(blocked)
    let pages
    try {
      pages = (await invoke('list_pages', {})).text || ''
    } catch (e) {
      if (signal?.aborted || e?.name === 'AbortError') throw e
      throw new Error(DOUYIN_CHROME_REQUIRED)
    }
    const rows = [...pages.matchAll(/^\s*(\d+):.*?(https?:\/\/[^\s)]+)/gm)]
    const previousIds = new Set(rows.map((m) => m[1]))
    let page = rows.find((m) => {
      const p = shortVideoLink(m[2])
      return p && p.kind === 'douyin' && (p.id === link.id || p.url === link.url || p.url === resolvedLinks.get(link.url))
    })
    if (!page) {
      try { await invoke('new_page', { url: link.url, background: false, timeout: 25000 }, 30000) } catch (e) {
        if (/请启用/.test(e.message)) throw e
      }
      pages = (await invoke('list_pages', {})).text || ''
      page = [...pages.matchAll(/^\s*(\d+):.*?(https?:\/\/[^\s)]+)/gm)].reverse().find((m) => {
        const p = shortVideoLink(m[2])
        return p && p.kind === 'douyin' && (p.id === link.id || p.url === link.url || (link.id.startsWith('share-') && !previousIds.has(m[1])))
      })
    }
    if (!page) throw new Error('未找到抖音作品标签页，请在 Chrome 中打开分享链接后重试。')
    const pageId = Number(page[1])
    await invoke('select_page', { pageId })
  // 图文是懒加载的：不滚到底，DOM 里只会出现首屏那几张（实测 40 张只来 20 张）。
  // 先滚一遍把内容全逼出来，再交给 readDouyinPage 统计；滚动失败不影响主流程。
  try {
    await invoke('evaluate_script', {
      pageId,
      waitForStableDom: false,
      function: `async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
        let last = 0
        for (let i = 0; i < 40; i++) {
          window.scrollBy(0, window.innerHeight * 0.9)
          await sleep(300)
          const h = document.body.scrollHeight
          if (h === last && i > 4) break
          last = h
        }
        window.scrollTo(0, 0)
        await sleep(400)
        return { scrolled: true }
      }`,
    }, 30000)
  } catch {}
    const deadline = Date.now() + timeoutMs
    let state
    do {
      signal?.throwIfAborted()
      const r = await invoke('evaluate_script', { pageId, function: readDouyinPage.toString(), waitForStableDom: false })
      const fenced = r.text?.match(/```(?:json)?\s*([\s\S]*?)```/)
      try { state = fenced ? JSON.parse(fenced[1]) : jsonOf(r) } catch { state = null }
      const canonical = shortVideoLink(state?.pageUrl)
      const ctype = douyinContentTypeOf(state)
      if (canonical && canonical.kind === 'douyin' && (canonical.id === link.id || link.id.startsWith('share-'))) {
        resolvedLinks.set(link.url, canonical.url)
        if (resolvedLinks.size > 200) resolvedLinks.delete(resolvedLinks.keys().next().value)
        if (ctype === 'video' && state?.url && allowedDouyinMediaUrl(state.url, 'video')) {
          return { ...state, contentType: 'video', id: canonical.id, referer: canonical.url }
        }
        if (ctype === 'images' && state?.images?.length) {
          return { ...state, contentType: 'images', id: canonical.id, referer: canonical.url }
        }
      }
      await wait(1500, undefined, { signal })
    } while (Date.now() < deadline)
    throw new Error(state?.blocked
      ? '页面要求登录或验证码：请在 Chrome 中完成后重新调用；不会自动绕过验证。'
      : '浏览器尚未取得可下载内容（可能仍在加载、作品受限或不受支持）。请确认页面能正常展示后重试。')
  }

  async function streamBinary(url, dest, { referer, userAgent, maxBytes, signal, kind = 'video' }) {
    if (!allowedDouyinMediaUrl(url, kind === 'image' ? 'image' : 'video')) {
      throw new Error(kind === 'image' ? '图片地址不属于受支持的抖音 CDN。' : '视频资源地址不属于受支持的抖音 CDN。')
    }
    const cfg = getConfig() || {}
    const proxy = videoDownloadProxy(cfg, 'douyin')
    let dispatcher
    if (proxy) dispatcher = new ProxyAgent(proxy)
    else dispatcher = new Agent()
    try {
      const budget = AbortSignal.timeout(330000)
      const downloadSignal = signal ? AbortSignal.any([signal, budget]) : budget
      let current = url
      let res
      for (let hop = 0; hop < 6; hop++) {
        res = await fetchImpl(current, {
          signal: downloadSignal,
          dispatcher,
          redirect: 'manual',
          headers: { 'user-agent': userAgent, referer, 'accept-encoding': 'identity' },
        })
        if (![301, 302, 303, 307, 308].includes(res.status)) break
        const location = res.headers.get('location')
        await res.body?.cancel()
        if (!location || hop === 5) throw new Error('下载重定向失败。')
        current = new URL(location, current).href
      }
      if (!res.ok) { await res.body?.cancel(); throw new Error(`下载被拒绝（HTTP ${res.status}），请刷新页面后重试。`) }
      const size = Number(res.headers.get('content-length')) || 0
      const tooLarge = () => new Error(`文件超过 ${Math.floor(maxBytes / 1024 / 1024)} MB 上限。`)
      if (maxBytes > 0 && size > maxBytes) { await res.body?.cancel(); throw tooLarge() }
      const type = res.headers.get('content-type') || ''
      if (kind === 'video' && /text\/|json|mpegurl|dash\+xml/i.test(type)) {
        await res.body?.cancel()
        throw new Error('取得的资源不是可上传的视频文件，请确认页面能播放后重试。')
      }
      const handle = await open(dest + '.part', 'wx')
      let bytes = 0
      let prefix = Buffer.alloc(0)
      try {
        for await (const chunk of res.body) {
          bytes += chunk.length
          if (prefix.length < 16) prefix = Buffer.concat([prefix, Buffer.from(chunk)]).subarray(0, 16)
          if (maxBytes > 0 && bytes > maxBytes) throw tooLarge()
          let offset = 0
          while (offset < chunk.length) offset += (await handle.write(chunk, offset, chunk.length - offset)).bytesWritten
        }
        if (!bytes || (size && size !== bytes)) throw new Error('下载不完整，请重试。')
        if (kind === 'video') {
          if (prefix.toString('ascii', 4, 8) !== 'ftyp') throw new Error('视频资源不是受支持的 MP4 文件。')
        } else {
          const head = prefix[0]
          const isJpeg = head === 0xff && prefix[1] === 0xd8
          const isPng = prefix.toString('ascii', 1, 4) === 'PNG'
          const isWebp = prefix.toString('ascii', 0, 4) === 'RIFF' && prefix.toString('ascii', 8, 12) === 'WEBP'
          if (!isJpeg && !isPng && !isWebp) throw new Error('图片格式不受支持。')
        }
        await handle.close()
        await rename(dest + '.part', dest)
        return bytes
      } finally {
        await handle?.close().catch(() => {})
        await rm(dest + '.part', { force: true }).catch(() => {})
      }
    } finally {
      await dispatcher?.close().catch(() => {})
    }
  }

  // 200 是防爆上限（异常页面可能返回成百上千个 img），正常作品远低于此值。
  // 抖音图文单篇常见 10~40 页，个别合集上百页，所以不能沿用旧的 9 张限制。
  async function download(url, dir, { maxBytes, signal, maxImages = 200 } = {}) {
    const link = shortVideoLink(url)
    if (!link || link.kind !== 'douyin') return { ok: false, error: '不是受支持的抖音链接。' }
    try {
      const job = tail.then(() => extract(link, signal))
      tail = job.catch(() => {})
      const media = await job
      signal?.throwIfAborted()
      const base = { referer: media.referer, userAgent: media.userAgent, maxBytes, signal }
      if (media.contentType === 'images') {
        const urls = (media.images || []).slice(0, maxImages)
        if (!urls.length) return { ok: false, error: '未在页面中找到图文图片。' }
        const paths = []
        let total = 0
        const perMax = maxBytes > 0 ? Math.max(maxBytes / urls.length, 512 * 1024) : 0
        for (let i = 0; i < urls.length; i += 1) {
          const ext = urls[i].includes('.webp') ? 'webp' : urls[i].includes('.png') ? 'png' : 'jpg'
          const file = join(dir, `${i + 1}.${ext}`)
          const bytes = await streamBinary(urls[i], file, { ...base, kind: 'image', maxBytes: perMax || maxBytes })
          paths.push(file)
          total += bytes
        }
        return {
          ok: true,
          contentType: 'images',
          paths,
          bytes: total,
          title: media.title,
          canonicalUrl: media.referer,
          imageCount: paths.length,
          id: media.id,
          extname: new Set(paths.map((p) => p.split(".").pop())).size === 1 ? paths[0].split(".").pop() : 'mixed',
        }
      }
      const file = join(dir, douyinVideoBasename(media.id))
      const bytes = await streamBinary(media.url, file, { ...base, kind: 'video' })
      return {
        ok: true,
        contentType: 'video',
        path: file,
        bytes,
        title: media.title,
        duration: media.duration,
        canonicalUrl: media.referer,
      }
    } catch (e) {
      return { ok: false, error: e?.name === 'AbortError' || signal?.aborted ? '获取已取消或超时。' : e.message }
    }
  }

  return { download, extract }
}