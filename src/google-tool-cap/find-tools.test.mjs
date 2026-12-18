import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createPinStore } from './pins.mjs'
import { createSessionFindTools } from './find-tools.mjs'
import { selectExposedTools, VERTEX_FUNCTION_DECLARATIONS_CAP } from './expose.mjs'
import { mcpServerOf } from './scenes.mjs'
import { createCardsTools } from '../cards/tools.mjs'
import { toolCatalog } from '../tool-catalog.mjs'
import { listCatalog } from '../chatroom/tool-selector.mjs'

it('DSH 0.3 getAll lets the reported card-game query discover enabled card tools', async () => {
  const agent = { id: 'card-player' }
  const cards = createCardsTools()
  const registry = { getAll(scope) { assert.equal(scope, agent); return cards } }
  const owned = new Set(cards.map(t => t.name))
  const finder = createSessionFindTools({ getTools: () => registry, pins: createPinStore(),
    getOwnedNames: (scope) => { assert.equal(scope, agent); return owned } })
  const result = await finder.execute({ query: 'play a card game with the user, deal cards, poker deck' }, { agent })
  assert.equal(result.ok, true)
  assert.ok(result.tools.includes('card_play'))
  const exact = await finder.execute({ query: 'card_open' }, { agent })
  assert.deepEqual(exact.tools, ['card_open'])
  assert.equal(listCatalog(registry, agent).length, 5)
})

it('getAll empty and denied scopes never fall back to an unrestricted legacy catalog', async () => {
  const agent = { id: 'restricted' }
  for (const denied of [false, true]) {
    const registry = {
      getAll(scope) { assert.equal(scope, agent); if (denied) throw Error('registry unavailable'); return [] },
      schemas() { assert.fail('must not bypass scope through old API') },
      view() { assert.fail('must not bypass scope through old API') },
    }
    if (denied) assert.throws(() => toolCatalog(registry, agent), /unavailable/)
    else assert.deepEqual(toolCatalog(registry, agent), [])
    assert.deepEqual(listCatalog(registry, agent), [])
    const finder = createSessionFindTools({ getTools: () => registry, pins: createPinStore() })
    const result = await finder.execute({ query: 'card_open' }, { agent })
    assert.equal(result.ok, false)
    assert.match(result.text, /catalog is empty or unreadable/)
  }
})

function mockTools(entries) {
  return {
    schemas: () => entries.map((e) => ({
      name: e.name,
      description: e.description || e.name,
      parameters: { type: 'object', properties: {} },
    })),
  }
}

function semanticFinder(catalog, response, { allow, pins = createPinStore() } = {}) {
  const requests = []
  const tool = createSessionFindTools({ pins, allow,
    getTools: () => mockTools(catalog), getSessionId: () => 'semantic',
    getFinder: () => ({ provider: 'test', model: 'test' }),
    getLlm: () => ({ async *stream(request) {
      requests.push(request)
      if (response instanceof Error) throw response
      yield { type: 'text-delta', text: JSON.stringify({ tools: response, reason: 'capability match' }) }
    } }),
  })
  return { tool, requests, pins }
}

it('reported Chinese video/browser query invokes semantic selection instead of pinning 45 Chrome tools', async () => {
  const query = '打开网页链接 观看视频 浏览器 抓取视频内容'
  const chrome = Array.from({ length: 45 }, (_, i) => ({ name: 'mcp__chrome__debug_' + i, description: 'Browser memory debugging' }))
  const videos = [
    { name: 'watch_video', description: 'Watch video content from a link and answer questions' },
    { name: 'describe_video', description: 'Describe a video' },
  ]
  const f = semanticFinder([...chrome, ...videos], ['watch_video'])
  const result = await f.tool.execute({ query })
  assert.equal(f.requests.length, 1)
  assert.ok(f.requests[0].messages[0].content[0].text.includes(query))
  assert.deepEqual(result.tools, ['watch_video'])
  assert.deepEqual(f.pins.list('semantic'), ['watch_video'])
  assert.ok(result.scenes.includes('browser'))
})

