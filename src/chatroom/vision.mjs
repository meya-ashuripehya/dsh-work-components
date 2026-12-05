/**
 * 本地图片 → Gemini generateContent，只拿回文字（不进宿主会话、不生成附件）。
 * HTTP / 重试 / 脱敏与 video.mjs 对齐；密钥仅走 x-goog-api-key 请求头。
 * 也支持服务账号（Vertex）：项目上配了 SA 但没配 API key 时走这条，端点是 aiplatform。
 */
import { GEMINI_API_BASE, INLINE_MAX_BYTES, redact } from './transcribe.mjs'
import { VIDEO_MODEL, isRetriable, retryDelayMs } from './video.mjs'
import { SA_FILE_PROBLEM, SA_INLINE_MAX_BYTES, vertexGenerateUrl } from '../video/credential.mjs'

async function readJson(res) {
  try { return await res.json() } catch { return null }
}

function apiFailure(res, j, label) {
  const msg = j?.error?.message || j?.error?.status || `HTTP ${res?.status}`
  return Object.assign(new Error(`${label}：${msg}`), { status: res?.status, apiStatus: j?.error?.status || '' })
}

function responseText(j) {
  const parts = j?.candidates?.[0]?.content?.parts || []
  return parts.filter((p) => typeof p?.text === 'string' && !p.thought).map((p) => p.text).join('').trim()
}

/**
 * 多张图 + 一条 prompt 发一次 Gemini 请求。
 * images: [{ mimeType, load: async () => Buffer }, ...]
 * @returns {Promise<{ ok: true, text: string, truncated?: boolean } | { ok: false, error: string }>}
 */
export async function describeImages({ fetchImpl, apiKey, model = VIDEO_MODEL, images, prompt, system, maxTokens = 8192, base = GEMINI_API_BASE, signal, credentialSource = 'apiKey', getAccessToken, vertexProject, vertexLocation }) {
  const sa = credentialSource === 'serviceAccount'
  if (!sa && !apiKey) return { ok: false, error: '未配置 Gemini API 密钥' }
  if (sa && (!vertexProject || typeof getAccessToken !== 'function')) return { ok: false, error: SA_FILE_PROBLEM }
  if (typeof fetchImpl !== 'function') return { ok: false, error: '网络请求不可用' }
  // Vertex 单次内联上限更大，但沿用 SA 那边的常量，避免两处各写一个数。
  const effInlineMax = sa ? SA_INLINE_MAX_BYTES : INLINE_MAX_BYTES
  const list = Array.isArray(images) ? images : []
  if (!list.length) return { ok: false, error: '没有可发送的图片' }
  const userPrompt = String(prompt ?? '').trim()
  if (!userPrompt) return { ok: false, error: '缺少描述用 prompt' }

  const mediaParts = []
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i]
    if (typeof item?.load !== 'function') return { ok: false, error: `第 ${i + 1} 张图片缺少 load()` }
    let buf
    try { buf = await item.load() } catch (e) {
      return { ok: false, error: redact(String(e?.message || e), apiKey).replace(/\s+/g, ' ').slice(0, 300) }
    }
    if (!buf?.length) return { ok: false, error: `第 ${i + 1} 张图片为空` }
    if (buf.length > effInlineMax) {
      return { ok: false, error: `第 ${i + 1} 张图片超过内联上限（${effInlineMax} 字节），请缩小后重试` }
    }
    const mimeType = String(item.mimeType || 'image/jpeg').split(';')[0].trim().toLowerCase() || 'image/jpeg'
    mediaParts.push({ inlineData: { mimeType, data: Buffer.from(buf).toString('base64') } })
  }

  const body = {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: [{ role: 'user', parts: [...mediaParts, { text: userPrompt }] }],
    generationConfig: {
      maxOutputTokens: maxTokens,
      // 与视频路径相同：给 thinking 明确预算，避免正文被挤光。
      thinkingConfig: { thinkingBudget: 2048 },
    },
  }

  const callOnce = async () => {
    let res
    if (sa) {
      // 服务账号：Vertex 端点 + Bearer token（和视频路径同一套凭据）。
      const token = await getAccessToken()
      if (!token) throw new Error('无法获取访问令牌')
      const url = vertexGenerateUrl({ projectId: vertexProject, location: vertexLocation, model })
      res = await fetchImpl(url, {
        method: 'POST',
        signal,
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    } else {
      res = await fetchImpl(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal,
        headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    }
    const j = await readJson(res)
    if (!res?.ok) throw apiFailure(res, j, 'Gemini 图片请求失败')
    return j
  }

  const withRetry = async (fn) => {
    const maxAttempts = 4
    let last
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (signal?.aborted) throw new Error('已取消')
      try {
        return await fn()
      } catch (e) {
        last = e
        const canRetry = attempt < maxAttempts - 1 && isRetriable(e)
        if (!canRetry) throw e
        const wait = retryDelayMs(attempt, e?.retryAfterSec)
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, wait)
          const onAbort = () => { clearTimeout(t); reject(new Error('已取消')) }
          if (signal?.addEventListener) signal.addEventListener('abort', onAbort, { once: true })
        })
      }
    }
    throw last
  }

  try {
    const j = await withRetry(callOnce)
    const text = responseText(j)
    const finish = j?.candidates?.[0]?.finishReason || ''
    const block = j?.promptFeedback?.blockReason || (finish === 'SAFETY' ? 'SAFETY' : '')
    if (!text) return { ok: false, error: block ? `Gemini 拒绝处理（${block}）` : 'Gemini 没有返回内容' }
    return { ok: true, text, ...(finish === 'MAX_TOKENS' ? { truncated: true } : {}) }
  } catch (e) {
    if (signal?.aborted) return { ok: false, error: '已取消' }
    return { ok: false, error: redact(String(e?.message || e), apiKey).replace(/\s+/g, ' ').slice(0, 300) }
  }
}