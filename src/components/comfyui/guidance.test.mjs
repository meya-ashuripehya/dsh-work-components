import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COMFYUI_GUIDANCE } from './guidance.mjs'
import { sanitizeGoogleRequest } from '../../google-schema/wrap.mjs'

test('guidance requires a fresh hardware check without bundling a machine snapshot', () => {
  assert.match(COMFYUI_GUIDANCE, /查询当前机器/)
  assert.doesNotMatch(COMFYUI_GUIDANCE, /本机显卡快照|RTX\s+\d|16311|2026-12-15/)
})

test('ComfyUI guidance reaches tool declarations and incremental history without mutation or duplication', () => {
  const comfy = Object.freeze({ name: 'mcp__comfyui__run_workflow', description: 'Run a workflow.' })
  const other = Object.freeze({ name: 'mcp__other__run_workflow', description: 'Other tool.' })
  const request = Object.freeze({
    provider: 'deepseek', tools: Object.freeze([comfy, other]),
    toolHistory: Object.freeze({ tools: Object.freeze([comfy]),
      updates: Object.freeze([Object.freeze({ messageId: '1', additions: Object.freeze([comfy]) })]) }),
  })
  const result = sanitizeGoogleRequest(request)
  for (const tool of [result.tools[0], result.toolHistory.tools[0], result.toolHistory.updates[0].additions[0]]) {
    assert.equal(tool.description, `${COMFYUI_GUIDANCE}\n\nRun a workflow.`)
  }
  assert.equal(result.tools[1], other)
  assert.equal(comfy.description, 'Run a workflow.')
  assert.equal(sanitizeGoogleRequest(result).tools[0].description, result.tools[0].description)
})
