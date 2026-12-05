/**
 * 命令行：本地图片（或目录内图片）→ Gemini → stdout 文字描述。
 * 用法：node scripts/see-images.mjs <路径...> [--ask "问题"] [--max-chars 6000] [--key AIza...]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve, extname, basename } from 'node:path'
import { describeImages } from '../src/chatroom/vision.mjs'

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif'])
const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

const DEFAULT_PROMPT = '按图片出现顺序，逐张描述每一页的画面和上面的全部文字（对话框台词请原样引用，保留原文语言）。不要总结、不要省略对话，最后用两三句话概括这一组图讲了什么。'

function usage() {
  return `用法: node scripts/see-images.mjs <路径...> [--ask "问题"] [--max-chars 6000] [--key AIza...]

路径可以是图片文件或目录（目录内 .jpg/.jpeg/.png/.webp/.gif 按文件名排序）。
API 密钥：--key → 环境变量 GEMINI_API_KEY。`
}

function parseArgs(argv) {
  const paths = []
  let ask = ''
  let maxChars = 6000
  let key = ''
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--ask') {
      ask = String(argv[++i] ?? '').trim()
      continue
    }
    if (a === '--max-chars') {
      const n = Number(argv[++i])
      if (Number.isFinite(n) && n >= 0) maxChars = Math.floor(n)
      continue
    }
    if (a === '--key') {
      key = String(argv[++i] ?? '').trim()
      continue
    }
    if (a === '--help' || a === '-h') {
      return { help: true }
    }
    if (a.startsWith('-')) {
      return { bad: `未知参数: ${a}` }
    }
    paths.push(a)
  }
  return { paths, ask, maxChars, key }
}

function collectImagePaths(inputs) {
  const files = []
  for (const raw of inputs) {
    const p = resolve(raw)
    let st
    try { st = statSync(p) } catch {
      throw new Error(`路径不存在或无法访问: ${p}`)
    }
    if (st.isFile()) {
      const ext = extname(p).toLowerCase()
      if (!IMAGE_EXT.has(ext)) throw new Error(`不是支持的图片格式: ${p}`)
      files.push(p)
      continue
    }
    if (st.isDirectory()) {
      const names = readdirSync(p).filter((n) => IMAGE_EXT.has(extname(n).toLowerCase()))
      names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
      for (const n of names) files.push(join(p, n))
      continue
    }
    throw new Error(`既不是文件也不是目录: ${p}`)
  }
  // 多路径输入时整体再按路径名排一次，保证顺序稳定
  files.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
  if (!files.length) throw new Error('没有找到任何图片文件')
  return files
}

function mimeForPath(filePath) {
  return MIME_BY_EXT[extname(filePath).toLowerCase()] || 'image/jpeg'
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2))
  if (parsed.help) {
    console.log(usage())
    process.exit(0)
  }
  if (parsed.bad) {
    console.error(parsed.bad)
    console.error(usage())
    process.exit(1)
  }
  if (!parsed.paths?.length) {
    console.error('请至少指定一个图片路径或目录。')
    console.error(usage())
    process.exit(1)
  }

  const apiKey = parsed.key || String(process.env.GEMINI_API_KEY || '').trim()
  if (!apiKey) {
    console.error('未设置 Gemini API 密钥：请使用 --key 或环境变量 GEMINI_API_KEY。')
    process.exit(1)
  }

  const filePaths = collectImagePaths(parsed.paths)
  const prompt = parsed.ask || DEFAULT_PROMPT

  const images = filePaths.map((fp) => ({
    mimeType: mimeForPath(fp),
    load: async () => readFileSync(fp),
  }))

  const r = await describeImages({
    fetchImpl: globalThis.fetch,
    apiKey,
    images,
    prompt,
  })

  if (!r.ok) {
    console.error(r.error || 'Gemini 图片描述失败')
    process.exit(1)
  }

  let out = r.text
  if (parsed.maxChars >= 0 && out.length > parsed.maxChars) {
    out = out.slice(0, parsed.maxChars) + '\n…（已截断）'
  }
  process.stdout.write(out + (out.endsWith('\n') ? '' : '\n'))
}

main().catch((e) => {
  console.error(String(e?.message || e).replace(/\s+/g, ' ').slice(0, 300))
  process.exit(1)
})