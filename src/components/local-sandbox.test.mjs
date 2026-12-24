import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { loadLocalComponentSandboxed } from './local-sandbox.mjs'

async function fixture(t, execute, cfg = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-local-probe-'))
  const entry = join(dir, 'index.mjs')
  writeFileSync(entry, `
    import { callMcpTool } from 'dsh-work-components/sdk'
    export const component = { id: 'ae-probe', serverName: 'ae-probe', label: 'AE probe', launch: () => false }
    export async function probe(ctx) {
      if (ctx.cfg.preAborted) {
        const ac = new AbortController(); ac.abort(new Error('already cancelled'))
        try { await ctx.tools.get('mcp__ae-probe__bridge_status').execute({}, { signal: ac.signal }) }
        catch (error) { return { error: error.message } }
      }
      return callMcpTool(ctx.tools, 'ae-probe', 'bridge_status', { readonly: true }, ctx.cfg.timeoutMs ?? 1000)
    }
  `)
  const local = await loadLocalComponentSandboxed(entry, 'ae-probe', dir, { log() {} })
  t.after(() => {
    local.mod.__localChild.dispose()
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()))
    rmSync(dir, { recursive: true, force: true })
  })
  const name = 'mcp__ae-probe__bridge_status'
  const def = { name, execute }
  const tools = { get: (key) => key === name ? def : undefined, view: () => ({ visible: new Map([[name, def]]) }) }
  return { local, probe: () => local.mod.probe({ tools, cfg, procs: async () => new Set(['afterfx']) }) }
}

test('local SDK probe supplies the host MCP execution with a real AbortSignal', async (t) => {
  const f = await fixture(t, async (args, execution) => {
    assert.deepEqual(args, { readonly: true })
    assert.ok(execution.signal instanceof AbortSignal)
    execution.signal.throwIfAborted()
    return { content: [{ type: 'text', text: JSON.stringify({ ping: { pong: true } }) }] }
  })
  const result = await f.probe()
  assert.equal(result.ok, true)
  assert.equal(JSON.parse(result.text).ping.pong, true)
})

test('a local SDK timeout cancels the host MCP call and leaves the child reusable', async (t) => {
  let aborted
  const cancellation = new Promise((resolve) => { aborted = resolve })
  let calls = 0
  const f = await fixture(t, async (_args, { signal }) => {
    if (++calls > 1) return { content: [{ type: 'text', text: 'recovered' }] }
    signal.throwIfAborted()
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => { aborted(); reject(signal.reason) }, { once: true }))
  }, { timeoutMs: 100 })
  assert.equal((await f.probe()).timeout, true)
  await Promise.race([cancellation, new Promise((_r, reject) => { const timer = setTimeout(() => reject(new Error('host was not cancelled')), 2000); timer.unref() })])
  assert.equal((await f.probe()).text, 'recovered')
})

test('an already cancelled local execution never calls the host MCP tool', async (t) => {
  let calls = 0
  const f = await fixture(t, async () => { calls++ }, { preAborted: true })
  assert.equal((await f.probe()).error, 'already cancelled')
  assert.equal(calls, 0)
})

test('disposing the local component cancels an in-flight host probe', async (t) => {
  let began, cancelled
  const started = new Promise((resolve) => { began = resolve })
  const aborted = new Promise((resolve) => { cancelled = resolve })
  const f = await fixture(t, async (_args, { signal }) => new Promise((_resolve, reject) => {
    began()
    signal.addEventListener('abort', () => { cancelled(); reject(signal.reason) }, { once: true })
  }))
  const pending = f.probe()
  const rejected = assert.rejects(pending, /child exited/)
  await started
  f.local.mod.__localChild.dispose()
  await aborted
  await rejected
})
