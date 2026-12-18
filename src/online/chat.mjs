import { randomUUID } from 'node:crypto'
import { isPass } from '../chatroom/directives.mjs'
import { onlineTableByKey } from './registry.mjs'

export const TABLE_CHAT_LIMIT = 200
export const TABLE_CHAT_QUIET_MS = 2000
export const TABLE_CHAT_MAX_WAIT_MS = 8000
export const TABLE_CHAT_BURST = 8
export const TABLE_CHAT_SUMMARY_LINES = 12
export const TABLE_CHAT_INSTRUCTION = '这是牌桌闲聊，不是出牌或走棋。被点名、被提问、或一句短回应确实有用时才回复；否则只输出 [PASS]。不要泄露手牌，不要把闲聊当成着法，不要调用 card_play 或 board_play。'

const PLAYER_GAP_MS = 1000
const PLAYER_WINDOW_MS = 30000
const PLAYER_MAX = 12
const TABLE_WINDOW_MS = 30000
const TABLE_MAX = 40
const LOG_CAP = 200
const RETRY_MS = 1500
const SESSION_WAIT_MS = 90000

const watches = new Map()
const guardedSessions = new Set()
let transport = null

const reject = (message, status) => { throw Object.assign(new Error(message), { status }) }
const chars = (text) => Array.from(text).length

export function tableChatGuarded(sessionId) {
  return guardedSessions.has(String(sessionId || ''))
}

export function bindTableChat(fn) {
  transport = typeof fn === 'function' ? fn : null
}

export function resetTableChatTransport() {
  transport = null
}

function ensureChat(table) {
  if (!table.chat) table.chat = []
  if (!table.chatHits) table.chatHits = new Map()
  if (!table.chatTableHits) table.chatTableHits = []
  if (!Number.isInteger(table.chatSeq)) table.chatSeq = 0
  if (!Number.isInteger(table.chatDelivered)) table.chatDelivered = 0
}

function prune(list, now, windowMs) {
  while (list.length && now - list[0] >= windowMs) list.shift()
}

function publicLine(line) {
  return { id: line.seq, name: line.name, role: line.role, text: line.text, at: line.at }
}

export function publicChat(table, limit = 40) {
  ensureChat(table)
  return table.chat.slice(-limit).map(publicLine)
}

function pendingLines(table) {
  ensureChat(table)
  return table.chat.filter((line) => line.seq > table.chatDelivered && line.role !== 'ai')
}

function formatLine(line) {
  const name = line.role === 'spectator' ? `${line.name}（旁观）` : line.name
  return `${name}：${line.text}`
}

export function summarizeChat(lines) {
  const list = Array.isArray(lines) ? lines : []
  const shown = list.slice(-TABLE_CHAT_SUMMARY_LINES)
  const hidden = list.length - shown.length
  const body = shown.map(formatLine).join('\n')
  return hidden > 0 ? `另有 ${hidden} 条更早的话。\n${body}` : body
}

export function tableChatPrompt(summary) {
  return `${TABLE_CHAT_INSTRUCTION}\n\n牌桌上的新对话：\n${String(summary || '').trim()}`
}

export function chatDelay(pending, since, now) {
  if (!pending?.length) return null
  if (pending.length >= TABLE_CHAT_BURST) return 0
  const quietLeft = TABLE_CHAT_QUIET_MS - (now - pending.at(-1).at)
  const ageLeft = TABLE_CHAT_MAX_WAIT_MS - (now - since)
  if (quietLeft <= 0 || ageLeft <= 0) return 0
  return Math.min(quietLeft, ageLeft)
}

function rememberHit(table, playerId, now) {
  const hits = table.chatHits.get(playerId) || []
  hits.push(now)
  prune(hits, now, PLAYER_WINDOW_MS)
  table.chatHits.set(playerId, hits)
  table.chatTableHits.push(now)
  prune(table.chatTableHits, now, TABLE_WINDOW_MS)
}

function assertRate(table, playerId, now) {
  const hits = table.chatHits.get(playerId) || []
  prune(hits, now, PLAYER_WINDOW_MS)
  table.chatHits.set(playerId, hits)
  if (hits.length && now - hits.at(-1) < PLAYER_GAP_MS) reject('说得太快了，请稍后再发', 429)
  if (hits.length >= PLAYER_MAX) reject('你这 30 秒里已经说了 12 句，请稍后再发', 429)
  prune(table.chatTableHits, now, TABLE_WINDOW_MS)
  if (table.chatTableHits.length >= TABLE_MAX) reject('这桌这 30 秒里的对话太多了，请稍后再发', 429)
}

function pushLine(table, line) {
  ensureChat(table)
  const row = { seq: ++table.chatSeq, at: line.at, name: line.name, role: line.role, text: line.text, playerId: line.playerId || '' }
  table.chat.push(row)
  if (table.chat.length > LOG_CAP) table.chat.splice(0, table.chat.length - LOG_CAP)
  return row
}

function schedule(table, now, { retry = false } = {}) {
  if (table.chatTimer) clearTimeout(table.chatTimer)
  table.chatTimer = null
  const pending = pendingLines(table)
  if (!pending.length) {
    table.chatPendingSince = 0
    return
  }
  if (!table.chatPendingSince) table.chatPendingSince = pending[0].at
  const delay = retry ? RETRY_MS : chatDelay(pending, table.chatPendingSince, now)
  const timer = setTimeout(() => {
    table.chatTimer = null
    void flushTableChat(table, { now: Date.now() })
  }, delay)
  timer.unref?.()
  table.chatTimer = timer
}

