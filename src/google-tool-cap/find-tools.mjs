/**
 * Session-scoped find_tools for Google discovery mode.
 * Reuses chatroom selectTools but annotates catalog with scene exclusivity
 * so overlapping generalists (windows) do not permanently shadow specialists (desktop).
 *
 * Registered as a real host tool (defineTool) so agent-loop can execute it;
 * SESSION_FIND_TOOLS stays the schema stub inject into Vertex functionDeclarations.
 */
import { defineTool } from '../../vendor/dsh-tools/schema.js'
import { selectTools, listCatalog, lexicalCurrentMatch } from '../chatroom/tool-selector.mjs'
import { matchScenes, annotateCatalog, lexicalSceneMatch } from './scenes.mjs'
import { exactGroupMatch, declarationRoom, declarationLimitNote } from './groups.mjs'
import { toolCatalog } from '../tool-catalog.mjs'

export const SESSION_FIND_TOOLS_NAME = 'find_tools'

export const SESSION_FIND_TOOLS = {
  name: SESSION_FIND_TOOLS_NAME,
  description:
    'Search this plugin tool catalog (including its MCP servers) for tools that match a capability. ' +
    'Use when none of your currently listed tools cover the task — especially specialized desktop UI, browser, or OS tools that are loaded on demand for every model. ' +
    'Describe what you need in plain words. An exact service, MCP namespace, or tool-group name (case-insensitive, ignoring surrounding spaces) pins every enabled tool in that group. Any other query is matched by capability and pins up to 3 tools; mentioning a browser, desktop, or OS does not expand an entire group. ' +
    'Pins that do not fit in the provider functionDeclarations cap are not added; the reply lists only tools actually pinned. ' +
    'Prefer calling find_tools before claiming a capability is unavailable.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'What you need a tool for, e.g. "click a button on the desktop" or "run PowerShell".',
      },
    },
    required: ['query'],
  },
}

const OUTPUT = {
  schema: {
    type: 'object',
    additionalProperties: true,
    properties: {
      text: { type: 'string', required: true },
      ok: { type: 'boolean' },
      query: { type: 'string' },
      tools: { type: 'array', items: { type: 'string' } },
      added: { type: 'array', items: { type: 'string' } },
      pins: { type: 'array', items: { type: 'string' } },
      scenes: { type: 'array', items: { type: 'string' } },
    },
  },
  render: (_args, value) => [{ type: 'text', text: String(value?.text ?? '') }],
}

function callerSessionId(exec) {
  return String(exec?.agent?.id || exec?.sessionId || exec?.session?.id || '').trim() || undefined
}

/**
 * @param {object} deps
 * @param {() => any} deps.getLlm
 * @param {() => any} deps.getTools - host tools registry
 * @param {ReturnType<import('./pins.mjs').createPinStore>} deps.pins
 * @param {() => { provider: string, model: string }} deps.getFinder
 * @param {(exec?: any) => string|undefined} [deps.getSessionId]
 * @param {number} [deps.maxPerFind=3]
 */
