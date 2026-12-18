import { createServer } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import * as cards from '../cards/session.mjs'
import * as boards from '../boards/session.mjs'
import { renderBoard } from '../boards/render.mjs'
import { exclusive, onlineTable, publicBaseUrl, removeOnline } from './registry.mjs'
import { onlinePage } from './page.mjs'
import { noteSessionEvent, postTableChat, publicChat, tableChatGuarded } from './chat.mjs'

const hash = (token) => createHash('sha256').update(token).digest('hex')
const adapters = { card: cards, board: boards }

export function tableState(table, playerId) {
  const engine = adapters[table.type]
  const seats = engine.onlineSeats(table.key)
  // The game cannot start until every human has claimed a seat and readied.
  if (seats.every((s) => s.status === 'seated')) table.started = true
  const own = playerId ? seats.find((s) => s.webPlayerId === playerId) : null
  const view = table.type === 'card' ? cards.onlineView(table.key, table.started ? playerId : null) : boards.lookSession(table.key)
  const canAct = table.started && !view.over && !!own && (table.type === 'card' ? view.canAct : own.side === view.turnSide)
  const publicSeats = seats.map((s, i) => ({ seat: s.seat ?? s.side, name: s.name, kind: s.kind,
    occupied: s.kind === 'ai' || !!s.webPlayerId, ready: s.status === 'seated', mine: s === own, number: i + 1,
    ...(s.cards != null ? { cards: s.cards } : {}), ...(s.landlord != null ? { landlord: s.landlord } : {}) }))
  // Board positions are public, but hints, transport bindings and internal keys are not.
  const position = table.type === 'card' ? view : { id: view.id, game: view.game, label: view.label,
    over: view.over, moveCount: view.moveCount, turnName: view.turnSeat?.name, board: view.board,
    legal: canAct ? view.legal : [] }
  if (!canAct) position.legal = []
  return { type: table.type, started: table.started, seats: publicSeats, role: own ? 'player' : 'spectator',
    spectatorCount: [...table.players.keys()].filter((id) => !seats.some((s) => s.webPlayerId === id)).length,
    canAct, ready: own?.status === 'seated', view: position, chat: publicChat(table) }
}

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

async function bodyOf(req) {
  let text = ''
  for await (const chunk of req) {
    text += chunk
    if (Buffer.byteLength(text) > 8192) throw Object.assign(new Error('请求过大'), { status: 413 })
  }
  return JSON.parse(text || '{}')
}

export function createOnlineHandler() {
  return async (req, res) => {
    res.setHeader('cache-control', 'no-store')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('content-security-policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    try {
      const url = new URL(req.url, 'http://localhost')
      if (url.pathname === '/health' && req.method === 'GET') return json(res, 200, { ok: true, service: 'online-table' })
      const match = /^\/table\/([\w-]{32})(?:\/(join|state|ready|play|chat|image))?\/?$/.exec(url.pathname)
      const table = match && onlineTable(match[1])
      if (!table) return json(res, 404, { error: '牌桌／棋桌已关闭，或链接无效。' })
      const op = match[2]
      if (!op && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(onlinePage())
      }
      if (['join', 'ready', 'play', 'chat'].includes(op)) {
        if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
        if (req.headers['sec-fetch-site'] === 'cross-site' || req.headers['x-table-request'] !== '1') return json(res, 403, { error: '请从对局页面操作。' })
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) return json(res, 415, { error: 'JSON required' })
      } else if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })
      const token = String(req.headers.authorization || '').replace(/^Bearer /, '')
      let playerId = token && hash(token)
      const engine = adapters[table.type]
      if (op === 'join') {
        const body = await bodyOf(req)
        return await exclusive(table, async () => {
          // An unknown credential must never reclaim an existing seat.
          const restored = playerId && engine.onlineSeats(table.key).find((s) => s.webPlayerId === playerId)
          const known = playerId && (table.players.has(playerId) || restored)
          const issued = known || /^[\w-]{43}$/.test(token) ? token : randomBytes(32).toString('base64url')
          playerId = hash(issued)
          const name = String(body.name || '玩家').trim().slice(0, 32) || '玩家'
          if (!table.players.has(playerId)) {
            if (table.players.size >= 500) return json(res, 429, { error: '房间人数已达上限' })
            table.players.set(playerId, { name: restored?.name || name })
          }
          tableState(table, playerId)
          if (!table.started) await engine.claimOnlineSeat(table.key, playerId, table.players.get(playerId).name)
          return json(res, 200, { token: issued, ...tableState(table, playerId) })
        })
      }
      if (!playerId || !table.players.has(playerId)) return json(res, 401, { error: '请先加入对局。' })
      if (op === 'state') return json(res, 200, tableState(table, playerId))
      if (op === 'image' && table.type === 'board') {
        const view = boards.lookSession(table.key)
        if (table.imageMove !== view.moveCount || table.imageId !== view.id) {
          table.image = renderBoard(view).png; table.imageMove = view.moveCount; table.imageId = view.id
        }
        res.writeHead(200, { 'content-type': 'image/png' }); return res.end(table.image)
      }
      if (op === 'chat') {
        const body = await bodyOf(req)
        return await exclusive(table, async () => {
          const state = tableState(table, playerId)
          const person = table.players.get(playerId)
          postTableChat(table, { playerId, name: person?.name || '玩家', role: state.role === 'spectator' ? 'spectator' : 'player', text: body.text })
          return json(res, 200, tableState(table, playerId))
        })
      }
      if (op === 'ready' || op === 'play') {
        const body = await bodyOf(req)
        return await exclusive(table, async () => {
          const state = tableState(table, playerId)
          if (state.role !== 'player') return json(res, 403, { error: '旁观者不能操作玩家座位。' })
          const caller = { webPlayerId: playerId }
          if (op === 'ready') {
            if (table.type === 'card') await cards.confirmCardSeat(table.key, caller)
            else await boards.confirmSeat(table.key, caller)
          } else {
            if (!state.canAct) return json(res, 409, { error: '请等待玩家准备完成，并在自己的回合操作。' })
            if (body.gameId !== state.view.id || body.moveCount !== state.view.moveCount) return json(res, 409, { error: '局面已更新，请重新选择。' })
            if (table.type === 'card') await cards.playSession(table.key, body.action, 'human', caller)
            else await boards.playSession(body.action, 'human', { key: table.key, caller })
          }
          return json(res, 200, tableState(table, playerId))
        })
      }
      return json(res, 404, { error: '未知对局操作' })
    } catch (error) {
      json(res, error.status || 400, { error: error.message || '对局请求失败' })
    }
  }
}

