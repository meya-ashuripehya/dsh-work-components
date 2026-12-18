import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as cards from '../cards/session.mjs'
import * as boards from '../boards/session.mjs'
import { createOnlineFeature, createOnlineHandler, tableState } from './server.mjs'
import { onlineInfo, publicBaseUrl, registerOnline, removeOnline, resolveDisplay } from './registry.mjs'
import { bindTableChat, chatDelay, deliverSessionChat, flushTableChat, noteSessionEvent, postTableChat, publicChat, resetTableChatTransport, resetTableChatWatches, summarizeChat, tableChatGuarded } from './chat.mjs'
import { createCardsTools } from '../cards/tools.mjs'
import { createBoardsTools } from '../boards/tools.mjs'
import { noteQQSessionOrigin, resetQQSessionOrigins } from '../channels/qq/session-origin.mjs'
import { setTelegramBridge, clearTelegramBridge } from '../boards/telegram-bridge.mjs'
import { redactGameShare } from '../chatroom/chatroom-tools.mjs'
import { onlinePage } from './page.mjs'

function fakeBoard() {
  let black = true
  const cells = Array(225).fill(null)
  return {
    view: () => ({ turnSide: black ? 'black' : 'white', board: cells.slice(), over: null }),
    list: () => ['H8', 'H9', 'I8'].filter((v) => !cells[v === 'H8' ? 112 : v === 'H9' ? 127 : 113]).map((move) => ({ move, label: move })),
    async play(move) { assert.ok(['H8', 'H9', 'I8'].includes(move)); cells[move === 'H8' ? 112 : move === 'H9' ? 127 : 113] = black ? 'B' : 'W'; black = !black; return { move, label: move } },
  }
}

test('source routing is supplied by the program; public mapping is required', () => {
  assert.equal(resolveDisplay({ agent: { id: 'local' } }, null), 'local')
  assert.equal(resolveDisplay({ game: { roomId: 'room' } }, null), 'online')
  assert.equal(resolveDisplay({}, { conversationType: 'group', channel: 'qq' }), 'online')
  assert.equal(resolveDisplay({}, { conversationType: 'dm', channel: 'telegram' }), 'local')
  assert.throws(() => publicBaseUrl({}), /未启用/)
  assert.throws(() => publicBaseUrl({ onlineTableEnabled: true }), /公网/)
  assert.throws(() => publicBaseUrl({ onlineTableEnabled: true, onlineTablePublicUrl: 'https://user:pass@example.com' }), /HTTP/)
  assert.equal(publicBaseUrl({ onlineTableEnabled: true, onlineTablePublicUrl: 'https://example.com/games/' }), 'https://example.com/games')
  const page = onlinePage()
  const script = page.match(/<script>([\s\S]*?)<\/script>/)[1]
  assert.doesNotThrow(() => new Function(script))
  assert.match(page, /再次点击同一位置落子/)
  assert.match(page, /draw-pile/)
  assert.match(page, /class="felt"/)
  assert.match(page, /桌内对话/)
  const bound = registerOnline('room:session-bind', 'card', 'http://127.0.0.1', 'sess-bind')
  assert.equal(bound.sessionId, 'sess-bind')
  assert.equal(registerOnline('room:session-bind', 'card', 'http://127.0.0.1').sessionId, 'sess-bind')
  removeOnline('room:session-bind')
})

