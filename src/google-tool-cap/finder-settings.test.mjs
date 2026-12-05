import { test } from 'node:test'
import assert from 'node:assert/strict'
import { googleToolFinderSettings, GOOGLE_TOOL_CAP_KEYS } from './index.mjs'
import { readFileSync } from 'node:fs'

test('tool discovery uses its own selector configuration ahead of chatroom settings', () => {
  assert.deepEqual(googleToolFinderSettings({
    googleToolCapFinderProvider: ' ds-official ', googleToolCapFinderModel: ' selector-model ',
    chatroomToolFinderProvider: 'room-provider', chatroomToolFinderModel: 'room-model',
    immersiveHelperProvider: 'helper-provider', immersiveHelperModel: 'helper-model',
  }), { provider: 'ds-official', model: 'selector-model' })
})

test('empty selector settings retain previous configuration and defaults', () => {
  assert.deepEqual(googleToolFinderSettings({ googleToolCapFinderProvider: ' ', chatroomToolFinderProvider: 'room', chatroomToolFinderModel: 'room-model' }), { provider: 'room', model: 'room-model' })
  assert.deepEqual(googleToolFinderSettings(), { provider: 'deepseek', model: 'deepseek-flash' })
})

test('selector settings are available in both the settings page and host schema', () => {
  const client = readFileSync(new URL('../../lib/client.js', import.meta.url), 'utf8')
  const host = readFileSync(new URL('../index.mjs', import.meta.url), 'utf8')
  const page = client.slice(client.indexOf('id: "google-tool-cap"'), client.indexOf('id: "immersive"'))
  for (const key of ['googleToolCapFinderProvider', 'googleToolCapFinderModel']) {
    assert.ok(GOOGLE_TOOL_CAP_KEYS.includes(key))
    assert.ok(client.includes(`key: "${key}"`))
    assert.ok(page.includes(`"${key}"`))
    assert.ok(host.includes(`${key}: z.string()`))
  }
})
