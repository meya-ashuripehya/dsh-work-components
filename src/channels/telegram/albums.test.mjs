import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAlbumBuffer, installTelegramAlbums } from './albums.mjs'
import { InboundProcessor } from '../../../vendor/wsz987/channel-telegram/lib/inbound.js'
import { OutboundSender } from '../../../vendor/wsz987/channel-telegram/lib/outbound.js'
import { HttpTelegramUpstream } from '../../../vendor/wsz987/channel-telegram/lib/upstream.js'

const raw = (id, chat = 1, group = 'album', sender = 2) => ({ message: {
  message_id: id, chat: { id: chat }, from: { id: sender }, media_group_id: group,
  photo: [{ file_id: 'photo-' + id }], caption: id === 1 ? 'caption' : undefined,
} })

test('inbound buffer deduplicates and isolates chat, sender, topic and album identities', async () => {
  const deliveries = []
  const buffer = createAlbumBuffer(items => deliveries.push(items))
  buffer.add(raw(1)); buffer.add(raw(1)); buffer.add(raw(2))
  buffer.add(raw(3, 9)); buffer.add(raw(4, 1, 'other')); buffer.add(raw(5, 1, 'album', 99))
  const topic = raw(6); topic.message.message_thread_id = 42; buffer.add(topic)
  await buffer.flush()
  assert.deepEqual(deliveries.map(items => items.map(r => r.message.message_id)), [[1, 2], [3], [4], [5], [6]])
  buffer.dispose()
})

test('stopping an adapter discards buffered albums without emitting after shutdown', async () => {
  const abort = new AbortController()
  const buffer = createAlbumBuffer(() => assert.fail('must not emit'), { signal: abort.signal })
  buffer.add(raw(1)); abort.abort(); await buffer.flush(); buffer.add(raw(2)); await buffer.flush()
})

function fixture() {
  const events = [], requests = [], singles = []
  class Inbound {
    constructor() { this.options = { ctx: { signal: new AbortController().signal, logger: { warn() {} }, emit: async e => events.push(e) } } }
    async handleMessage(raw) {
      const m = raw.message
      await this.options.ctx.emit({ message: { id: String(m.message_id), activation: m.activation, content: [
        ...(m.caption ? [{ type: 'text', text: m.caption }] : []),
        ...(m.photo ? [{ type: 'image', url: m.photo[0].file_id }] : []),
      ] }, raw })
    }
  }
  class Sender {
    constructor() { this.upstream = {
      appendSendOptions(form, options) { if (options.messageThreadId) form.append('message_thread_id', String(options.messageThreadId)) },
      async post(method, body) {
        requests.push({ method, body })
        const media = JSON.parse(body.get('media'))
        return { ok: true, result: media.map((_, i) => ({ message_id: i + 100 })) }
      }, parseEnvelope: (_method, data) => ({ data }), apiError: () => Error('rejected'),
    } }
    async send(target, message) { singles.push({ target, message }); return { delivered: true, messageId: 'single' } }
  }
  class Router {
    async deliverTurnImages(_id, _turn, terminal) {
      for (const url of ['first', 'second']) await terminal.adapter.send(terminal.target, { parts: [{ type: 'image', url }] })
    }
  }
  installTelegramAlbums(Inbound, Sender, Router)
  return { Inbound, Sender, Router, events, requests, singles }
}

test('inbound album becomes one event with ordered images and caption, before the next message', async () => {
  const f = fixture(), receiver = new f.Inbound()
  const later = raw(2); later.message.activation = { mentionedBot: true }
  await receiver.handleMessage(later); await receiver.handleMessage(raw(1))
  assert.equal(f.events.length, 0, 'polling must continue before the album is flushed')
  await receiver.handleMessage({ message: { message_id: 3 } })
  assert.equal(f.events.length, 2)
  assert.deepEqual(f.events[0].message.content.map(p => p.text || p.url), ['caption', 'photo-1', 'photo-2'])
  assert.equal(f.events[0].raw.albumMessages.length, 2)
  assert.equal(f.events[0].message.activation.mentionedBot, true)
})

test('buffer delivers automatically after the album quiet period', async () => {
  let resolve
  const delivered = new Promise(done => { resolve = done })
  const buffer = createAlbumBuffer(resolve, { delay: 5, maxWait: 100 })
  try {
    buffer.add(raw(1)); buffer.add(raw(2))
    const items = await delivered
    assert.deepEqual(items.map(r => r.message.message_id), [1, 2])
  } finally { buffer.dispose() }
})