test('shared HTTP desktop: atomic seats, readiness, private hands, spectators, revisions and reconnect', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-online-'))
  const previous = process.env.DSH_WORKBENCH_DATA_DIR
  process.env.DSH_WORKBENCH_DATA_DIR = root
  const server = createServer(createOnlineHandler())
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const keys = []
  async function request(table, op, body, token, extra = {}) {
    const res = await fetch(`${base}/table/${table.id}/${op}`, { method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', 'x-table-request': '1', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
      ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: res.status, data: await res.json() }
  }
  try {
    for (const game of ['uno', 'doudizhu', 'leduc', 'limit-holdem']) {
      const key = `room:web-${game}`; keys.push(key)
      const count = game === 'doudizhu' ? 3 : 2
      const table = registerOnline(key, 'card', base)
      await cards.openSession({ contextKey: key, game, mode: 'room', skipSource: true, persist: false,
        seed: 42, roomSeats: Array.from({ length: count }, () => ({ kind: 'human', webSlot: true })) })
      const joined = await Promise.all(Array.from({ length: count + 1 }, (_, i) => request(table, 'join', { name: `玩家${i}` })))
      const players = joined.filter((r) => r.data.role === 'player')
      const watcher = joined.find((r) => r.data.role === 'spectator').data
      assert.equal(players.length, count)
      assert.equal(new Set(tableState(table).seats.filter((s) => s.occupied).map((s) => s.name)).size, count)
      assert.equal(watcher.view.yourHand, undefined)
      assert.equal(players[0].data.view.yourHand, undefined, 'hands stay hidden in lobby')
      assert.equal((await request(table, 'state')).status, 401)
      assert.equal((await request(table, 'ready', {}, watcher.token)).status, 403)
      assert.equal((await request(table, 'join', { name: 'attack' }, null, { 'sec-fetch-site': 'cross-site' })).status, 403)
      for (const p of players) assert.equal((await request(table, 'ready', {}, p.data.token)).status, 200)
      const states = await Promise.all(players.map((p) => request(table, 'state', null, p.data.token)))
      assert.ok(states.every((p) => p.data.started && p.data.view.yourHand?.length))
      const actorIndex = states.findIndex((p) => p.data.canAct)
      assert.ok(actorIndex >= 0)
      const current = states[actorIndex].data
      const token = players[actorIndex].data.token
      const action = current.view.legal[0]
      const revision = { action, gameId: current.view.id, moveCount: current.view.moveCount }
      assert.equal((await request(table, 'play', revision, watcher.token)).status, 403)
      assert.equal((await request(table, 'play', { ...revision, moveCount: -1 }, token)).status, 409)
      const duplicates = await Promise.all([request(table, 'play', revision, token), request(table, 'play', revision, token)])
      assert.equal(duplicates.filter((r) => r.status === 200).length, 1)
      const spectator = (await request(table, 'state', null, watcher.token)).data
      for (const field of ['yourHand', 'seed', 'opponentHand', 'player', 'contextKey']) assert.equal(spectator.view[field], undefined)
      if (game === 'uno') {
        const secret = String(states[0].data.view.yourHand[0])
        const said = await request(table, 'chat', { text: 'hello-table' }, watcher.token)
        assert.equal(said.status, 200)
        assert.equal(said.data.chat.at(-1).text, 'hello-table')
        assert.equal(said.data.chat.at(-1).role, 'spectator')
        assert.equal(said.data.view.yourHand, undefined)
        assert.equal(JSON.stringify(said.data.chat).includes(secret), false)
        assert.equal((await request(table, 'chat', { text: 'too-fast' }, watcher.token)).status, 429)
        assert.equal((await request(table, 'chat', { text: 'cross' }, watcher.token, { 'sec-fetch-site': 'cross-site' })).status, 403)
        assert.equal((await request(table, 'chat', { text: 'anon' })).status, 401)
        const echoed = (await request(table, 'state', null, players[0].data.token)).data
        assert.equal(echoed.chat.at(-1).text, 'hello-table')
        assert.ok(echoed.view.yourHand?.length)
        assert.equal(JSON.stringify(echoed.chat).includes(secret), false)
      }
      const resumed = await request(table, 'join', { name: '冒名' }, token)
      assert.equal(resumed.data.token, token)
      assert.equal(resumed.data.role, 'player')
      assert.ok(!resumed.data.seats.some((s) => s.name === '冒名'))
      assert.equal((await request(table, 'join', { name: '迟到' })).data.role, 'spectator')
      await assert.rejects(() => cards.playSession(key, 'draw', 'human'), /联机桌面|回合|自己这一方|结束/)
      const shared = redactGameShare('card_open', JSON.stringify({ yourHand: ['secret'], online: onlineInfo(key) }))
      assert.ok(shared.shared.includes(table.url))
      assert.ok(!shared.stored.includes('secret'))
    }
    const resumeKey = 'room:web-resume'; keys.push(resumeKey)
    const originalTable = registerOnline(resumeKey, 'card', base)
    await cards.openSession({ contextKey: resumeKey, game: 'uno', skipSource: true, seed: 7,
      roomSeats: [{ kind: 'human', webSlot: true }, { kind: 'human', webSlot: true }] })
    const originalPlayer = (await request(originalTable, 'join', { name: '原玩家' })).data
    cards.closeSession(resumeKey)
    assert.equal((await request(originalTable, 'state', null, originalPlayer.token)).status, 404)
    const reopened = registerOnline(resumeKey, 'card', base)
    await cards.openSession({ contextKey: resumeKey, game: 'uno', skipSource: true,
      roomSeats: [{ kind: 'human', webSlot: true }, { kind: 'human', webSlot: true }] })
    const recovered = (await request(reopened, 'join', { name: '覆盖名称' }, originalPlayer.token)).data
    assert.equal(recovered.role, 'player')
    assert.equal(recovered.token, originalPlayer.token)
    assert.ok(recovered.seats.some((s) => s.mine && s.name === '原玩家'))
    const key = 'room:web-board'; keys.push(key)
    const table = registerOnline(key, 'board', base)
    await boards.openSession({ key, game: 'gomoku', engine: fakeBoard(), seats: ['black', 'white'].map((side) => ({ kind: 'human', side, webSlot: true })) })
    const one = (await request(table, 'join', { name: '黑棋' })).data
    const two = (await request(table, 'join', { name: '白棋' })).data
    const watch = (await request(table, 'join', { name: '观众' })).data
    assert.equal(watch.role, 'spectator')
    await request(table, 'ready', {}, one.token)
    let view = (await request(table, 'state', null, one.token)).data
    assert.equal(view.canAct, false)
    await request(table, 'ready', {}, two.token)
    view = (await request(table, 'state', null, one.token)).data
    assert.equal(view.canAct, true)
    assert.equal((await request(table, 'play', { action: 'H8', gameId: view.view.id, moveCount: 0 }, one.token)).status, 200)
    assert.equal((await request(table, 'state', null, two.token)).data.canAct, true)
    await assert.rejects(() => boards.playSession('H9', 'human', { key }), /联机桌面/)
    assert.equal((await request(table, 'state', null, watch.token)).data.view.legal.length, 0)
    const image = await fetch(`${base}/table/${table.id}/image`, { headers: { authorization: `Bearer ${watch.token}` } })
    assert.equal(image.headers.get('content-type'), 'image/png')
    assert.ok((await image.arrayBuffer()).byteLength > 100)
    assert.equal((await fetch(`${base}/settings`)).status, 404)
  } finally {
    server.closeAllConnections(); await new Promise((resolve) => server.close(resolve))
    for (const key of keys) { cards.closeSession(key); boards.closeSession(key); removeOnline(key) }
    if (previous === undefined) delete process.env.DSH_WORKBENCH_DATA_DIR; else process.env.DSH_WORKBENCH_DATA_DIR = previous
    await rm(root, { recursive: true, force: true })
  }
})

