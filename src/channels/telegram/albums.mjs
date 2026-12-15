/** Telegram albums: group inbound before hydration, and send outbound photos in batches. */
export function albumKey(raw) {
  const m = raw?.message || raw?.channel_post
  if (!m?.media_group_id || !m.photo?.length) return null
  return JSON.stringify([m.chat?.id, m.message_thread_id || '', m.from?.id || m.sender_chat?.id, m.media_group_id])
}

export function createAlbumBuffer(deliver, { delay = 700, maxWait = 2500, onError = () => {}, signal } = {}) {
  const groups = new Map()
  let stopped = false, tail = Promise.resolve()
  function flush(key) {
    const group = groups.get(key)
    if (!group) return tail
    groups.delete(key)
    clearTimeout(group.timer)
    clearTimeout(group.deadline)
    tail = tail.then(() => stopped ? undefined : deliver(group.items)).catch(onError)
    return tail
  }
  function dispose() {
    stopped = true
    for (const group of groups.values()) { clearTimeout(group.timer); clearTimeout(group.deadline) }
    groups.clear()
    signal?.removeEventListener('abort', dispose)
  }
  signal?.addEventListener('abort', dispose, { once: true })
  if (signal?.aborted) dispose()
  return {
    add(raw) {
      if (stopped) return
      const key = albumKey(raw)
      if (!key) return
      let group = groups.get(key)
      if (!group) {
        group = { items: [], deadline: setTimeout(() => { void flush(key) }, maxWait) }
        groups.set(key, group)
      }
      const id = (raw.message || raw.channel_post).message_id
      if (!group.items.some(r => (r.message || r.channel_post).message_id === id)) group.items.push(raw)
      clearTimeout(group.timer)
      group.timer = setTimeout(() => { void flush(key) }, delay)
      if (group.items.length >= 10) void flush(key)
    },
    flush: async () => { for (const key of groups.keys()) flush(key); await tail },
    dispose,
  }
}

export async function sendPhotoAlbum(upstream, target, parts, caption, replyTo) {
  const form = new FormData()
  form.append('chat_id', target.conversationId)
  const media = parts.map((part, i) => {
    let value = part.url || part.resourceRef
    if (part.localData) {
      value = `attach://photo${i}`
      form.append(`photo${i}`, new Blob([part.localData], { type: part.mimeType || 'image/jpeg' }), part.name || `photo${i}.jpg`)
    }
    if (!value) throw Error('Telegram album image has no data or reference')
    return { type: 'photo', media: value, ...(i === 0 && caption ? { caption } : {}) }
  })
  form.append('media', JSON.stringify(media))
  upstream.appendSendOptions(form, { messageThreadId: target.threadId, replyToMessageId: replyTo ?? target.replyToMessageId })
  const envelope = upstream.parseEnvelope('sendMediaGroup', await upstream.post('sendMediaGroup', form)).data
  if (!envelope.ok) throw upstream.apiError('sendMediaGroup', envelope)
  if (!Array.isArray(envelope.result) || envelope.result.length !== parts.length ||
      envelope.result.some(m => !Number.isSafeInteger(m.message_id))) throw Error('Telegram returned an invalid album result')
  return { delivered: true, messageId: String(envelope.result.at(-1).message_id), raw: envelope }
}

export function installTelegramAlbums(InboundProcessor, OutboundSender, ReplyRouter) {
  if (InboundProcessor.prototype.__dshAlbums) return
  InboundProcessor.prototype.__dshAlbums = true
  const inbound = InboundProcessor.prototype.handleMessage
  const buffers = new WeakMap()
  InboundProcessor.prototype.handleMessage = async function (raw) {
    let buffer = buffers.get(this)
    if (!buffer) {
      buffer = createAlbumBuffer(async (items) => {
        const events = []
        items.sort((a, b) => (a.message || a.channel_post).message_id - (b.message || b.channel_post).message_id)
        const receiver = Object.create(this)
        const ctx = Object.create(this.options.ctx)
        Object.defineProperty(ctx, 'emit', { value: async event => { events.push(event) } })
        receiver.options = { ...this.options, ctx }
        for (const item of items) {
          if (this.options.ctx.signal?.aborted) return
          try { await inbound.call(receiver, item) }
          catch (error) { this.options.ctx.logger.warn('Telegram album item could not be processed', error?.name || 'error') }
        }
        if (!events.length || this.options.ctx.signal?.aborted) return
        const first = events[0]
        const content = events.flatMap(event => event.message.content)
        const activation = events.some(event => event.message.activation?.mentionedBot)
          ? { ...first.message.activation, mentionedBot: true } : first.message.activation
        await this.options.ctx.emit({ ...first, message: { ...first.message, content, ...(activation ? { activation } : {}) },
          raw: { ...first.raw, albumMessages: events.map(event => event.raw) } })
      }, { signal: this.options.ctx.signal, onError: error => this.options.ctx.logger.warn('Telegram album delivery failed', error?.name || 'error') })
      buffers.set(this, buffer)
    }
    if (albumKey(raw)) { buffer.add(raw); return }
    await buffer.flush()
    return inbound.call(this, raw)
  }
  const send = OutboundSender.prototype.send
  OutboundSender.prototype.send = async function (target, message) {
    const parts = message.parts || []
    if (parts.length < 2 || parts.some(p => p.type !== 'image') || message.actions?.length || message.replyPrompt) return send.call(this, target, message)
    let caption = message.text || '', last
    // Keep long text intact instead of silently truncating an album caption.
    if (caption.length > 1024) { await send.call(this, target, { ...message, parts: [] }); caption = '' }
    for (let start = 0; start < parts.length; start += 10) {
      const batch = parts.slice(start, start + 10)
      last = batch.length === 1
        ? await send.call(this, target, { ...message, text: start === 0 ? caption : undefined, parts: batch })
        : await sendPhotoAlbum(this.upstream, target, batch, start === 0 ? caption : '', message.replyTo)
    }
    return last
  }
  const deliver = ReplyRouter.prototype.deliverTurnImages
  ReplyRouter.prototype.deliverTurnImages = async function (sessionId, turn, terminal) {
    if (!terminal?.adapter?.id?.startsWith('telegram')) return deliver.call(this, sessionId, turn, terminal)
    const { adapter, target } = terminal
    const photos = []
    const proxy = Object.create(adapter)
    proxy.send = async (destination, message) => {
      if (message.parts?.length && message.parts.every(p => p.type === 'image') && !message.text) {
        photos.push(...message.parts)
        return { delivered: true }
      }
      return adapter.send(destination, message)
    }
    await deliver.call(this, sessionId, turn, { ...terminal, adapter: proxy })
    if (photos.length) await adapter.send(target, { parts: photos })
  }
}
