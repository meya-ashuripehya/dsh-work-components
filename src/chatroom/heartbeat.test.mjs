import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ARM_REASONS,
  DEFAULT_INTERVAL_MIN,
  HEARTBEAT_PROMPT_EMPTY,
  HEARTBEAT_TITLE,
  afterSecondsFromMinutes,
  buildHeartbeatPrompt,
  createHeartbeat,
  heartbeatSettings,
  isUnsuitableSessionId,
  listSessionsFromProjCache,
  titleFromSessionMeta,
} from './heartbeat.mjs'

test('heartbeatSettings: defaults off, 30 min, empty session', () => {
  assert.deepEqual(heartbeatSettings({}), { enabled: false, intervalMin: DEFAULT_INTERVAL_MIN, sessionId: '' })
  assert.equal(heartbeatSettings({ chatroomHeartbeatEnabled: true }).enabled, true)
  assert.equal(heartbeatSettings({ chatroomHeartbeatIntervalMin: 5 }).intervalMin, 5)
  assert.equal(heartbeatSettings({ chatroomHeartbeatIntervalMin: 0 }).intervalMin, DEFAULT_INTERVAL_MIN)
  assert.equal(heartbeatSettings({ chatroomHeartbeatIntervalMin: 99999 }).intervalMin, 1440)
  assert.equal(heartbeatSettings({ chatroomHeartbeatSessionId: '  sess-1  ' }).sessionId, 'sess-1')
})

test('afterSecondsFromMinutes and prompt', () => {
  assert.equal(afterSecondsFromMinutes(30), 1800)
  assert.equal(afterSecondsFromMinutes(1), 60)
  const p = buildHeartbeatPrompt({ roomTitle: '研发', reason: 'ended', intervalMin: 30 })
  // DSH rejects "" / whitespace-only; ZWSP is trimmed-stable and carries no instructional text.
  assert.equal(p, HEARTBEAT_PROMPT_EMPTY)
  assert.equal(p, '\u200b')
  assert.equal(p.trim(), p)
  assert.ok(p.length > 0)
  assert.ok(!/聊天室|房间|结束原因|分钟|请根据/.test(p))
  assert.ok(HEARTBEAT_TITLE.length <= 120)
  assert.ok(ARM_REASONS.has('done') && ARM_REASONS.has('ended'))
})

function mockSchedule() {
  const creates = []
  const deletes = []
  let n = 0
  return {
    creates,
    deletes,
    create: async (sessionId, request) => {
      creates.push({ sessionId, request })
      n += 1
      return { id: 'schedule-hb-' + n, ...request }
    },
    delete: async (req) => {
      deletes.push(req)
      return { id: req.id, deleted: true }
    },
  }
}

test('arm: disabled / no session / bad reason skip; done creates after_seconds', async () => {
  const schedule = mockSchedule()
  const cfg = { chatroomHeartbeatEnabled: false, chatroomHeartbeatIntervalMin: 30, chatroomHeartbeatSessionId: 's1' }
  const hb = createHeartbeat({
    ctx: { get: (n) => (n === 'schedule' ? schedule : null) },
    getConfig: () => cfg,
    getRoomTitle: () => '甲房',
  })
  assert.equal((await hb.arm('r1', 'done')).skipped, 'disabled')
  cfg.chatroomHeartbeatEnabled = true
  cfg.chatroomHeartbeatSessionId = ''
  assert.equal((await hb.arm('r1', 'done')).skipped, 'no-session')
  cfg.chatroomHeartbeatSessionId = 's1'
  assert.equal((await hb.arm('r1', 'stopped')).skipped, 'reason')
  const ok = await hb.arm('r1', 'done')
  assert.equal(ok.ok, true)
  assert.equal(ok.after_seconds, 1800)
  assert.equal(schedule.creates.length, 1)
  assert.equal(schedule.creates[0].sessionId, 's1')
  assert.equal(schedule.creates[0].request.title, HEARTBEAT_TITLE)
  assert.equal(schedule.creates[0].request.after_seconds, 1800)
  assert.equal(schedule.creates[0].request.prompt, HEARTBEAT_PROMPT_EMPTY)
  assert.equal(hb.status()?.id, 'schedule-hb-1')
})

test('onRunEvent: running true disarms; false done arms; activity recreates via delete+create', async () => {
  const schedule = mockSchedule()
  const cfg = { chatroomHeartbeatEnabled: true, chatroomHeartbeatIntervalMin: 2, chatroomHeartbeatSessionId: 'target' }
  const hb = createHeartbeat({
    ctx: { get: (n) => (n === 'schedule' ? schedule : null) },
    getConfig: () => cfg,
  })
  hb.onRunEvent('room-a', { type: 'run', running: false, reason: 'ended' })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(schedule.creates.length, 1)
  assert.equal(schedule.creates[0].request.after_seconds, 120)
  const firstId = hb.status().id
  hb.onRunEvent('room-a', { type: 'run', running: true })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(schedule.deletes.length, 1)
  assert.equal(schedule.deletes[0].id, firstId)
  assert.equal(hb.status(), null)
  hb.onRunEvent('room-a', { type: 'run', running: false, reason: 'done' })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(schedule.creates.length, 2)
  assert.ok(hb.status()?.id)
  // 再次 ended：先 delete 再 create（after 不可 update）
  const second = hb.status().id
  hb.onRunEvent('room-b', { type: 'run', running: false, reason: 'ended' })
  await new Promise((r) => setTimeout(r, 20))
  assert.ok(schedule.deletes.some((d) => d.id === second))
  assert.equal(schedule.creates.length, 3)
})