it('semantic browser selection stays bounded, including overlong and invalid model output', async () => {
  const names = ['navigate', 'click', 'type', 'scroll', 'screenshot'].map(n => 'mcp__chrome__' + n)
  const f = semanticFinder(names.map(name => ({ name })), [...names, 'invented_tool'])
  const result = await f.tool.execute({ query: 'browser chrome navigate click type screenshot' })
  assert.deepEqual(result.tools, names.slice(0, 3))
  assert.equal(f.requests.length, 1)
})

it('a successful semantic no-match is not replaced by keyword matches or existing pins', async () => {
  const name = 'mcp__chrome__click', pins = createPinStore()
  pins.add('semantic', [name])
  const f = semanticFinder([{ name }], [], { pins })
  const result = await f.tool.execute({ query: 'browser chrome click video', agent: {} })
  assert.deepEqual(result.tools, [])
  assert.match(result.text, /No suitable tools/)
})

it('failed semantic selection uses bounded fallback and preserves permission checks', async () => {
  const names = ['navigate', 'click', 'type', 'scroll'].map(n => 'mcp__chrome__' + n)
  const denied = 'mcp__chrome__click'
  const f = semanticFinder(names.map(name => ({ name })), Error('unavailable'), { allow: name => name !== denied })
  const result = await f.tool.execute({ query: 'browser chrome navigation' })
  assert.equal(f.requests.length, 1)
  assert.ok(result.tools.length <= 3)
  assert.ok(!result.tools.includes(denied))
  assert.ok(result.denied.includes(denied))
  assert.match(result.text, /lexical scene fallback/)
})

it('exact Chrome namespace still expands intentionally without invoking the selector', async () => {
  const names = Array.from({ length: 45 }, (_, i) => 'mcp__chrome__tool_' + i)
  const f = semanticFinder(names.map(name => ({ name })), Error('must not call'))
  const result = await f.tool.execute({ query: 'mcp__chrome' })
  assert.equal(f.requests.length, 0)
  assert.equal(result.tools.length, 45)
  assert.match(result.text, /exact group: chrome/)
})

it('semantic selection cannot pin a denied tool', async () => {
  const name = 'watch_video'
  const f = semanticFinder([{ name, description: 'Watch video from a browser link' }], [name], { allow: () => false })
  const result = await f.tool.execute({ query: '观看网页视频' })
  assert.deepEqual(result.tools, [])
  assert.deepEqual(result.denied, [name])
  assert.deepEqual(f.pins.list('semantic'), [])
})

