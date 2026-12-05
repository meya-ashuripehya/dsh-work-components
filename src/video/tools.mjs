/**
 * 「多模态」› 视频理解的会话工具：describe_video / watch_video。
 * - 来源：本机视频、YouTube 直链、哔哩哔哩（yt-dlp）、TikTok / 抖音（Chrome 取媒体后流式下载）。
 *   不带 segment 时只获取视频并列出分段，不调用 Gemini。带 segment 时只把那一段交给 Gemini。
 *   分段清单写在 videos/catalogs/，之后的会话可用同一 source 和段号再看。
 * - 经 ../chatroom/video.mjs 的 Gemini 路由：≤ 14 MB 内联，更大的经 Files API 上传（48 小时内复用，过期 / 404 重新上传一次）。
 * - API 密钥不进参数、不进返回值、不进日志。
 * - Telegram 授权闸门：两个工具都不在 OPEN_TOOLS 中，只有授权用户（所有者）触发的回合可用（会把本机文件上传给 Google）。
 */
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { defineTool } from '../../vendor/dsh-tools/schema.js'
import { askVideo, describeVideo, youtubeLink, bilibiliLink, findVideoLinks, videoLinkLabel, rangeLabel, watchKey, parseOffset, normalizeVideoMime } from '../chatroom/video.mjs'
import { YTDLP_MISSING } from '../chatroom/ytdlp.mjs'
import { VIDEO_KEY_MISSING, videoAuthReady } from './key.mjs'
import { videoGenerateAuth } from './credential.mjs'
import { videoBucketSettings } from './bucket.mjs'
import { assessRemoteVideoSize, SA_NO_BUCKET_ERROR, sessionDownloadMaxBytes } from './download-guard.mjs'
import { SA_INLINE_MAX_BYTES } from './credential.mjs'
import { formatStamp, prepareMedia, segmentPrompt, shiftTimestamps, uploadLimitBytes } from './segment.mjs'
import { DOUYIN_CHROME_REQUIRED } from './douyin.mjs'

export const SESSION_MAX_BYTES = 200 * 1024 * 1024
export const BILIBILI_MAX_BYTES = 25 * 1024 * 1024
const VIDEO_EXT = new Set(['.mp4', '.m4v', '.mov', '.qt', '.webm', '.mkv', '.avi', '.flv', '.mpg', '.mpeg', '.wmv', '.3gp'])

export class VideoToolError extends Error {
  constructor(message) { super(message); this.name = 'VideoToolError' }
}

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    source: { type: 'string', required: true },
    model: { type: 'string', required: true },
    text: { type: 'string', required: true },
    range: { type: 'string' },
    cached: { type: 'boolean' },
    catalog: { type: 'boolean' },
    duration: { type: 'string' },
    segment: { type: 'number' },
    segments: { type: 'array' },
  },
}

const shanghaiDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

/**
 * @param {{ getSettings: () => ReturnType<import('./index.mjs').videoSettings>, getGemini: () => any, ytdlp, videosRoot: () => string }} o
 */
