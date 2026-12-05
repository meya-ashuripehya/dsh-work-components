/**
 * 会话工具 douyin：一条抖音链接 → 自动判别视频 / 图文 → Gemini 文字描述。
 * 媒体保存在作品缓存目录；同链接复用本地文件；同问题复用 Gemini 回答。
 */
import { mkdir, readdir, readFile, writeFile, rm, stat, utimes } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { dataDir as pluginDataDir } from '../tools.mjs'
import { defineTool } from '../../vendor/dsh-tools/schema.js'
import { describeImages } from '../chatroom/vision.mjs'
import { describeVideo, DESCRIBE_VIDEO_PROMPT, findVideoLinks } from '../chatroom/video.mjs'
import { videoBaseUrl } from './index.mjs'
import { VIDEO_KEY_MISSING, videoAuthReady } from './key.mjs'
import { videoCredentialSource, videoGenerateAuth } from './credential.mjs'
import { DOUYIN_CHROME_REQUIRED } from './douyin.mjs'
import { VideoToolError } from './tools.mjs'
import { credentialHash, credentialMaterialOf } from './segment.mjs'

const IMAGE_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }
const IMAGE_PROMPT = [
  '请阅读这份抖音图文作品中的每一张图片，用简体中文写一份内容描述，总长约 800 字以内：',
  '- 按图片顺序说明画面内容与变化；',
  '- 屏幕上出现的文字按原文引用；',
  '- 只写图片里实际出现的内容，不评论、不推测。',
].join('\n')

// 混合格式保留实际扩展名，避免区间暗示文件都能用同一后缀打开。
export function formatRange(count, ext) {
  const range = count === 1 ? '1' : `1~${count}`
  const extensions = Array.isArray(ext) ? [...new Set(ext)].sort() : [ext]
  if (extensions.length > 1 || ext === 'mixed') return `${range}（${ext === 'mixed' ? 'jpg/webp' : extensions.join('/')} 混合）`
  return `${range}.${extensions[0]}`
}

export function pickEvictions({ entries, maxBytes, keep }) {
  const protectedNames = new Set(Array.isArray(keep) ? keep : [keep])
  let total = entries.reduce((sum, e) => sum + e.bytes, 0)
  const victims = []
  for (const e of [...entries].sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (total <= maxBytes) break
    if (protectedNames.has(e.name)) continue
    victims.push(e.name)
    total -= e.bytes
  }
  return victims
}

function limitText(text, value) {
  const n = Number(value ?? 6000)
  const maxChars = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 6000
  return text.length > maxChars ? { text: text.slice(0, maxChars) + '\n…（已截断）', truncated: true } : { text }
}

function answerKey(link, contentType, question, model, credHash) {
  const q = String(question || '').replace(/\s+/g, ' ').trim().toLowerCase()
  return [link.id, contentType, q, model, credHash].join('\0')
}

function outputFields(link, media, model) {
  const paths = media.contentType === 'images' ? media.paths : [media.path]
  return {
    source: link.url,
    canonicalUrl: media.canonicalUrl || link.url,
    contentType: media.contentType,
    title: media.title || '',
    dir: dirname(paths[0]),
    files: media.contentType === 'images' ? formatRange(paths.length, paths.map((p) => extname(p).slice(1).toLowerCase())) : basename(media.path),
    count: paths.length,
    model: model || '',
    ...(media.bytes != null ? { bytes: media.bytes } : {}),
    ...(media.duration != null ? { duration: media.duration } : {}),
    ...(media.contentType === 'images' ? { imageCount: paths.length } : {}),
  }
}