describe('find_tools capability selection', () => {
  it('exact proactive tool names bypass the LLM instead of selecting errand', async () => {
    const pins = createPinStore()
    const tool = createSessionFindTools({
      pins,
      getLlm: () => ({ stream() { throw new Error('exact tool lookup must not invoke the selector') } }),
      getFinder: () => ({ provider: 'test', model: 'test' }),
      getTools: () => mockTools(['telegram_proactive_send', 'qq_proactive_send', 'errand'].map((name) => ({ name }))),
      getSessionId: () => 'sender',
    })
    for (const name of ['telegram_proactive_send', 'qq_proactive_send']) {
      const result = await tool.execute({ query: name })
      assert.deepEqual(result.tools, [name])
      assert.match(result.text, /exact tool:/)
    }
  })

  it('exact tool lookup still honors permission denial', async () => {
    const { result, pins } = await find(['telegram_proactive_send', 'errand'], {
      query: 'telegram_proactive_send', allow: () => false,
    })
    assert.deepEqual(result.tools, [])
    assert.deepEqual(result.denied, ['telegram_proactive_send'])
    assert.deepEqual(pins.list('s'), [])
  })

  it('searches notification tools after Chrome was pinned without expanding Chrome again', async () => {
    const pins = createPinStore()
    const browser = ['mcp__chrome__click', 'mcp__chrome__navigate']
    pins.add('notify', browser)
    const catalog = [...browser, 'mcp__telegram__send_message', 'mcp__webhook__notify']
    const { result } = await find(catalog, {
      query: 'webhook notify user messenger bot qq telegram feishu wechat',
      pins,
      sessionId: 'notify',
    })
    assert.deepEqual(result.scenes, [])
    assert.deepEqual([...result.tools].sort(), ['mcp__telegram__send_message', 'mcp__webhook__notify'])
    assert.ok(!/scene suite expand/.test(result.text))
    for (const name of browser) assert.ok(pins.list('notify').includes(name))
  })

  it('browser chrome without a selector falls back to at most three tools', async () => {
    const pins = createPinStore()
    const catalog = [
      { name: 'bash', description: 'shell' },
      { name: 'mcp__windows__powershell', description: 'ps' },
      { name: 'mcp__chrome__navigate', description: 'nav' },
      { name: 'mcp__chrome__click', description: 'click' },
      { name: 'mcp__chrome__screenshot', description: 'shot' },
      { name: 'mcp__chrome__type', description: 'type' },
      { name: 'mcp__chrome__scroll', description: 'scroll' },
      { name: 'mcp__chrome-devtools__evaluate', description: 'eval' },
      { name: 'mcp__desktop__click', description: 'desk' },
    ]
    const tool = createSessionFindTools({
      getLlm: () => null,
      getTools: () => mockTools(catalog),
      pins,
      getFinder: () => ({}),
      getSessionId: () => 'test-session',
      maxPerFind: 3,
    })
    const result = await tool.execute({ query: 'browser chrome' }, {})
    assert.equal(result.ok, true)
    assert.match(String(result.text || ''), /lexical scene fallback/i)
    assert.ok(result.scenes?.includes('browser'))
    assert.equal(result.tools.length, 3)
    assert.ok(!result.tools.includes('bash'))
    assert.ok(!result.tools.includes('mcp__windows__powershell'))
    assert.ok(!result.tools.includes('mcp__desktop__click'))
    const listed = pins.list('test-session')
    assert.deepEqual(listed, result.tools)
  })

  it('non-scene query still respects maxPerFind via lexical fallback', async () => {
    const pins = createPinStore()
    const catalog = [
      { name: 'mcp__ffmpeg__convert', description: 'convert' },
      { name: 'mcp__ffmpeg__probe', description: 'probe' },
      { name: 'mcp__ffmpeg__trim', description: 'trim' },
      { name: 'mcp__ffmpeg__merge', description: 'merge' },
    ]
    const tool = createSessionFindTools({
      getLlm: () => null,
      getTools: () => mockTools(catalog),
      pins,
      getFinder: () => ({}),
      getSessionId: () => 'lex-session',
      maxPerFind: 3,
    })
    const result = await tool.execute({ query: 'ffmpeg convert video' }, {})
    assert.equal(result.ok, true)
    assert.ok(result.tools.length <= 3)
    assert.ok(!/scene suite expand/i.test(String(result.text || '')))
    assert.ok(!/exact group/i.test(String(result.text || '')))
  })
})

function names(prefix, n) {
  const out = []
  for (let i = 0; i < n; i++) out.push(`${prefix}${String(i).padStart(3, '0')}`)
  return out
}

function find(catalog, { query, pins, labels, allow, sessionId = 's' } = {}) {
  const store = pins || createPinStore()
  const entries = catalog.map((e) => (typeof e === 'string' ? { name: e, description: e } : e))
  const tool = createSessionFindTools({
    getLlm: () => null,
    getTools: () => mockTools(entries),
    pins: store,
    getFinder: () => ({}),
    getSessionId: () => sessionId,
    maxPerFind: 3,
    groupLabels: () => labels || [],
    allow,
  })
  return tool.execute({ query }, {}).then((result) => ({ result, pins: store }))
}