export function createVideoTools({ getSettings, getConfig, getGemini, ytdlp, browserVideo, videosRoot }) {
  const remote = new Map() // 文件指纹 → Gemini 远端文件记录
  const answers = new Map() // 来源 + 问题 + 范围 → 回答
  const downloads = new Map() // 哔哩哔哩链接 → 本地路径

  function limits(entry) {
    const settings = getSettings()
    const cfg = getConfig?.() || {}
    const bucket = videoBucketSettings(cfg)
    const uploadMax = uploadLimitBytes({ entry, credentialSource: settings.credentialSource, hasBucket: bucket.enabled })
    const segmented = settings.autoSegment !== false
    const fallback = entry === 'bilibili' ? BILIBILI_MAX_BYTES : SESSION_MAX_BYTES
    const downloadMax = segmented
      ? settings.downloadMaxBytes
      : sessionDownloadMaxBytes({ credentialSource: settings.credentialSource, hasBucket: bucket.enabled, apiKeyMax: fallback })
    return { settings, cfg, bucket, uploadMax, downloadMax, segmented, cred: settings.credentialSource || 'apiKey' }
  }

  async function localSource(p, label = p, entry = 'session') {
    if (!isAbsolute(p)) throw new VideoToolError(`请使用绝对路径：${p}`)
    const full = resolve(p)
    let st
    try { st = await stat(full) } catch { throw new VideoToolError(`文件不存在：${full}`) }
    if (!st.isFile()) throw new VideoToolError(`不是文件：${full}`)
    if (!VIDEO_EXT.has(extname(full).toLowerCase())) throw new VideoToolError(`不是受支持的视频文件（mp4、mov、webm、mkv、avi、mpeg、wmv、3gp、flv）：${basename(full)}`)
    const { uploadMax, downloadMax, segmented } = limits(entry)
    const ceiling = segmented ? downloadMax : uploadMax
    if (st.size > ceiling) {
      const mb = Math.max(1, Math.round(ceiling / 1024 / 1024))
      throw new VideoToolError(segmented ? `视频超过 ${mb} MB 的原始文件上限：${basename(full)}` : `视频超过 ${mb} MB 上限：${basename(full)}`)
    }
    if (!st.size) throw new VideoToolError(`文件为空：${full}`)
    const id = `${full}\u0000${st.size}\u0000${st.mtimeMs}`
    return {
      id, label, path: full, bytes: st.size, uploadMaxBytes: uploadMax, entry,
      meta: { name: basename(full), mediaType: normalizeVideoMime('', full), gemini: remote.get(id) },
      load: () => readFile(full),
      saveRemote: async (g) => { if (g) remote.set(id, g); else remote.delete(id) },
    }
  }

  async function bilibiliSource(link) {
    const cached = downloads.get(link.url)
    if (cached) { try { return await localSource(cached, link.url, 'bilibili') } catch { downloads.delete(link.url) } }
    let version = ''
    try { version = await ytdlp?.detect?.() } catch { version = '' }
    if (!version) throw new VideoToolError(YTDLP_MISSING)
    const { bucket, cred, segmented, downloadMax } = limits('bilibili')
    const saNoBucket = cred === 'serviceAccount' && !bucket.enabled
    if (!segmented && saNoBucket && typeof ytdlp?.probe === 'function') {
      const meta = await ytdlp.probe(link.url, { signal: AbortSignal.timeout(120000) })
      if (!meta.ok) throw new VideoToolError(meta.error)
      const gate = assessRemoteVideoSize(meta.info)
      if (!gate.ok) throw new VideoToolError(gate.reason)
    }
    const maxBytes = downloadMax
    const maxHeight = cred === 'serviceAccount' ? bucket.maxHeight : 480
    const day = join(videosRoot(), shanghaiDate())
    await mkdir(day, { recursive: true })
    const tmp = await mkdtemp(join(day, '.dl-'))
    try {
      const maxFilesizeM = bucket.enabled ? false : (segmented ? Math.max(1, Math.floor(maxBytes / 1024 / 1024)) : (cred === 'serviceAccount' ? Math.max(1, Math.floor(SA_INLINE_MAX_BYTES / 1024 / 1024)) : Math.max(1, Math.floor(maxBytes / 1024 / 1024))))
      const d = await ytdlp.download(link.url, tmp, {
        maxBytes,
        maxHeight,
        maxFilesizeM,
        signal: AbortSignal.timeout(330000),
      })
      if (!d.ok) throw new VideoToolError(d.error)
      if (!segmented && saNoBucket && d.bytes > SA_INLINE_MAX_BYTES) {
        try { await rm(d.path, { force: true }) } catch {}
        throw new VideoToolError(SA_NO_BUCKET_ERROR)
      }
      const dest = join(day, basename(d.path))
      await rename(d.path, dest)
      downloads.set(link.url, dest)
      return await localSource(dest, link.url, 'bilibili')
    } finally {
      try { await rm(tmp, { recursive: true, force: true }) } catch {}
    }
  }

  const browserJobs = new Map()
  async function browserSource(link) {
    if (!browserVideo) throw new VideoToolError(link?.kind === 'douyin' ? DOUYIN_CHROME_REQUIRED : '请启用并连接「工作组件 › Chrome」。')
    const cached = downloads.get(link.url)
    if (cached) { try { return await localSource(cached, link.url, 'session') } catch { downloads.delete(link.url) } }
    if (browserJobs.has(link.url)) return browserJobs.get(link.url)
    const job = (async () => {
      const { downloadMax } = limits('session')
      const day = join(videosRoot(), shanghaiDate())
      await mkdir(day, { recursive: true })
      const tmp = await mkdtemp(join(day, '.browser-'))
      try {
        const d = await browserVideo.download(link.url, tmp, { maxBytes: downloadMax, signal: AbortSignal.timeout(600000) })
        if (!d.ok) throw new VideoToolError(d.error)
        const dest = join(day, basename(d.path))
        await rename(d.path, dest)
        downloads.set(link.url, dest)
        return await localSource(dest, link.url, 'session')
      } finally { await rm(tmp, { recursive: true, force: true }).catch(() => {}) }
    })()
    browserJobs.set(link.url, job)
    try { return await job } finally { browserJobs.delete(link.url) }
  }

  async function sourceOf(raw) {
    const s = getSettings()
    const text = String(raw ?? '').trim().replace(/^["']|["']$/g, '')
    if (!text) throw new VideoToolError('source 需要本机视频文件的绝对路径，或 YouTube / 哔哩哔哩 / TikTok / 抖音链接。')
    const sv = findVideoLinks(text).find((x) => x.kind === 'tiktok' || x.kind === 'douyin')
    if (sv) {
      if (s[sv.kind] === false) throw new VideoToolError(`「多模态 › 视频理解」中已关闭${videoLinkLabel(sv.kind)}链接。`)
      return browserSource(sv)
    }
    if (/^https?:\/\//i.test(text)) {
      const yt = youtubeLink(text)
      if (yt) {
        if (!s.youtube) throw new VideoToolError('「多模态 › 视频理解」中已关闭 YouTube 链接。')
        return { id: yt.url, label: yt.url, meta: { link: yt.url, linkKind: 'youtube', name: `YouTube ${yt.id}` }, load: async () => null, saveRemote: async () => {} }
      }
      const bl = bilibiliLink(text)
      if (bl) {
        if (!s.bilibili) throw new VideoToolError('「多模态 › 视频理解」中已关闭哔哩哔哩链接。')
        return bilibiliSource(bl)
      }
      throw new VideoToolError('只支持本机视频文件、YouTube、哔哩哔哩、TikTok 与抖音视频链接。')
    }
    let p = text
    if (/^file:/i.test(p)) { try { p = decodeURIComponent(new URL(p).pathname); if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1) } catch {} }
    return localSource(p)
  }

  async function gemini() {
    const s = getSettings()
    if (!s.enabled) throw new VideoToolError('「多模态 › 视频理解」未启用。')
    const g = getGemini?.()
    if (!g) throw new VideoToolError('Gemini 路由不可用。')
    const k = await g.resolveKey()
    if (!videoAuthReady(k)) throw new VideoToolError(k?.problem || VIDEO_KEY_MISSING)
    const auth = await videoGenerateAuth(getConfig?.() || {}, g.fetch())
    if (auth.error) throw new VideoToolError(auth.error)
    return auth
  }

  function assertEnabled() {
    if (!getSettings().enabled) throw new VideoToolError('「多模态 › 视频理解」未启用。')
  }

  function inputKey(raw) {
    const text = String(raw ?? '').trim()
    const yt = youtubeLink(text)
    if (yt) return `youtube:${yt.url}`
    const bl = bilibiliLink(text)
    if (bl) return `bilibili:${bl.url}`
    const sv = findVideoLinks(text).find((x) => x.kind === 'tiktok' || x.kind === 'douyin')
    if (sv) return `${sv.kind}:${sv.url}`
    return ''
  }

  function catalogPath(key) {
    const id = createHash('sha256').update(String(key)).digest('hex').slice(0, 24)
    return join(videosRoot(), 'catalogs', `${id}.json`)
  }

  async function readCatalog(key) {
    try { return JSON.parse(await readFile(catalogPath(key), 'utf8')) } catch { return null }
  }

  async function writeCatalog(cat) {
    const file = catalogPath(cat.sourceKey)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify(cat))
  }

  async function catalogUsable(cat) {
    if (!cat?.segments?.length) return false
    if (cat.youtube) return true
    for (const piece of cat.segments) {
      try {
        const st = await stat(piece.path)
        if (!st.isFile() || !st.size) return false
      } catch { return false }
    }
    if (cat.path && cat.fileSize != null) {
      try {
        const st = await stat(cat.path)
        if (st.size !== cat.fileSize || Math.round(st.mtimeMs) !== cat.mtimeMs) return false
      } catch { return false }
    }
    return true
  }

  function catalogSegments(cat) {
    return cat.segments.map((s) => ({
      index: s.index,
      start: formatStamp(s.start || 0),
      end: s.end > 0 ? formatStamp(s.end) : '',
    }))
  }

  function catalogText(cat) {
    const lines = ['已获取视频，尚未交给 Gemini。']
    if (cat.duration > 0) lines.push(`时长 ${formatStamp(cat.duration)}，共 ${cat.segments.length} 段。`)
    else lines.push(`共 ${cat.segments.length} 段。`)
    lines.push('请用同一 source 再次调用 describe_video 或 watch_video，并指定 segment（从 1 开始）查看其中一段。之后的会话也可以用同一 source 和 segment 再看，不必重新下载。', '')
    for (const s of cat.segments) {
      if (s.youtube) lines.push(`${s.index}. 整段（YouTube 链接，不下载、不分段）`)
      else lines.push(`${s.index}. ${formatStamp(s.start || 0)}–${s.end > 0 ? formatStamp(s.end) : '结束'}`)
    }
    return lines.join('\n')
  }

  function segmentIndex(value) {
    if (value == null || value === '') return null
    const n = Number(value)
    if (!Number.isInteger(n) || n < 1) throw new VideoToolError('segment 必须是从 1 开始的段号。')
    return n
  }

  function youtubeSource(cat) {
    const url = String(cat.sourceKey || '').slice('youtube:'.length)
    return { id: url, label: cat.source || url, meta: { link: url, linkKind: 'youtube', name: `YouTube ${url}` }, load: async () => null, saveRemote: async () => {} }
  }

  async function ensureCatalog(raw) {
    assertEnabled()
    const hinted = inputKey(raw)
    if (hinted) {
      const saved = await readCatalog(hinted)
      if (await catalogUsable(saved)) {
        if (saved.youtube) return { catalog: saved, src: youtubeSource(saved) }
        const src = await localSource(saved.path, saved.source || raw)
        return { catalog: saved, src }
      }
    }
    const src = await sourceOf(raw)
    const key = src.meta?.linkKind === 'youtube' ? `youtube:${src.meta.link}` : (hinted || `file:${src.path}`)
    if (src.meta?.linkKind === 'youtube') {
      const cat = { sourceKey: key, source: src.label, youtube: true, duration: 0, segments: [{ index: 1, start: 0, end: 0, whole: true, youtube: true }] }
      await writeCatalog(cat)
      return { catalog: cat, src }
    }
    const again = await readCatalog(key)
    if (await catalogUsable(again)) return { catalog: again, src }
    const prepared = await prepareMedia({
      filePath: src.path,
      bytes: src.bytes,
      settings: getSettings(),
      uploadMaxBytes: src.uploadMaxBytes,
      cacheRoot: join(videosRoot(), 'segments'),
      cfg: getConfig?.() || {},
    })
    if (!prepared.ok) throw new VideoToolError(prepared.error || '视频分段失败')
    const st = await stat(src.path)
    const cat = {
      sourceKey: key,
      source: src.label,
      path: src.path,
      fileSize: st.size,
      mtimeMs: Math.round(st.mtimeMs),
      duration: prepared.duration || 0,
      segments: prepared.segments,
    }
    await writeCatalog(cat)
    return { catalog: cat, src }
  }

  async function viewSegment(auth, src, cat, index, { purpose, question, start, end, signal }) {
    const piece = cat.segments[index - 1]
    if (!piece) throw new VideoToolError(`没有第 ${index} 段。这份视频共 ${cat.segments.length} 段。`)
    const call = purpose === 'watch' ? askVideo : describeVideo
    if (piece.youtube || src.meta?.linkKind === 'youtube') {
      return call({ ...auth, meta: src.meta, load: src.load, saveRemote: src.saveRemote, question, start, end, signal })
    }
    const prompt = segmentPrompt({ start: piece.start, end: piece.end }, cat.duration || piece.end || 0, { purpose, question })
    const r = await call({
      ...auth,
      meta: { name: basename(piece.path), mediaType: 'video/mp4' },
      load: () => readFile(piece.path),
      saveRemote: async () => {},
      prompt: piece.whole ? undefined : prompt,
      question,
      ...(piece.whole ? { start, end } : {}),
      signal,
    })
    if (!r?.ok) return r
    return { ...r, text: shiftTimestamps(r.text, piece.whole ? 0 : piece.start) }
  }

  const SOURCE_PARAM = { type: 'string', required: true, description: 'Absolute local video path, a public YouTube URL (passed through, not downloaded), a Bilibili URL (yt-dlp), or a TikTok / Douyin URL or share text (Chrome, then direct download). Call once without segment to fetch and list segments. Call again with the same source and a segment index to watch only that segment. The segment list is kept on disk and can be selected again in a later session. The original file may be up to the download limit (default 4 GiB).' }
  const SEGMENT_PARAM = { type: 'number', description: '1-based segment index from a previous call on this source. Omit it to fetch the video and list segments without sending anything to Gemini. Set it to watch only that segment.' }

  const describe = defineTool({
    name: 'describe_video',
    description: "Fetch a video and list its segments, or have Google Gemini watch one chosen segment and return a timestamped Chinese summary. Without segment, download or open the video, split it (default 10 minutes, 5 second overlap), and return the segment list. Do not assume every segment was watched. With segment, only that segment is sent to Gemini. The same source and segment can be selected again in a later session. YouTube is one segment and is not downloaded. The result of a watched segment is Gemini's account, not something you watched yourself.",
    parameters: { source: SOURCE_PARAM, segment: SEGMENT_PARAM },
    output: { schema: OUTPUT_SCHEMA, render: (_args, v) => [{ type: 'text', text: v.catalog ? v.text : `Gemini watched ${v.source}${v.range ? ` (${v.range})` : ''} and describes it (Gemini's view, not something you watched yourself):\n${v.text}` }] },
    isConcurrencySafe: () => true,
    async execute(args) {
      const index = segmentIndex(args.segment)
      const { catalog, src } = await ensureCatalog(args.source)
      if (index == null) {
        return { source: src.label, model: '', text: catalogText(catalog), catalog: true, duration: catalog.duration > 0 ? formatStamp(catalog.duration) : '', segments: catalogSegments(catalog) }
      }
      const g = await gemini()
      const r = await viewSegment(g, src, catalog, index, { purpose: 'describe', signal: AbortSignal.timeout(600000) })
      if (!r?.ok) throw new VideoToolError(`视频理解失败：${r?.error || '没有返回内容'}`)
      const range = `${formatStamp(catalog.segments[index - 1].start || 0)}–${catalog.segments[index - 1].end > 0 ? formatStamp(catalog.segments[index - 1].end) : '结束'}`
      return { source: src.label, model: g.model, text: r.text, range, segment: index }
    },
  })

  const watch = defineTool({
    name: 'watch_video',
    description: "Ask Google Gemini a question about one chosen segment of a video. Without segment, fetch the video and return the segment list instead of answering. With segment, only that segment is sent. The same source and segment can be selected again in a later session. The answer is Gemini's view, not something you watched yourself.",
    parameters: {
      source: SOURCE_PARAM,
      question: { type: 'string', required: true, description: 'What you need to know about the chosen segment (any language; the answer uses the same language).' },
      segment: SEGMENT_PARAM,
      start: { type: 'string', description: 'Optional start inside a single whole-file segment, e.g. "1:05" or "65" (seconds). Ignored when the chosen segment is already a cut clip.' },
      end: { type: 'string', description: 'Optional end inside a single whole-file segment, e.g. "1:30" or "90" (seconds).' },
    },
    output: { schema: OUTPUT_SCHEMA, render: (_args, v) => [{ type: 'text', text: v.catalog ? v.text : `Gemini watched ${v.source}${v.range ? ` (${v.range})` : ''}${v.cached ? ' (same question as before)' : ''} and answers (Gemini's view, not something you watched yourself):\n${v.text}` }] },
    isConcurrencySafe: () => true,
    async execute(args) {
      const question = String(args.question ?? '').trim()
      if (!question) throw new VideoToolError('watch_video 需要 question。')
      for (const [k, v] of [['start', args.start], ['end', args.end]]) if (v !== undefined && v !== null && v !== '' && parseOffset(v) === null) throw new VideoToolError(`${k} 不是有效的时间：${String(v).slice(0, 40)}（例如 1:05 或 65）`)
      const s0 = parseOffset(args.start)
      const e0 = parseOffset(args.end)
      if (s0 !== null && e0 !== null && e0 <= s0) throw new VideoToolError('end 必须晚于 start。')
      const index = segmentIndex(args.segment)
      const { catalog, src } = await ensureCatalog(args.source)
      if (index == null) {
        return { source: src.label, model: '', text: catalogText(catalog), catalog: true, duration: catalog.duration > 0 ? formatStamp(catalog.duration) : '', segments: catalogSegments(catalog) }
      }
      const g = await gemini()
      const range = rangeLabel(args) || `${formatStamp(catalog.segments[index - 1].start || 0)}–${catalog.segments[index - 1].end > 0 ? formatStamp(catalog.segments[index - 1].end) : '结束'}`
      const key = watchKey({ target: src.id, question, start: args.start, end: args.end }) + `\u0000${index}`
      const hit = answers.get(key)
      if (hit) return { source: src.label, model: g.model, text: hit, range, segment: index, cached: true }
      const r = await viewSegment(g, src, catalog, index, { purpose: 'watch', question, start: args.start, end: args.end, signal: AbortSignal.timeout(600000) })
      if (!r?.ok) throw new VideoToolError(`视频理解失败：${r?.error || '没有返回内容'}`)
      if (!r.partial) answers.set(key, r.text)
      if (answers.size > 200) answers.delete(answers.keys().next().value)
      return { source: src.label, model: g.model, text: r.text, range, segment: index }
    },
  })

  return [describe, watch]
}