export function postTableChat(table, input, now = Date.now()) {
  ensureChat(table)
  const text = String(input?.text || '').trim()
  if (!text) reject('请输入对话', 400)
  if (chars(text) > TABLE_CHAT_LIMIT) reject('一句话最多 200 字', 400)
  const playerId = String(input.playerId || '')
  assertRate(table, playerId, now)
  const name = String(input.name || '玩家').trim().slice(0, 32) || '玩家'
  const role = input.role === 'spectator' ? 'spectator' : 'player'
  const row = pushLine(table, { at: now, name, role, text, playerId })
  rememberHit(table, playerId, now)
  schedule(table, now)
  return publicLine(row)
}

export function publishAiChat(key, name, text, now = Date.now()) {
  const table = onlineTableByKey(key)
  if (!table) return null
  const body = String(text || '').trim()
  if (!body || isPass(body)) return null
  ensureChat(table)
  const row = pushLine(table, { at: now, name: String(name || 'AI').trim().slice(0, 32) || 'AI', role: 'ai', text: Array.from(body).slice(0, 500).join('') })
  return publicLine(row)
}

export async function flushTableChat(table, { force = false, now = Date.now() } = {}) {
  if (!table) return
  if (table.chatTimer && force) {
    clearTimeout(table.chatTimer)
    table.chatTimer = null
  }
  if (table.chatBusy) {
    table.chatQueued = true
    return
  }
  const pending = pendingLines(table)
  if (!pending.length) {
    table.chatPendingSince = 0
    return
  }
  if (!table.chatPendingSince) table.chatPendingSince = pending[0].at
  if (!force && chatDelay(pending, table.chatPendingSince, now) > 0) {
    schedule(table, now)
    return
  }
  table.chatBusy = true
  const upto = pending.at(-1).seq
  const summary = summarizeChat(pending)
  let retry = false
  try {
    const result = transport ? await transport(table, summary) : { ok: true }
    if (result?.deferred) retry = true
    else table.chatDelivered = Math.max(table.chatDelivered || 0, upto)
  } catch {
    retry = true
  } finally {
    table.chatBusy = false
    if (!retry) table.chatPendingSince = pendingLines(table).length ? table.chatPendingSince : 0
    if (retry || table.chatQueued || pendingLines(table).length) {
      table.chatQueued = false
      schedule(table, Date.now(), { retry })
    }
  }
}

function assistantText(message) {
  const content = Array.isArray(message?.content) ? message.content : []
  return content.filter((block) => block?.type === 'text' && block.text).map((block) => block.text).join('\n').trim()
}

function finishWatch(watch) {
  if (!watch || watch.done) return
  watch.done = true
  clearTimeout(watch.timer)
  watches.delete(watch.messageId)
  if (![...watches.values()].some((item) => item.sessionId === watch.sessionId)) guardedSessions.delete(watch.sessionId)
  const text = String(watch.text || '').trim()
  if (watch.armed && text && !isPass(text)) publishAiChat(watch.tableKey, 'AI', text)
  try { watch.resolve({ ok: true }) } catch { /* already settled */ }
}

export function deliverSessionChat({ agent, sessionId, tableKey, summary }) {
  const sid = String(sessionId || '')
  if (!sid || !agent || typeof agent.followup !== 'function') return Promise.resolve({ deferred: true })
  if ([...watches.values()].some((watch) => watch.sessionId === sid)) return Promise.resolve({ deferred: true })
  const messageId = randomUUID()
  let resolve
  const done = new Promise((settle) => { resolve = settle })
  const watch = { messageId, sessionId: sid, tableKey, text: '', armed: false, expectNext: true, turn: null, done: false, resolve, timer: null }
  watch.timer = setTimeout(() => finishWatch(watch), SESSION_WAIT_MS)
  watch.timer.unref?.()
  watches.set(messageId, watch)
  guardedSessions.add(sid)
  try {
    agent.followup({
      role: 'user',
      id: messageId,
      content: [{ type: 'text', text: tableChatPrompt(summary) }],
      source: { kind: 'user' },
    })
  } catch {
    watches.delete(messageId)
    guardedSessions.delete(sid)
    clearTimeout(watch.timer)
    return Promise.resolve({ deferred: true })
  }
  return done
}

function messageIdOf(data) {
  return data?.message?.id || data?.id || data?.messageId || ''
}

export function noteSessionEvent(session, event) {
  let current = session
  let body = event
  if (body == null && current?.type) {
    body = current
    current = body.session || { id: body.sessionId }
  }
  const sid = String(current?.id || '')
  if (!sid || !body) return
  const data = body.data || {}
  const type = body.type
  if (type === 'user/message') {
    const id = messageIdOf(data)
    const turn = data.turn ?? data.message?.turn
    const mine = id ? watches.get(id) : null
    if (mine && mine.sessionId === sid) {
      mine.armed = true
      if (turn != null) mine.turn = turn
    }
    return
  }
  for (const watch of watches.values()) {
    if (watch.sessionId !== sid || watch.done) continue
    if (type === 'turn/start' && watch.expectNext && !watch.armed) {
      watch.armed = true
      watch.turn = data.turn ?? watch.turn
      continue
    }
    if (!watch.armed) continue
    if (watch.turn != null && data.turn != null && data.turn !== watch.turn) continue
    if (type === 'assistant/message') {
      const text = assistantText(data.message)
      if (text) watch.text = text
    } else if (type === 'turn/end') finishWatch(watch)
  }
}

export function resetTableChatWatches() {
  for (const watch of watches.values()) {
    clearTimeout(watch.timer)
    watch.done = true
    try { watch.resolve({ ok: false }) } catch { /* ignore */ }
  }
  watches.clear()
  guardedSessions.clear()
}
