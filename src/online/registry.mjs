import { randomBytes } from 'node:crypto'

const tables = new Map()

export function onlineInfo(key) {
  const table = tables.get(key)
  return table ? { tableId: table.id, shareUrl: table.url, display: 'online' } : null
}

export function onlineTable(id) {
  return [...tables.values()].find((t) => t.id === id) || null
}

export function onlineTableByKey(key) {
  return tables.get(key) || null
}

export function registerOnline(key, type, baseUrl, sessionId = '') {
  const sid = String(sessionId || '')
  if (tables.has(key)) {
    const existing = tables.get(key)
    if (sid && !existing.sessionId) existing.sessionId = sid
    return existing
  }
  const id = randomBytes(24).toString('base64url')
  const table = {
    key, type, id, url: `${baseUrl}/table/${id}`, sessionId: sid,
    players: new Map(), started: false, tail: Promise.resolve(),
    chat: [], chatSeq: 0, chatDelivered: 0, chatPendingSince: 0,
    chatHits: new Map(), chatTableHits: [], chatTimer: null, chatBusy: false, chatQueued: false,
  }
  tables.set(key, table)
  return table
}

export function removeOnline(key) {
  const table = tables.get(key)
  if (table?.chatTimer) clearTimeout(table.chatTimer)
  tables.delete(key)
}

export function exclusive(table, fn) {
  const result = table.tail.then(fn)
  table.tail = result.catch(() => {})
  return result
}

export function resolveDisplay(exec, origin) {
  return exec?.game?.roomId || origin?.conversationType === 'group' ? 'online' : 'local'
}

export function publicBaseUrl(config) {
  if (config.onlineTableEnabled !== true) throw new Error('群聊联机桌面未启用，请在「游戏 → 联机桌面」配置公网映射。')
  const port = Number(config.onlineTablePort ?? 18789)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('联机端口需要在 1–65535 之间')
  const raw = String(config.onlineTablePublicUrl || '').trim()
  let url
  try { url = new URL(raw) } catch { throw new Error('请先配置联机桌面的公网访问地址。') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('公网地址需要是 HTTP(S) 地址，不含账号、查询参数或片段。')
  return url.href.replace(/\/$/, '')
}
