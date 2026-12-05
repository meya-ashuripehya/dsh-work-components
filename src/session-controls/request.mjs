/** UI surface replacement carriers must never become human instructions to the model. */
const CARRIER_TEXTS = new Set([
  '已撤回此回合及之后的内容。',
  '已丢弃此前的回答，准备重新生成。',
])

export function stripControlMessages(messages) {
  if (!Array.isArray(messages)) return null
  const filtered = messages.filter((message) => {
    if (message?.role !== 'user' || message.source?.kind !== 'model') return true
    const content = message.content
    return !Array.isArray(content) || content.length !== 1 || content[0]?.type !== 'text'
      || !CARRIER_TEXTS.has(content[0].text)
  })
  return filtered.length === messages.length ? null : filtered
}
