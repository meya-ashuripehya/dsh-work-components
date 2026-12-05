/** A blank testing preset must not acquire declarations from finder pins or historical updates. */
export function withoutToolDeclarations(options) {
  const patch = { tools: [] }
  if (options.toolHistory) patch.toolHistory = { ...options.toolHistory, tools: [], updates: [] }
  if (Array.isArray(options.messages)) {
    patch.messages = options.messages.flatMap((message) => {
      if (message?.role !== 'developer' || !Array.isArray(message.content)) return [message]
      const content = message.content.filter((block) => block.type !== 'tool-addition' && block.type !== 'tool-removal')
      if (content.length === message.content.length) return [message]
      return content.length ? [{ ...message, content }] : []
    })
  }
  return { ...options, ...patch }
}