test('online listener binds an independent port and reports config/port failures', async () => {
  const blocker = createServer()
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve))
  const port = blocker.address().port
  let config = { onlineTableEnabled: true, onlineTableHost: '127.0.0.1', onlineTablePort: port, onlineTablePublicUrl: 'http://127.0.0.1:' + port }
  const feature = createOnlineFeature({ logger: { warn() {} } }, () => config)
  try {
    await feature.sync()
    assert.equal(feature.state().status, 'error')
    assert.match(feature.state().detail, /EADDRINUSE/)
    await new Promise((resolve) => blocker.close(resolve))
    await feature.sync()
    assert.equal(feature.state().status, 'on')
    assert.equal((await (await fetch(config.onlineTablePublicUrl + '/health')).json()).service, 'online-table')
    config = { ...config, onlineTableEnabled: false }
    await feature.sync()
    assert.equal(feature.state().status, 'off')
  } finally { await feature.dispose(); blocker.close() }
})

test('group tool opens refuse unconfigured public access, across chatroom, Telegram and QQ', async () => {
  const bridge = { lookup: () => ({ chatId: '-1001', senderId: '7', conversationType: 'group' }) }
  const card = createCardsTools().find((t) => t.name === 'card_open')
  const board = createBoardsTools().find((t) => t.name === 'board_open')
  await assert.rejects(() => card.execute({ game: 'uno' }, { game: { roomId: 'unconfigured' } }), /未启用/)
  setTelegramBridge(bridge)
  try {
    await assert.rejects(() => card.execute({ game: 'uno' }, { agent: { id: 'tg-group' } }), /未启用/)
    await assert.rejects(() => board.execute({ game: 'gomoku' }, { agent: { id: 'tg-group' } }), /未启用/)
  } finally { clearTelegramBridge(bridge) }
  noteQQSessionOrigin('qq-group', { chatId: 'group-id', conversationType: 'group' })
  try {
    await assert.rejects(() => card.execute({ game: 'uno' }, { agent: { id: 'qq-group' } }), /未启用/)
    await assert.rejects(() => board.execute({ game: 'gomoku' }, { agent: { id: 'qq-group' } }), /未启用/)
  } finally { resetQQSessionOrigins() }
})