test('outbound albums retain binary uploads, ordering, caption and topic; split beyond ten', async () => {
  const f = fixture(), sender = new f.Sender()
  const parts = Array.from({ length: 12 }, (_, i) => ({ type: 'image', localData: Uint8Array.of(i), name: i + '.png', mimeType: 'image/png' }))
  const result = await sender.send({ conversationId: 'chat', threadId: 'topic' }, { text: 'caption', parts })
  assert.equal(result.delivered, true)
  assert.deepEqual(f.requests.map(r => JSON.parse(r.body.get('media')).length), [10, 2])
  assert.equal(f.requests[0].body.get('message_thread_id'), 'topic')
  assert.equal(JSON.parse(f.requests[0].body.get('media'))[0].caption, 'caption')
  assert.equal(JSON.parse(f.requests[1].body.get('media'))[0].caption, undefined)
  assert.deepEqual(new Uint8Array(await f.requests[1].body.get('photo0').arrayBuffer()), Uint8Array.of(10))
  assert.equal(f.singles.length, 0)
})

test('single photos, controls and mixed files retain the existing path; long text is not truncated', async () => {
  const f = fixture(), sender = new f.Sender(), target = { conversationId: 'chat' }
  const image = { type: 'image', url: 'photo' }
  await sender.send(target, { parts: [image] })
  await sender.send(target, { parts: [image, image], actions: [{}] })
  await sender.send(target, { parts: [image, { type: 'file', url: 'file' }] })
  const text = 'x'.repeat(1200)
  await sender.send(target, { text, parts: [image, image] })
  assert.equal(f.singles.length, 4)
  assert.equal(f.singles[3].message.text, text)
  assert.equal(JSON.parse(f.requests[0].body.get('media'))[0].caption, undefined)
})

test('turn image delivery groups Telegram photos but leaves other adapters unchanged', async () => {
  const f = fixture(), calls = []
  const router = new f.Router()
  const adapter = { id: 'telegram', send: async (_target, message) => { calls.push(message); return { delivered: true } } }
  await router.deliverTurnImages('session', 1, { adapter, target: {} })
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].parts.map(p => p.url), ['first', 'second'])
  calls.length = 0; adapter.id = 'qq'
  await router.deliverTurnImages('session', 1, { adapter, target: {} })
  assert.equal(calls.length, 2)
})

test('native adapter contracts hydrate one inbound album and serialize outgoing reply/thread options', async () => {
  class Router { async deliverTurnImages() {} }
  installTelegramAlbums(InboundProcessor, OutboundSender, Router)
  const events = [], requests = []
  const logger = { info() {}, warn() {}, debug() {}, error() {} }
  const processor = new InboundProcessor({
    ctx: { logger, signal: new AbortController().signal, emit: async event => events.push(event) },
    meta: { channel: 'telegram', accountId: 'main', bot: { id: 99, username: 'test_bot' } },
    files: { downloadFile: async () => ({ data: Uint8Array.of(1, 2), mimeType: 'image/png' }) },
    dedupEnabled: true, dedupWindowMs: 60000,
  })
  for (const id of [1, 2]) {
    const update = raw(id)
    update.update_id = id
    Object.assign(update.message.chat, { type: 'supergroup' })
    Object.assign(update.message.from, { first_name: 'User' })
    Object.assign(update.message.photo[0], { width: 1, height: 1 })
    update.message.date = 1
    if (id === 2) update.message.caption = '@test_bot'
    await processor.handle(update)
  }
  // A following valid message flushes the queued album before being delivered itself.
  await processor.handle({ update_id: 3, message: { message_id: 3, date: 1,
    from: { id: 2, first_name: 'User' }, chat: { id: 1, type: 'supergroup' }, text: 'next' } })
  assert.equal(events.length, 2)
  const photos = events[0].message.content.filter(p => p.type === 'image')
  assert.equal(photos.length, 2)
  assert.deepEqual([...photos[0].localData], [1, 2])
  assert.equal(events[0].message.activation.mentionedBot, true)
  const upstream = new HttpTelegramUpstream({ token: 'fake', transport: {
    async request(path, options) {
      requests.push({ path, ...options })
      return { ok: true, result: [{ message_id: 10 }, { message_id: 11 }] }
    },
  } })
  const sender = new OutboundSender(upstream, logger)
  const result = await sender.send({ conversationId: '1', threadId: '8', replyToMessageId: '7' }, { parts: photos })
  assert.equal(result.messageId, '11')
  assert.equal(requests[0].path, '/botfake/sendMediaGroup')
  assert.equal(requests[0].body.get('message_thread_id'), '8')
  assert.deepEqual(JSON.parse(requests[0].body.get('reply_parameters')), { message_id: 7 })
})