test('titleFromSessionMeta: prefers title projection over sessionListMetadata', () => {
  const proj = {
    stateOf: (s, key) => {
      if (key === 'title') return s.id === 'a' ? '  主会话  ' : null
      if (key === 'sessionListMetadata') return { blank: false, lastPromptAt: null, title: '应忽略' }
      return null
    },
  }
  assert.equal(titleFromSessionMeta(proj, { id: 'a' }), '主会话')
  assert.equal(titleFromSessionMeta(proj, { id: 'b' }), '')
  assert.equal(isUnsuitableSessionId('cron-exec-cron_x-1'), true)
  assert.equal(isUnsuitableSessionId('session-abc'), false)
})

test('listSessionsFromProjCache: titles from rows.title, skip blank/cron/empty', () => {
  const home = mkdtempSync(join(tmpdir(), 'dsw-hb-pc-'))
  const dir = join(home, 'storages', 'session_projcache', 'sessions')
  mkdirSync(dir, { recursive: true })
  const write = (id, rows) => writeFileSync(join(dir, id + '.json'), JSON.stringify({ version: 7, record: { rows } }))
  write('session-good', { title: { val: '大肥鱼' }, sessionListMetadata: { val: { blank: false } } })
  write('session-blank', { title: { val: '空白' }, sessionListMetadata: { val: { blank: true } } })
  write('session-empty', { title: { val: '  ' }, sessionListMetadata: { val: { blank: false } } })
  write('cron-exec-cron_x-1', { title: { val: '定时' }, sessionListMetadata: { val: { blank: false } } })
  write('room-1', { title: { val: '聊天室：中转站' }, sessionListMetadata: { val: { blank: false } } })
  write('named', { name: { val: '仅名称' }, sessionListMetadata: { val: { blank: false } } })
  write('archived', { title: { val: '已归档' } })
  writeFileSync(join(home, 'storages', 'workspace.json'), JSON.stringify({ global: { archivedSessionIds: ['archived'] } }))
  try {
    assert.deepEqual(listSessionsFromProjCache(home).sort((a, b) => a.id.localeCompare(b.id)), [
      { id: 'named', title: '仅名称', chatroom: false },
      { id: 'room-1', title: '聊天室：中转站', chatroom: true },
      { id: 'session-good', title: '大肥鱼', chatroom: false },
    ])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('listSessions: merges projcache titles with live title projection', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsw-hb-live-'))
  const dir = join(home, 'storages', 'session_projcache', 'sessions')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'cold-1.json'), JSON.stringify({
    version: 7,
    record: { rows: { title: { val: '冷会话甲' }, sessionListMetadata: { val: { blank: false } } } },
  }))
  writeFileSync(join(dir, 'a.json'), JSON.stringify({
    version: 7,
    record: { rows: { title: { val: '缓存旧名' }, sessionListMetadata: { val: { blank: false } } } },
  }))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    writeFileSync(join(home, 'storages', 'workspace.json'), JSON.stringify({ global: { archivedSessionIds: ['archived'] } }))
    const live = [{ id: 'a' }, { id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'archived', title: '已归档' }, { id: 'cron-exec-x' }]
    const hb = createHeartbeat({
      ctx: {
        get: (n) => {
          if (n === 'sessions') return { list: () => live }
          if (n === 'sessionProjections') return {
            stateOf: (s, key) => {
              if (key === 'title') {
                if (s.id === 'a') return '主会话'
                if (s.id === 'c') return '聊天室：研发'
                return null
              }
              if (key === 'sessionListMetadata') return { blank: false, lastPromptAt: null }
              return null
            },
          }
          return null
        },
      },
      getConfig: () => ({}),
    })
    const got = await hb.listSessions()
    assert.deepEqual(got.slice().sort((a, b) => a.id.localeCompare(b.id)), [
      { id: 'a', title: '主会话', chatroom: false },
      { id: 'b', title: 'b', chatroom: false },
      { id: 'c', title: '聊天室：研发', chatroom: true },
      { id: 'cold-1', title: '冷会话甲', chatroom: false },
    ])
    // live title projection must win over projcache stale title for id a
    assert.equal(got.find((s) => s.id === 'a')?.title, '主会话')
    assert.equal(got.find((s) => s.id === 'cold-1')?.title, '冷会话甲')
    assert.ok(!got.some((s) => String(s.id).startsWith('cron-exec-')))
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    rmSync(home, { recursive: true, force: true })
  }
})