export function createSessionFindTools(deps) {
  const maxPerFind = Math.max(1, Math.min(5, deps.maxPerFind ?? 3))

  async function run(args, exec = {}) {
    const query = String(args?.query || '').trim()
    if (!query) return { text: 'find_tools needs a non-empty query.', ok: false }

    const toolsSvc = deps.getTools?.()
    const ownedNames = deps.getOwnedNames?.(exec.agent || callerSessionId(exec))
    const isOwned = ownedNames ? (name) => ownedNames.has(name) : deps.isOwned
    let raw = []
    try { raw = toolCatalog(toolsSvc, exec.agent) } catch { raw = [] }
    // 会话工具也必须可查找；聊天室目录会排除发送图片等会话专用工具，不能直接复用其排除表。
    const catalog = isOwned ? raw.filter((t) => t.name !== SESSION_FIND_TOOLS_NAME && isOwned(t.name)).map((t) => ({ ...t, description: String(t.description || '').replace(/\s+/g, ' ').trim().slice(0, 200) })) : listCatalog(toolsSvc, exec.agent)
    if (!catalog.length) return { text: 'Tool catalog is empty or unreadable.', ok: false, query }
    const sessionId = (deps.getSessionId?.(exec) ?? callerSessionId(exec)) || undefined
    const current = deps.pins.list(sessionId)
    const limit = declarationRoom(raw.length ? raw : catalog, isOwned ? { isOwned } : {})
    const labels = typeof deps.groupLabels === 'function' ? deps.groupLabels() : (deps.groupLabels || [])
    const allow = typeof deps.allow === 'function' ? deps.allow : null

    // 精确工具名直接钉选，避免选择器把明确指定的发送工具改选为 errand。
    const exactTool = catalog.find((tool) => tool.name === query)
    if (exactTool) {
      let permitted = true
      if (allow) {
        try { permitted = allow(exactTool.name) !== false } catch { permitted = false }
      }
      return pinSelection({
        tools: permitted ? [exactTool.name] : [],
        reason: 'exact tool: ' + exactTool.name,
        scenes: [],
        denied: permitted ? [] : [exactTool.name],
      })
    }

    const exact = exactGroupMatch(query, catalog, { labels, allow })
    if (exact?.matched) {
      if (exact.ambiguous?.length) {
        return {
          text: `"${query}" matches more than one registered group (${exact.ambiguous.join(', ')}). Nothing was pinned. Query one server name.`,
          ok: true,
          query,
          tools: [],
          ambiguous: exact.ambiguous,
          limit,
        }
      }
      if (!exact.tools.length) {
        const why = exact.denied.length
          ? `${exact.denied.length} enabled tool(s) in this group are not permitted in this turn and were not pinned.`
          : 'No enabled tools from this group are registered.'
        return {
          text: `"${exact.server}" is a registered group. ${why}`,
          ok: true,
          query,
          tools: [],
          denied: exact.denied,
          server: exact.server,
          limit,
        }
      }
      return pinSelection({
        tools: exact.tools,
        reason: `exact group: ${exact.server}`,
        scenes: [],
        denied: exact.denied,
      })
    }

    const scenes = matchScenes(query)
    const { catalog: annotated, hints } = annotateCatalog(catalog, scenes)

    // Scenes are selector hints, never an instruction to pin a whole server.
    let sel = { tools: [], reason: '', error: '' }
    let selected = false
    const finder = deps.getFinder?.() || {}
    const llm = deps.getLlm?.()
    if (llm && finder.provider && finder.model) {
      try {
        sel = await selectTools({
          llm,
          provider: finder.provider,
          model: finder.model,
          query,
          catalog: annotated,
          current,
          max: maxPerFind,
          hints,
          signal: exec?.signal,
        })
        selected = !sel.error
      } catch (e) {
        if (exec?.signal?.aborted || e?.aborted) throw e
        sel = { tools: [], reason: '', error: String(e?.message || e) }
      }
    }

    // An explicit no-match from a working selector must stay empty. Lexical
    // fallback is only for an unavailable or failed selector.
    if (!selected) {
      const lex = lexicalSceneMatch(query, catalog, scenes, maxPerFind)
      if (lex.length) sel = { tools: lex, reason: sel.reason || 'lexical scene fallback', error: sel.error }
      else {
        const curLex = lexicalCurrentMatch(query, current, maxPerFind)
        if (curLex.length) sel = { tools: curLex, reason: 'lexical current fallback', error: sel.error }
      }
    }

    if (!sel.tools?.length) {
      const hint = scenes.length ? ` (scenes: ${scenes.map((s) => s.id).join(', ')})` : ''
      return {
        text: `No suitable tools found for "${query.slice(0, 120)}"${hint}${sel.error ? ' — ' + sel.error : ''}. Try a more specific capability description.`,
        ok: true,
        query,
        tools: [],
        scenes: scenes.map((s) => s.id),
        limit,
      }
    }

    return pinSelection({ tools: sel.tools, reason: sel.reason, scenes, denied: [] })

    function pinSelection({ tools, reason, scenes, denied }) {
      const names = new Set(catalog.map(t => t.name))
      tools = tools.filter(name => {
        if (!names.has(name)) return false
        if (!allow) return true
        let permitted = false
        try { permitted = allow(name) !== false } catch {}
        if (!permitted && !denied.includes(name)) denied.push(name)
        return permitted
      })
      const admission = deps.pins.add(sessionId, tools, { max: limit.room, fill: true })
      const accepted = admission.accepted
      const deniedNote = denied?.length ? `\nNot included (${denied.length}): not permitted in this turn.` : ''
      const limitNote = declarationLimitNote({ ...limit, omitted: admission.omitted.length })
      if (!accepted.length) {
        return {
          text: `No tools pinned for "${query.slice(0, 120)}".${deniedNote}${limitNote ? '\n' + limitNote : ''}${reason ? '\nReason: ' + reason : ''}`,
          ok: true,
          query,
          tools: [],
          added: [],
          omitted: admission.omitted,
          denied: denied || [],
          pins: admission.pins,
          scenes: scenes.map((s) => s.id),
          limit,
        }
      }
      const byName = new Map(catalog.map((t) => [t.name, t]))
      const lines = accepted.map((n) => {
        const d = String(byName.get(n)?.description || '').replace(/\s+/g, ' ').slice(0, 240)
        const pin = admission.added.includes(n) ? ' (newly pinned)' : ' (already pinned)'
        return `- ${n}${pin}: ${d}`
      })
      const sceneNote = scenes.length
        ? `\nScene routing: ${scenes.map((s) => s.id).join(', ')} — specialists preferred over overlapping generalists.`
        : ''
      const text =
        `Pinned for this session (${admission.pins.length} total). Call them on the next step:` +
        `\n${lines.join('\n')}` +
        (reason ? `\nReason: ${reason}` : '') +
        sceneNote +
        deniedNote +
        (limitNote ? `\n${limitNote}` : '')
      return {
        text,
        ok: true,
        query,
        tools: accepted,
        added: admission.added,
        omitted: admission.omitted,
        denied: denied || [],
        pins: admission.pins,
        scenes: scenes.map((s) => s.id),
        limit,
      }
    }
  }

  return defineTool({
    name: SESSION_FIND_TOOLS_NAME,
    description: SESSION_FIND_TOOLS.description,
    parameters: {
      query: {
        type: 'string',
        required: true,
        description: 'What you need a tool for, e.g. "click a button on the desktop" or "run PowerShell".',
      },
    },
    output: OUTPUT,
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      return run(args, exec || {})
    },
  })
}