test('table chat keeps every line, coalesces one wake, and drops PASS replies', async () => {
  const key = 'room:chat-coalesce'
  const table = registerOnline(key, 'card', 'http://127.0.0.1', 'sess-chat')
  const seen = []
  let deferOnce = true
  bindTableChat(async (incoming, summary) => {
    if (incoming.key !== key) return { ok: true }
    seen.push(summary)
    if (deferOnce) { deferOnce = false; return { deferred: true } }
    return { ok: true }
  })
  try {
    const now = 1_700_000_000_000
    assert.equal(chatDelay([{ at: now - 100 }], now - 500, now), 1900)
    assert.equal(chatDelay(Array.from({ length: 8 }, () => ({ at: now })), now, now), 0)
    postTableChat(table, { playerId: 'a', name: '甲', role: 'player', text: '你好' }, now)
    postTableChat(table, { playerId: 'b', name: '乙', role: 'spectator', text: '观战' }, now + 1000)
    assert.throws(() => postTableChat(table, { playerId: 'a', name: '甲', role: 'player', text: '太快' }, now + 500), /稍后再发/)
    assert.equal(seen.length, 0)
    await flushTableChat(table, { force: true, now: now + 1000 })
    assert.equal(seen.length, 1)
    assert.match(seen[0], /甲：你好/)
    assert.match(seen[0], /乙（旁观）：观战/)
    await flushTableChat(table, { force: true, now: now + 1000 })
    assert.equal(seen.length, 2)
    assert.deepEqual(seen[1], seen[0])
    await flushTableChat(table, { force: true, now: now + 1000 })
    assert.equal(seen.length, 2)
    const many = Array.from({ length: 13 }, (_, i) => ({ name: '甲', role: 'player', text: `第${i}句` }))
    assert.match(summarizeChat(many), /另有 1 条更早的话/)
    assert.equal((summarizeChat(many).match(/第\d+句/g) || []).length, 12)
    const sent = []
    const agent = { followup(message) { sent.push(message) } }
    const pending = deliverSessionChat({ agent, sessionId: 'sess-chat', tableKey: key, summary: '甲：你好' })
    assert.equal(sent[0].source.kind, 'user')
    assert.equal(sent[0].source.replyTo, undefined)
    assert.equal(tableChatGuarded('sess-chat'), true)
    assert.deepEqual(await deliverSessionChat({ agent, sessionId: 'sess-chat', tableKey: key, summary: '再来' }), { deferred: true })
    assert.equal(sent.length, 1)
    noteSessionEvent({ id: 'sess-chat' }, { type: 'user/message', data: { id: sent[0].id, turn: 3, content: sent[0].content } })
    noteSessionEvent({ id: 'sess-chat' }, { type: 'assistant/message', data: { turn: 3, message: { content: [{ type: 'text', text: '[PASS]' }] } } })
    noteSessionEvent({ id: 'sess-chat' }, { type: 'turn/end', data: { turn: 3, reason: { kind: 'completed' } } })
    await pending
    assert.equal(publicChat(table).some((line) => line.role === 'ai'), false)
    assert.equal(tableChatGuarded('sess-chat'), false)
    const reply = deliverSessionChat({ agent, sessionId: 'sess-chat', tableKey: key, summary: '甲：在吗' })
    noteSessionEvent({ id: 'sess-chat' }, { type: 'user/message', data: { message: { id: sent[1].id }, turn: 4 } })
    noteSessionEvent({ id: 'sess-chat' }, { type: 'assistant/message', data: { turn: 4, message: { content: [{ type: 'text', text: '在的' }] } } })
    noteSessionEvent({ id: 'sess-chat' }, { type: 'turn/end', data: { turn: 4 } })
    await reply
    assert.equal(publicChat(table).at(-1).text, '在的')
    assert.equal(publicChat(table).at(-1).role, 'ai')
  } finally {
    resetTableChatTransport()
    resetTableChatWatches()
    removeOnline(key)
  }
})