export function createDouyinTools({ getSettings, getConfig, getGemini, douyin, videosRoot, logger = console }) {
  const downloadJobs = new Map()
  const answers = new Map()
  const resolvedIds = new Map()
  // 并发工具调用可能仍在读取另一作品，清理时也须保护它。
  const active = new Map()
  let diskTail = Promise.resolve()
  const withDisk = (fn) => {
    const job = diskTail.then(fn)
    diskTail = job.catch(() => {})
    return job
  }
  // videoSettings 尚未透传这两个键，直接读取同源配置以免设置只显示却不生效。
  const cacheSetting = (key) => getSettings()?.[key] ?? getConfig?.()?.[key]
  function cacheRoot() {
    const configured = String(cacheSetting('douyinCacheDir') || '').trim()
    return resolve(configured || join(videosRoot ? dirname(videosRoot()) : pluginDataDir(), 'douyin'))
  }

  async function directoryBytes(dir) {
    let bytes = 0
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.name.endsWith('.part') || e.isSymbolicLink()) continue
      const path = join(dir, e.name)
      if (e.isDirectory()) bytes += await directoryBytes(path)
      else if (e.isFile()) bytes += (await stat(path)).size
    }
    return bytes
  }

  async function pruneCache(root, currentDirName, maxMB) {
    try {
      const n = Number(maxMB ?? 2000)
      const maxBytes = Math.max(100, Number.isFinite(n) ? n : 2000) * 1024 * 1024
      async function listEntries() {
        const entries = []
        for (const e of await readdir(root, { withFileTypes: true })) {
          if (!e.isDirectory() || e.isSymbolicLink()) continue
          const dir = join(root, e.name)
          entries.push({ name: e.name, bytes: await directoryBytes(dir), mtimeMs: (await stat(dir)).mtimeMs })
        }
        return entries
      }
      // 删除后重新统计，避免外部写入让最初的容量快照失真。
      for (;;) {
        const entries = await listEntries()
        const keep = [currentDirName, ...entries.filter((e) => active.has(join(root, e.name))).map((e) => e.name)]
        const [name] = pickEvictions({ entries, maxBytes, keep })
        if (!name) break
        await rm(join(root, name), { recursive: true, force: true })
      }
    } catch (e) { logger.warn?.('抖音缓存清理失败：', e.message) }
  }

  async function gemini() {
    const s = getSettings()
    if (!s.enabled) throw new VideoToolError('「多模态 › 视频理解」未启用。')
    if (!s.douyin) throw new VideoToolError('「多模态 › 视频理解」中已关闭抖音链接。')
    const cfg = getConfig?.() || {}
    const g = getGemini?.()
    if (!g) throw new VideoToolError('Gemini 路由不可用。')
    const k = await g.resolveKey()
    if (!videoAuthReady(k)) throw new VideoToolError(k?.problem || VIDEO_KEY_MISSING)
    const fetchImpl = g.fetch?.()
    if (typeof fetchImpl !== 'function') throw new VideoToolError('网络请求不可用。')
    // 服务账号（Vertex）才需要走统一凭据解析（它要读磁盘上的 SA 文件换 token）；
    // API Key 路径保持原样，避免给纯 mock 的单测平白引入文件系统依赖。
    if (videoCredentialSource(cfg) === 'serviceAccount') {
      const auth = await videoGenerateAuth(cfg, fetchImpl)
      if (auth.error) throw new VideoToolError(auth.error)
      const credHash = credentialHash(credentialMaterialOf({ apiKey: '', credentialSource: 'serviceAccount' }))
      return { ...auth, model: auth.model || s.model, credHash }
    }
    const credHash = credentialHash(credentialMaterialOf({ apiKey: k.key, credentialSource: 'apiKey' }))
    return { apiKey: k.key, fetchImpl, model: s.model, base: videoBaseUrl(cfg.videoBaseUrl), credHash }
  }

  function resolveLink(text) {
    const link = findVideoLinks(text).find((x) => x.kind === 'douyin')
    if (!link) throw new VideoToolError('source 需要抖音链接或含链接的分享文案。')
    return link
  }

  async function fetchMedia(link, root, dir) {
    if (downloadJobs.has(dir)) return downloadJobs.get(dir)
    const job = withDisk(async () => {
      const existing = await readdir(dir, { withFileTypes: true }).catch(() => [])
      const names = existing.filter((e) => e.isFile() && (/^\d+\.(jpg|jpeg|png|webp)$/i.test(e.name) || /^douyin-.*\.mp4$/i.test(e.name)))
        .map((e) => e.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      if (names.length) {
        const paths = names.map((f) => join(dir, f))
        const metadata = await readFile(join(dir, '.metadata.json'), 'utf8').then(JSON.parse).catch(() => ({}))
        await utimes(dir, new Date(), new Date()).catch(() => {})
        const video = names.find((f) => /\.mp4$/i.test(f))
        return {
          ...metadata,
          contentType: video ? 'video' : 'images',
          ...(video ? { path: join(dir, video) } : { paths }),
          bytes: (await Promise.all(paths.map((p) => stat(p)))).reduce((sum, st) => sum + st.size, 0),
        }
      }
      await mkdir(dir, { recursive: true })
      const d = await douyin.download(link.url, dir, { maxBytes: getSettings().downloadMaxBytes, signal: AbortSignal.timeout(600000) })
      if (!d.ok) throw new VideoToolError(d.error)
      const metadata = { title: d.title, canonicalUrl: d.canonicalUrl, duration: d.duration }
      await writeFile(join(dir, '.metadata.json'), JSON.stringify(metadata)).catch((e) => logger.warn?.('抖音缓存元数据保存失败：', e.message))
      await utimes(dir, new Date(), new Date()).catch(() => {})
      await pruneCache(root, basename(dir), cacheSetting('douyinCacheMaxMB'))
      return d
    })
    downloadJobs.set(dir, job)
    try { return await job } finally { downloadJobs.delete(dir) }
  }

  const douyinTool = defineTool({
    name: 'douyin',
    description: 'Analyze a Douyin (抖音) URL or share text. Reuses persistent local media or downloads the video/image carousel (图文), and returns local paths plus a Google Gemini description. Set describe=false to only download, without Gemini or an API key. Descriptions are not your own observation; describing uploads media to Google.',
    parameters: {
      source: { type: 'string', required: true, description: '抖音 URL 或含链接的分享文案' },
      describe: { type: 'boolean', description: '是否调用 Gemini 生成描述，默认 true。false 时只下载并返回本地路径。' },
      maxChars: { type: 'number', description: '描述文字的最大字符数，默认 6000；超出截断并标记 truncated。' },
      question: { type: 'string', description: 'Optional question about the post (any language; answer uses the same language).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          source: { type: 'string', required: true },
          canonicalUrl: { type: 'string' },
          contentType: { type: 'string', enum: ['images', 'video'], required: true },
          model: { type: 'string' },
          text: { type: 'string' },
          dir: { type: 'string', required: true },
          files: { type: 'string', required: true },
          count: { type: 'number', required: true },
          truncated: { type: 'boolean' },
          cached: { type: 'boolean', description: '仅表示复用了相同问题的 Gemini 回答，与文件缓存无关。' },
          title: { type: 'string' },
          bytes: { type: 'number' },
          duration: { type: 'number' },
          imageCount: { type: 'number' },
        },
      },
      render: (_args, v) => [{
        type: 'text',
        text: `抖音 ${v.contentType === 'images' ? '图文' : '视频'}（${v.source}）${v.cached ? '（与上次相同问题，复用缓存）' : ''}\n${v.dir}\n${v.files}${v.text == null ? '' : `\nGemini 的描述（非亲眼所见）：\n${v.text}`}`,
      }],
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      if (!douyin) throw new VideoToolError(DOUYIN_CHROME_REQUIRED)
      const link = resolveLink(String(args.source ?? '').trim())
      const q = String(args.question ?? '').trim()
      const settings = getSettings()
      if (!settings.enabled || !settings.douyin) throw new VideoToolError('「多模态 › 视频理解」未启用或已关闭抖音链接。')
      const g = args.describe === false ? null : await gemini()
      const root = cacheRoot()
      let id = /^\d+$/.test(link.id || '') ? link.id : resolvedIds.get(link.url)
      if (!id && douyin.extract) {
        const media = await douyin.extract(link, AbortSignal.timeout(600000)).catch(() => null)
        if (/^\d+$/.test(media?.id || '')) {
          id = media.id
          resolvedIds.set(link.url, id)
          if (resolvedIds.size > 200) resolvedIds.delete(resolvedIds.keys().next().value)
        }
      }
      const dir = join(root, id || 'unknown-' + Date.now())
      active.set(dir, (active.get(dir) || 0) + 1)
      try {
        const media = await fetchMedia(link, root, dir)
        const fields = outputFields(link, media, g?.model || settings.model)
        if (!g) return fields
        const key = answerKey({ ...link, id: id || link.id }, media.contentType, q, g.model, g.credHash)
        const hit = answers.get(key)
        if (hit) return { ...fields, ...limitText(hit.text, args.maxChars), cached: true }

        if (media.contentType === 'images') {
          const images = []
          for (const p of media.paths) {
            const ext = extname(p).toLowerCase()
            images.push({ mimeType: IMAGE_MIME[ext] || 'image/jpeg', load: () => readFile(p) })
          }
          const prompt = q || IMAGE_PROMPT
          const r = await describeImages({
            fetchImpl: g.fetchImpl,
            apiKey: g.apiKey,
            model: g.model,
            base: g.base,
            credentialSource: g.credentialSource,
            getAccessToken: g.getAccessToken,
            vertexProject: g.vertexProject,
            vertexLocation: g.vertexLocation,
            images,
            prompt,
            signal: AbortSignal.timeout(120000),
          })
          if (!r.ok) throw new VideoToolError(`图文理解失败：${r.error}`)
          const out = { ...fields, text: r.text }
          answers.set(key, out)
          if (answers.size > 200) answers.delete(answers.keys().next().value)
          return { ...fields, ...limitText(r.text, args.maxChars) }
        }

        const data = await readFile(media.path)
        const prompt = q
          ? `A viewer asks about this Douyin video:\n${q}\n\nAnswer in the language of the question, with timestamps [m:ss] where helpful.`
          : DESCRIBE_VIDEO_PROMPT
        const r = await describeVideo({
          fetchImpl: g.fetchImpl,
          apiKey: g.apiKey,
          model: g.model,
          base: g.base,
          credentialSource: g.credentialSource,
          getAccessToken: g.getAccessToken,
          vertexProject: g.vertexProject,
          vertexLocation: g.vertexLocation,
          dataRoot: g.dataRoot,
          meta: { name: basename(media.path), mediaType: 'video/mp4' },
          load: async () => data,
          saveRemote: async () => {},
          prompt,
          signal: AbortSignal.timeout(600000),
        })
        if (!r.ok) throw new VideoToolError(`视频理解失败：${r.error}`)
        const out = { ...fields, text: r.text }
        answers.set(key, out)
        if (answers.size > 200) answers.delete(answers.keys().next().value)
        return { ...fields, ...limitText(r.text, args.maxChars) }
      } finally {
        const remaining = active.get(dir) - 1
        if (remaining) active.set(dir, remaining)
        else active.delete(dir)
      }
    },
  })

  return [douyinTool]
}