const enabledConfig = () => ({ chatroomHeartbeatEnabled: true, chatroomHeartbeatIntervalMin: 1, chatroomHeartbeatSessionId: 'target' })

test('current Host API: typed timing and explicit session target, edit deletes', async () => {
  const calls = []
  const schedule = {
    async create(request) { calls.push(request); return { id: 'current-1' } },
    async edit(request) { calls.push(request); return { deleted: true } },
  }
  const hb = createHeartbeat({ ctx: { schedule }, getConfig: enabledConfig })
  assert.equal((await hb.arm('r', 'done')).ok, true)
  assert.deepEqual(calls[0], { title: HEARTBEAT_TITLE, prompt: HEARTBEAT_PROMPT_EMPTY, timing: { kind: 'after', after_seconds: 60 }, target: { kind: 'session', sessionId: 'target' } })
  await hb.disarm()
  assert.deepEqual(calls[1], { id: 'current-1', action: 'delete' })
  assert.equal(hb.status(), null)
})

test('another room still running prevents an ended room from arming', async () => {
  const schedule = mockSchedule()
  const hb = createHeartbeat({ ctx: { schedule }, getConfig: enabledConfig })
  await hb.onRunEvent('a', { type: 'run', running: true })
  await hb.onRunEvent('b', { type: 'run', running: true })
  await hb.onRunEvent('a', { type: 'run', running: false, reason: 'done' })
  assert.equal(schedule.creates.length, 0)
  assert.equal(hb.lastArm().skipped, 'room-running')
  await hb.onRunEvent('b', { type: 'run', running: false, reason: 'ended' })
  assert.equal(schedule.creates.length, 1)
})

test('room starts while create is in flight: immediately delete the resulting task', async () => {
  const schedule = mockSchedule()
  let finish
  let started
  const entered = new Promise((r) => { started = r })
  schedule.create = async () => { started(); return new Promise((r) => { finish = r }) }
  const hb = createHeartbeat({ ctx: { schedule }, getConfig: enabledConfig })
  const arming = hb.arm('a', 'done')
  await entered
  const running = hb.onRunEvent('b', { type: 'run', running: true })
  finish({ id: 'late-create' })
  await Promise.all([arming, running])
  assert.equal(hb.status(), null)
  assert.equal(schedule.deletes[0].id, 'late-create')
})

test('delete failure retains task identity and prevents duplicate create; retry can cancel', async () => {
  const schedule = mockSchedule()
  const remove = schedule.delete
  const hb = createHeartbeat({ ctx: { schedule }, getConfig: enabledConfig })
  await hb.arm('a', 'done')
  schedule.delete = async () => { throw new Error('offline') }
  assert.equal((await hb.arm('a', 'done')).ok, false)
  assert.equal(schedule.creates.length, 1)
  assert.equal(hb.status().id, 'schedule-hb-1')
  schedule.delete = remove
  await hb.disarm()
  assert.equal(hb.status(), null)
})

test('concurrent direct arms serialize and dispose prevents late rearming', async () => {
  const schedule = mockSchedule()
  const hb = createHeartbeat({ ctx: { schedule }, getConfig: enabledConfig })
  await Promise.all([hb.arm('a', 'done'), hb.arm('b', 'done')])
  assert.equal(schedule.creates.length, 2)
  assert.equal(schedule.deletes.length, 1)
  await hb.dispose()
  assert.equal((await hb.arm('a', 'done')).skipped, 'disposed')
  assert.equal(hb.status(), null)
})

test('settings sync cancels on disable and recreates when target or interval changes', async () => {
  const schedule = mockSchedule()
  const cfg = enabledConfig()
  const hb = createHeartbeat({ ctx: { schedule }, getConfig: () => cfg })
  await hb.arm('a', 'done')
  await hb.sync()
  assert.equal(schedule.creates.length, 1)
  cfg.chatroomHeartbeatSessionId = 'new-target'
  cfg.chatroomHeartbeatIntervalMin = 2
  await hb.sync()
  assert.equal(schedule.deletes.length, 1)
  assert.equal(schedule.creates[1].sessionId, 'new-target')
  assert.equal(schedule.creates[1].request.after_seconds, 120)
  cfg.chatroomHeartbeatEnabled = false
  await hb.sync()
  assert.equal(hb.status(), null)
  assert.equal(schedule.deletes.length, 2)
})

test('current Host missing-task result clears stale pending state', async () => {
  const hb = createHeartbeat({
    ctx: { schedule: { create: async () => ({ id: 'old' }), edit: async () => ({ code: 'schedule_not_found' }) } },
    getConfig: enabledConfig,
  })
  await hb.arm('a', 'done')
  assert.equal((await hb.disarm()).ok, true)
  assert.equal(hb.status(), null)
})
