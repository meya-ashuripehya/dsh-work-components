/**
 * 本机路径选择：只接受回环上的设置页请求，返回选中的绝对路径，不读取文件内容。
 */
import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/** 返回拒绝原因；允许时返回 null。 */
export function localOnlyRefusal(req) {
  const site = req?.headers?.['sec-fetch-site']
  if (site === 'cross-site' || site === 'same-site') return 'cross-site request refused'
  const addr = req?.socket?.remoteAddress
  if (addr && !LOOPBACK.has(String(addr))) return '只能在本机的设置页操作'
  return null
}

export function downloadProxy() {
  return String(process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY || '').trim()
}

function dialogScript(kind) {
  if (kind === 'dir') {
    return [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      "$d.Description = '选择目录'",
      "if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }",
    ].join('; ')
  }
  return [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$d = New-Object System.Windows.Forms.OpenFileDialog',
    "$d.Title = '选择文件'",
    "if ($d.ShowDialog() -eq 'OK') { Write-Output $d.FileName }",
  ].join('; ')
}

/** 打开系统选择框。取消时返回空字符串。 */
export function pickLocalPath({ kind } = {}) {
  const mode = kind === 'dir' ? 'dir' : 'file'
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', dialogScript(mode)], { windowsHide: true })
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk) => { out += chunk })
    child.stderr.on('data', (chunk) => { err += chunk })
    child.on('error', reject)
    child.on('close', (code) => {
      const path = out.replace(/^\uFEFF/, '').trim()
      if (code && !path) reject(new Error(err.trim() || `选择框退出 ${code}`))
      else resolve(path)
    })
  })
}

export async function handlePathPick(req, res, { sendJson, readBody, pick } = {}) {
  const refused = localOnlyRefusal(req)
  if (refused) { sendJson(res, 403, { ok: false, error: refused }); return true }
  if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return true }
  const body = JSON.parse(await readBody(req) || '{}')
  const kind = body.kind === 'dir' ? 'dir' : 'file'
  const raw = await (pick || pickLocalPath)({ kind })
  const path = String(raw || '').trim()
  if (!path) { sendJson(res, 200, { ok: true, path: '' }); return true }
  if (!isAbsolute(path)) { sendJson(res, 400, { ok: false, error: '选择结果不是绝对路径' }); return true }
  sendJson(res, 200, { ok: true, path }); return true
}

export function handleDownloadProxy(req, res, { sendJson } = {}) {
  const refused = localOnlyRefusal(req)
  if (refused) { sendJson(res, 403, { ok: false, error: refused }); return true }
  if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: 'method not allowed' }); return true }
  sendJson(res, 200, { ok: true, proxy: downloadProxy() }); return true
}