describe('find_tools exact group name', () => {
  const figma = [
    ...names('mcp__figma__figjam_', 4),
    'mcp__figma__get_design_context',
    'mcp__figma__create_new_file',
  ]
  const desktop = names('mcp__figma_desktop__click_', 3)
  const chrome = names('mcp__chrome__t', 4)
  const devtools = ['mcp__chrome-devtools__evaluate']
  const notes = ['mcp__notes__page']

  it('Figma and fIgMa pin the whole figma namespace, not other groups', async () => {
    const catalog = [...figma, ...desktop, ...chrome, ...devtools, ...notes, { name: 'bash', description: 'shell' }]
    for (const query of ['Figma', '  fIgMa  ', 'mcp__figma', 'mcp__figma__']) {
      const { result, pins } = await find(catalog, { query, sessionId: 'fig-' + query.trim() })
      assert.match(result.text, /exact group: figma/i)
      assert.deepEqual([...result.tools].sort(), [...figma].sort())
      assert.ok(result.tools.length > 3)
      assert.ok(result.tools.every((n) => mcpServerOf(n) === 'figma'))
      assert.deepEqual(pins.list('fig-' + query.trim()).sort(), [...figma].sort())
      assert.equal(result.omitted.length, 0)
    }
  })

  it('a substring is not a group match and does not pull in other servers', async () => {
    const catalog = [...figma, ...desktop, ...notes]
    const { result } = await find(catalog, { query: 'fig' })
    assert.ok(!/exact group/i.test(result.text))
    assert.ok(result.tools.length <= 3)
    assert.ok(result.tools.every((n) => mcpServerOf(n) === 'figma' || mcpServerOf(n) === 'figma_desktop'))
    assert.ok(!result.tools.includes('mcp__notes__page'))
    const phrase = await find(catalog, { query: 'figma desktop layout' })
    assert.ok(!/exact group/i.test(phrase.result.text))
    assert.ok(phrase.result.tools.length <= 3)
  })

  it('underscore and hyphen server names stay in their own group', async () => {
    const catalog = [...figma, ...desktop, ...devtools, ...chrome]
    const under = await find(catalog, { query: 'Figma_Desktop' })
    assert.match(under.result.text, /exact group: figma_desktop/i)
    assert.deepEqual([...under.result.tools].sort(), [...desktop].sort())
    const hyphen = await find(catalog, { query: 'chrome-devtools' })
    assert.deepEqual(hyphen.result.tools, ['mcp__chrome-devtools__evaluate'])
    assert.ok(!hyphen.result.tools.some((n) => mcpServerOf(n) === 'chrome'))
  })

  it('display names come only from registration metadata', async () => {
    const catalog = [
      { name: 'mcp__officemcp__open', description: 'open', serverTitle: 'Office' },
      { name: 'mcp__officemcp__save', description: 'save' },
      { name: 'mcp__chrome__navigate', description: 'nav' },
    ]
    const { result } = await find(catalog, {
      query: 'Office',
      labels: [{ server: 'officemcp', names: ['officemcp', 'office'] }],
    })
    assert.deepEqual([...result.tools].sort(), ['mcp__officemcp__open', 'mcp__officemcp__save'])
    const alias = await find(catalog, { query: '设计稿' })
    assert.equal(alias.result.tools.length, 0)
    assert.ok(!/exact group/i.test(alias.result.text))
  })

  it('permission filter drops tools the session may not use', async () => {
    const catalog = ['mcp__windows__a', 'mcp__windows__b', 'mcp__deepslate__render'].map((name) => ({ name, description: name }))
    const { result, pins } = await find(catalog, {
      query: 'windows',
      allow: (name) => !name.startsWith('mcp__windows__'),
    })
    assert.deepEqual(result.tools, [])
    assert.deepEqual(result.denied, ['mcp__windows__a', 'mcp__windows__b'])
    assert.equal(pins.list('s').length, 0)
    assert.match(result.text, /not permitted/i)
  })

  it('groups larger than 3, 48, and 64 are pinned in full when they fit the declaration cap', async () => {
    const big = names('mcp__figma__t', 70)
    const { result, pins } = await find(big.map((name) => ({ name, description: name })), { query: 'figma' })
    assert.equal(result.tools.length, 70)
    assert.equal(pins.list('s').length, 70)
    assert.equal(result.omitted.length, 0)
    assert.ok(!/Not pinned/.test(result.text))
    assert.ok(result.tools.length > 64)
  })

  it('declaration cap is reported and only actually exposed pins are listed', async () => {
    const core = names('core_', 10).map((name) => ({ name, description: name }))
    const figma = names('mcp__figma__t', 600).map((name) => ({ name, description: name }))
    const other = names('mcp__notes__t', 5).map((name) => ({ name, description: name }))
    const catalog = [...core, ...figma, ...other]
    const { result, pins } = await find(catalog, { query: 'figma' })
    const room = VERTEX_FUNCTION_DECLARATIONS_CAP - 10 - 1
    assert.equal(result.tools.length, room)
    assert.equal(result.omitted.length, 600 - room)
    assert.equal(pins.list('s').length, room)
    assert.match(result.text, /functionDeclarations cap is 512/)
    assert.equal(result.tools.every((n) => pins.list('s').includes(n)), true)
    const exposed = selectExposedTools({
      tools: catalog,
      provider: 'google-vertex', isOwned: (name) => name.startsWith('mcp__'),
      pins: pins.list('s'),
      findToolsSchema: { name: 'find_tools', description: 'find', parameters: { type: 'object', properties: {} } },
    })
    const exposedNames = new Set(exposed.tools.map((t) => t.name))
    assert.equal(exposed.mode, 'discovery')
    assert.ok(exposed.tools.length <= VERTEX_FUNCTION_DECLARATIONS_CAP)
    for (const n of result.tools) assert.ok(exposedNames.has(n), n)
    for (const n of result.omitted) assert.ok(!exposedNames.has(n))
  })

  it('later finds do not drop pins that were already reported', async () => {
    const catalog = [
      ...names('mcp__alpha__t', 30),
      ...names('mcp__beta__t', 40),
      ...names('mcp__gamma__t', 500),
      ...names('core_', 10),
    ].map((name) => ({ name, description: name }))
    const pins = createPinStore()
    const alpha = await find(catalog, { query: 'alpha', pins, sessionId: 'cum' })
    const beta = await find(catalog, { query: 'beta', pins, sessionId: 'cum' })
    assert.equal(alpha.result.tools.length, 30)
    assert.equal(beta.result.tools.length, 40)
    const gamma = await find(catalog, { query: 'gamma', pins, sessionId: 'cum' })
    const held = pins.list('cum')
    for (const n of alpha.result.tools) assert.ok(held.includes(n))
    for (const n of beta.result.tools) assert.ok(held.includes(n))
    assert.equal(gamma.result.tools.every((n) => held.includes(n)), true)
    assert.ok(gamma.result.omitted.length > 0)
    const exposed = selectExposedTools({
      tools: catalog,
      provider: 'google-vertex', isOwned: (name) => name.startsWith('mcp__'),
      pins: held,
      findToolsSchema: { name: 'find_tools', description: 'find', parameters: { type: 'object', properties: {} } },
    })
    const exposedNames = new Set(exposed.tools.map((t) => t.name))
    assert.ok(exposed.tools.length <= VERTEX_FUNCTION_DECLARATIONS_CAP)
    for (const n of held) assert.ok(exposedNames.has(n), 'pinned but not exposed ' + n)
    for (const n of gamma.result.omitted) assert.ok(!held.includes(n))
  })

  it('mentioning browser chrome never expands an entire scene suite', async () => {
    const catalog = [
      { name: 'mcp__chrome__navigate', description: 'nav' },
      { name: 'mcp__chrome__click', description: 'click' },
      { name: 'mcp__chrome-devtools__evaluate', description: 'eval' },
      { name: 'mcp__windows__powershell', description: 'ps' },
    ]
    const { result } = await find(catalog, { query: 'browser chrome' })
    assert.ok(!/scene suite expand/i.test(result.text))
    assert.ok(result.tools.length <= 3)
    assert.ok(!result.tools.includes('mcp__windows__powershell'))
  })
})
