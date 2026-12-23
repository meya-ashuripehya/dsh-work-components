import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkForUpdate, shouldAutoCheck } from './updater.mjs'

test('startup auto-check can be disabled in settings without blocking a forced check path', async () => {
  assert.equal(shouldAutoCheck({}, '2026-12-06', { autoUpdateCheckEnabled: false }), false)
  const dir = mkdtempSync(join(tmpdir(), 'dsh-upd-settings-'))
  const prev = process.env.DSH_WORKBENCH_DATA_DIR
  process.env.DSH_WORKBENCH_DATA_DIR = dir
  try {
    const skipped = await checkForUpdate({ force: false, cfg: { autoUpdateCheckEnabled: false } })
    assert.equal(skipped.ok, true)
    assert.equal(skipped.skipped, true)
    assert.equal(skipped.reason, 'auto-check-disabled')
  } finally {
    if (prev === undefined) delete process.env.DSH_WORKBENCH_DATA_DIR
    else process.env.DSH_WORKBENCH_DATA_DIR = prev
    rmSync(dir, { recursive: true, force: true })
  }
})