export function createOnlineFeature(ctx, getConfig) {
  let server = null
  let stamp = ''
  let pending = Promise.resolve()
  let disposed = false
  let status = { status: 'off', detail: '未启用' }
  let offEvent = null
  let offGuard = null
  function listen() {
    if (offEvent || typeof ctx.on !== 'function') return
    try { offEvent = ctx.on('session/event', (session, event) => noteSessionEvent(session, event)) } catch { offEvent = null }
  }
  function installGuard(tools) {
    if (offGuard || typeof tools?.guard !== 'function') return
    try {
      offGuard = tools.guard((exec) => {
        if (!tableChatGuarded(exec?.agent?.id)) return undefined
        if (exec?.name === 'card_play' || exec?.name === 'board_play') return '牌桌闲聊不能出牌或走棋。'
        return undefined
      })
    } catch { offGuard = null }
  }
  function armChatGuard() {
    if (offGuard) return
    let tools = null
    try { tools = ctx.tools || ctx.get?.('tools') } catch { tools = null }
    installGuard(tools)
  }
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['tools'], (toolCtx) => {
        installGuard(toolCtx.tools)
        return () => { try { offGuard?.() } catch { /* 已经卸下 */ } offGuard = null }
      })
    } catch { /* 宿主还没有 tools 服务时，同步设置会再装一次 */ }
  }
  listen()
  const off = [cards.onSessionChange, boards.onSessionChange].map((subscribe) => subscribe((event) => {
    if (event.type === 'close') removeOnline(event.key)
  }))
  async function stop() {
    if (!server) return
    const previous = server; server = null
    previous.closeAllConnections()
    await new Promise((resolve) => previous.close(resolve))
  }
  return {
    state: () => status,
    sync() {
      pending = pending.catch(() => {}).then(async () => {
        if (disposed) return
        armChatGuard()
        const cfg = getConfig()
        const next = JSON.stringify([cfg.onlineTableEnabled, cfg.onlineTableHost, cfg.onlineTablePort, cfg.onlineTablePublicUrl])
        if (next === stamp) return
        await stop(); stamp = ''
        if (!cfg.onlineTableEnabled) { status = { status: 'off', detail: '未启用' }; stamp = next; return }
        try {
          publicBaseUrl(cfg)
          const port = Number(cfg.onlineTablePort ?? 18789)
          if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('联机端口需要在 1–65535 之间')
          server = createServer(createOnlineHandler())
          server.requestTimeout = 15000
          server.headersTimeout = 10000
          await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, cfg.onlineTableHost || '127.0.0.1', resolve) })
          server.on('error', (error) => { status = { status: 'error', detail: error.message } })
          server.unref()
          status = { status: 'on', detail: `映射目标 http://${cfg.onlineTableHost || '127.0.0.1'}:${port}` }; stamp = next
        } catch (error) {
          await stop(); status = { status: 'error', detail: error.message }
          ctx.logger?.warn?.(`联机桌面：${error.message}`)
        }
      })
      return pending
    },
    armChatGuard,
    async dispose() {
      disposed = true
      await pending
      off.forEach((fn) => fn())
      try { offEvent?.() } catch { /* ignore */ }
      try { offGuard?.() } catch { /* ignore */ }
      await stop()
    },
  }
}
