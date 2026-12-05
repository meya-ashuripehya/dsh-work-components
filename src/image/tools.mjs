/**
 * 会话工具 describe_image：本机图片绝对路径 → Gemini generateContent → 文字。
 * 密钥与「多模态 › 视频理解」相同（videoGeminiKey）；目前仅 API Key 模式（不经 Vertex）。
 * Telegram 授权闸门：不在 OPEN_TOOLS，只有授权用户触发的回合可用（会上传图片到 Google）。
 */
import { readFile, stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, resolve } from 'node:path'
import { defineTool } from '../../vendor/dsh-tools/schema.js'
import { describeImages } from '../chatroom/vision.mjs'
import { INLINE_MAX_BYTES } from '../chatroom/transcribe.mjs'
import { VIDEO_MODEL } from '../chatroom/video.mjs'
import { VIDEO_KEY_MISSING, videoAuthReady } from '../video/key.mjs'
import { videoCredentialSource } from '../video/credential.mjs'
import { videoBaseUrl } from '../video/index.mjs'

export class ImageToolError extends Error {
  constructor(message) { super(message); this.name = 'ImageToolError' }
}

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'])
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp' }
const SESSION_MAX = 25 * 1024 * 1024

const DEFAULT_PROMPT = 'Describe what is visible in these images in clear prose. Quote any visible text exactly, in its original language. If there are multiple images, describe each in order.'

async function loadPath(p) {
  let raw = String(p ?? '').trim()
  if (!raw) throw new ImageToolError('path 不能为空')
  if (/^(https?|ftp|data):/i.test(raw)) throw new ImageToolError('不支持远程 URL，请使用本机绝对路径')
  if (/^file:/i.test(raw)) {
    try { raw = decodeURIComponent(new URL(raw).pathname); if (/^\/[A-Za-z]:\//.test(raw)) raw = raw.slice(1) } catch { throw new ImageToolError('无效的 file: URL') }
  }
  if (!isAbsolute(raw)) throw new ImageToolError(`请使用绝对路径：${raw}`)
  const full = resolve(raw)
  let st
  try { st = await stat(full) } catch { throw new ImageToolError(`文件不存在：${full}`) }
  if (!st.isFile()) throw new ImageToolError(`不是文件：${full}`)
  if (!st.size) throw new ImageToolError(`文件为空：${full}`)
  if (st.size > SESSION_MAX) throw new ImageToolError(`图片超过 ${Math.round(SESSION_MAX / 1024 / 1024)} MB：${basename(full)}`)
  const ext = extname(full).toLowerCase()
  if (!IMAGE_EXT.has(ext)) throw new ImageToolError(`不支持的图片格式：${basename(full)}`)
  if (st.size > INLINE_MAX_BYTES) throw new ImageToolError(`图片超过 Gemini 内联上限（${Math.round(INLINE_MAX_BYTES / 1024 / 1024)} MB）：${basename(full)}`)
  return { full, mime: MIME[ext] || 'image/jpeg', label: basename(full) }
}

/**
 * @param {{ getSettings: () => ReturnType<import('../video/index.mjs').videoSettings>, getConfig?: () => object, getGemini: () => any }} o
 */
export function createImageTools({ getSettings, getConfig, getGemini }) {
  async function gemini() {
    const s = getSettings()
    if (!s.enabled) throw new ImageToolError('「多模态 › 视频理解」未启用。')
    const cfg = getConfig?.() || {}
    if (videoCredentialSource(cfg) === 'serviceAccount') {
      throw new ImageToolError('describe_image 目前只支持 API Key 模式；请在「多模态 › 视频理解」中改用 Gemini API 密钥。')
    }
    const g = getGemini?.()
    if (!g) throw new ImageToolError('Gemini 路由不可用。')
    const k = await g.resolveKey()
    if (!videoAuthReady(k)) throw new ImageToolError(k?.problem || VIDEO_KEY_MISSING)
    const fetchImpl = g.fetch?.()
    if (typeof fetchImpl !== 'function') throw new ImageToolError('网络请求不可用。')
    return { apiKey: k.key, fetchImpl, model: s.model || VIDEO_MODEL, base: videoBaseUrl(cfg.videoBaseUrl) }
  }

  const describe = defineTool({
    name: 'describe_image',
    description: 'Send one or more local image files to Google Gemini and get a text description or answer. Uses absolute paths only (no remote URLs). The result is Gemini\'s view, not something you saw yourself. Uploads image bytes to Google.',
    parameters: {
      paths: { type: 'array', items: { type: 'string' }, required: true, description: 'Absolute paths to local images (.jpg, .png, .webp, .gif, .bmp). Up to 9 images per call, each ≤ 14 MB.' },
      question: { type: 'string', description: 'What to ask about the image(s). Leave empty for a general description.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          model: { type: 'string' },
          text: { type: 'string', required: true },
          paths: { type: 'array' },
          truncated: { type: 'boolean' },
        },
      },
      render: (_args, v) => [{ type: 'text', text: `Gemini looked at ${(v.paths || []).join(', ') || 'the image(s)'} (Gemini's view, not something you saw yourself):\n${v.text}` }],
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      const paths = Array.isArray(args.paths) ? args.paths.map((p) => String(p).trim()).filter(Boolean) : []
      if (!paths.length) throw new ImageToolError('describe_image 需要至少一张图片的 paths。')
      if (paths.length > 9) throw new ImageToolError('单次最多 9 张图片。')
      const loaded = []
      for (const p of paths) loaded.push(await loadPath(p))
      const g = await gemini()
      const prompt = String(args.question ?? '').trim() || DEFAULT_PROMPT
      const r = await describeImages({
        fetchImpl: g.fetchImpl,
        apiKey: g.apiKey,
        model: g.model,
        base: g.base,
        images: loaded.map((x) => ({ mimeType: x.mime, load: () => readFile(x.full) })),
        prompt,
        signal: AbortSignal.timeout(120000),
      })
      if (!r.ok) throw new ImageToolError(`图片理解失败：${r.error}`)
      return { model: g.model, text: r.text, paths: loaded.map((x) => x.label), ...(r.truncated ? { truncated: true } : {}) }
    },
  })

  return [describe]
}