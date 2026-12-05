// 工具 schema 净化：元组 items 数组 → 单 schema + minItems/maxItems。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeSchema, sanitizeToolHistory, sanitizeToolSchemas } from './schema-sanitize.mjs'

const tuple3 = { type: 'array', minItems: 3, maxItems: 3, items: [{ type: 'integer' }, { type: 'integer' }, { type: 'integer' }] }

test('同类元组折叠为单个 schema', () => {
  const r = sanitizeSchema({ type: 'object', properties: { size: tuple3 } })
  assert.deepEqual(r.properties.size, { type: 'array', minItems: 3, maxItems: 3, items: { type: 'integer' } })
})

test('嵌套 items/properties 里的元组与 additionalItems/prefixItems', () => {
  const r = sanitizeSchema({ type: 'object', properties: { blocks: { type: 'array', items: { type: 'object', properties: { position: { type: 'array', items: [{ type: 'number' }, { type: 'number', description: 'y' }], additionalItems: false } } } } } })
  const p = r.properties.blocks.items.properties.position
  assert.deepEqual(p, { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 })
  const q = sanitizeSchema({ type: 'array', prefixItems: [{ type: 'string' }, { type: 'integer' }] })
  assert.deepEqual(q.items, { anyOf: [{ type: 'string' }, { type: 'integer' }] })
  assert.equal(q.minItems, 2); assert.equal('prefixItems' in q, false)
})

test('anyOf / $defs / additionalProperties 递归，且不修改输入', () => {
  const src = { anyOf: [{ $defs: { v: tuple3 } }], additionalProperties: { items: [{ type: 'string' }] } }
  const copy = JSON.parse(JSON.stringify(src))
  const r = sanitizeSchema(src)
  assert.deepEqual(r.anyOf[0].$defs.v.items, { type: 'integer' })
  assert.deepEqual(r.additionalProperties.items, { type: 'string' })
  assert.deepEqual(src, copy)
  assert.ok(!JSON.stringify(sanitizeToolSchemas([{ name: 'mcp__deepslate__x', parameters: src }])).includes('"items":['))
})

test('inputSchema / input_schema / parametersJsonSchema 同样折叠，且不修改输入', () => {
  const position = { type: 'array', items: [{ type: 'number' }, { type: 'number', description: 'y' }], additionalItems: false }
  const inputSchema = { type: 'object', properties: { blocks: { type: 'array', items: { type: 'object', properties: { position } } } } }
  const input_schema = { type: 'array', prefixItems: [{ type: 'string' }, { type: 'integer' }] }
  const parametersJsonSchema = { type: 'array', items: [{ type: 'integer' }, { type: 'integer' }, { type: 'integer' }] }
  const tool = { name: 'mcp__deepslate__place', inputSchema, input_schema, parametersJsonSchema }
  const copy = JSON.parse(JSON.stringify(tool))
  const [out] = sanitizeToolSchemas([tool])
  assert.deepEqual(out.inputSchema.properties.blocks.items.properties.position, { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 })
  assert.deepEqual(out.input_schema.items, { anyOf: [{ type: 'string' }, { type: 'integer' }] })
  assert.equal('prefixItems' in out.input_schema, false)
  assert.deepEqual(out.parametersJsonSchema.items, { type: 'integer' })
  assert.equal(out.parametersJsonSchema.minItems, 3)
  assert.deepEqual(tool, copy)
  assert.ok(!JSON.stringify(out).includes('"items":['))
  assert.equal(sanitizeToolSchemas(null), null)
})

test('toolHistory 的 tools 与 additions 都折叠，且不修改输入', () => {
  const size = { type: 'array', minItems: 3, maxItems: 3, items: [{ type: 'number' }, { type: 'number' }, { type: 'number' }], description: 'Structure dimensions [width, height, depth]' }
  const tool = { name: 'mcp__deepslate__render_blocks', description: 'render', parameters: { type: 'object', properties: { size }, required: ['size'] } }
  const history = { tools: [tool], updates: [{ messageId: 'm1', additions: [tool] }] }
  const copy = JSON.parse(JSON.stringify(history))
  const out = sanitizeToolHistory(history)
  assert.notEqual(out, history)
  assert.deepEqual(out.tools[0].parameters.properties.size, { type: 'array', minItems: 3, maxItems: 3, items: { type: 'number' }, description: 'Structure dimensions [width, height, depth]' })
  assert.deepEqual(out.updates[0].additions[0].parameters.properties.size.items, { type: 'number' })
  assert.equal(out.updates[0].messageId, 'm1')
  assert.deepEqual(history, copy)
  assert.equal(sanitizeToolHistory(null), null)
  const bare = { updates: [] }
  assert.equal(sanitizeToolHistory(bare), bare)
})