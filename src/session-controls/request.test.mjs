import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stripControlMessages } from './request.mjs'
import { wrapLlmForGoogleSchemas, unwrapLlmForGoogleSchemas } from '../google-schema/wrap.mjs'

const carrier = (text) => Object.freeze({ role: 'user', source: { kind: 'model', provider: 'deepseek-account', model: 'deepseek-flash' }, content: [{ type: 'text', text }] })
const recall = carrier('已撤回此回合及之后的内容。')
const regenerate = carrier('已丢弃此前的回答，准备重新生成。')

test('only internal recall/regenerate carriers are excluded; literal user text and attachments survive', () => {
  const literal = { ...recall, source: { kind: 'user' } }
  const other = carrier('keep this message')
  const image = { role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'image' } }] }
  const messages = Object.freeze([recall, regenerate, literal, other, image])
  assert.deepEqual(stripControlMessages(messages), [literal, other, image])
  assert.equal(messages.length, 5)
  assert.equal(stripControlMessages([literal, image]), null)
})

test('frozen requests omit hidden carriers through stream, prepared stream, and registration', async () => {
  const seen = []
  const llm = {
    stream: (options) => seen.push(options),
    prepareCall: async () => ({ stream: (options) => seen.push(options) }),
    streamWithRegistration: (options) => seen.push(options),
  }
  const user = { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '[image: example.png]' }] }
  const options = Object.freeze({ provider: 'deepseek-account', messages: Object.freeze([recall, regenerate, user]) })
  wrapLlmForGoogleSchemas(llm)
  llm.stream(options)
  const prepared = await llm.prepareCall({ provider: 'deepseek-account' })
  prepared.stream(options)
  llm.streamWithRegistration(options, prepared)
  assert.equal(seen.length, 3)
  for (const sent of seen) assert.deepEqual(sent.messages, [user])
  assert.equal(options.messages.length, 3)
  unwrapLlmForGoogleSchemas(llm)
})
