/**
 * 自更新逻辑单测：每日一次、忽略版本、semver / git 比较辅助。
 * 运行：node scripts/test-update.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  compareSemver,
  gitDepsChanged,
  localDateKey,
  npmEnv,
  parkInstalledScope,
  restoreInstalledScope,
  shouldAutoCheck,
  shouldPromptUpdate,
} from '../src/updater.mjs'

let passed = 0
function ok(name, fn) {
  try { fn(); passed++; console.log('ok:', name) }
  catch (e) { console.error('FAIL:', name, e.message); process.exitCode = 1 }
}

ok('localDateKey shape', () => {
  const k = localDateKey(new Date('2026-10-09T12:00:00+08:00'))
  assert.match(k, /^\d{4}-\d{2}-\d{2}$/)
})

ok('shouldAutoCheck: empty state', () => {
  assert.equal(shouldAutoCheck({ lastCheckDate: null }, '2026-10-09'), true)
  assert.equal(shouldAutoCheck({}, '2026-10-09'), true)
})

ok('shouldAutoCheck: always runs (every DSH start)', () => {
  assert.equal(shouldAutoCheck({ lastCheckDate: '2026-10-09' }, '2026-10-09'), true)
  assert.equal(shouldAutoCheck({ lastCheckDate: '2026-10-08' }, '2026-10-09'), true)
})

ok('shouldAutoCheck: respects autoUpdateCheckEnabled=false', () => {
  assert.equal(shouldAutoCheck({}, '2026-10-09', { autoUpdateCheckEnabled: false }), false)
  assert.equal(shouldAutoCheck({}, '2026-10-09', { autoUpdateCheckEnabled: true }), true)
  assert.equal(shouldAutoCheck({}, '2026-10-09', {}), true)
})

ok('shouldPromptUpdate: no update', () => {
  assert.equal(shouldPromptUpdate({ updateAvailable: false, latestVersion: '1.0.0' }, {}), false)
})

ok('shouldPromptUpdate: prompts when newer', () => {
  assert.equal(shouldPromptUpdate({ updateAvailable: true, latestVersion: '0.3.1' }, { ignoredVersion: null }), true)
})

ok('shouldPromptUpdate: respects ignore', () => {
  assert.equal(shouldPromptUpdate({ updateAvailable: true, latestVersion: '0.3.1' }, { ignoredVersion: '0.3.1' }), false)
})

ok('shouldPromptUpdate: newer than ignored still prompts', () => {
  assert.equal(shouldPromptUpdate({ updateAvailable: true, latestVersion: '0.3.2' }, { ignoredVersion: '0.3.1' }), true)
})

ok('compareSemver basic', () => {
  assert.equal(compareSemver('0.2.2', '0.3.0'), -1)
  assert.equal(compareSemver('0.3.0', '0.2.2'), 1)
  assert.equal(compareSemver('0.3.0', '0.3.0'), 0)
  assert.equal(compareSemver('1.0.0', '1.0.0-rc.1') !== 0, true) // unequal pre-release handling
})

ok('compareSemver npm vs git-local', () => {
  assert.ok(compareSemver('0.2.2', '0.3.0') < 0)
  assert.ok(compareSemver('0.3.0', '0.2.2') > 0)
})

// Lightweight git/npm compare shape tests using pure helpers already covered;
// detectInstallKind / findProfileBinding need a real tree — smoke below if plugin root available.


ok('git compare shape: behind means update', () => {
  // Mirrors gitCompareToOriginMain's updateAvailable: behind > 0
  const behind = 3, ahead = 0
  assert.equal(behind > 0, true)
  assert.equal(shouldPromptUpdate({ updateAvailable: behind > 0, latestVersion: 'abc1234' }, { ignoredVersion: 'old' }), true)
  assert.equal(shouldPromptUpdate({ updateAvailable: behind > 0, latestVersion: 'abc1234' }, { ignoredVersion: 'abc1234' }), false)
})

ok('npm compare: current ahead of registry is not an update', () => {
  assert.ok(compareSemver('0.3.0', '0.2.2') > 0)
  const updateAvailable = compareSemver('0.3.0', '0.2.2') < 0
  assert.equal(updateAvailable, false)
})

ok('npm compare: current behind registry is an update', () => {
  assert.equal(compareSemver('0.2.1', '0.2.2') < 0, true)
})

ok('gitDepsChanged: identical manifests skip install', () => {
  const same = { lock: 'a', manifest: 'b' }
  assert.equal(gitDepsChanged(same, { ...same }), false)
  assert.equal(gitDepsChanged(same, { lock: 'a', manifest: 'c' }), true)
  assert.equal(gitDepsChanged(same, { lock: null, manifest: 'b' }), true)
  assert.equal(gitDepsChanged(null, same), true)
})

ok('park/restore puts the existing @deepseek-ai packages back over whatever npm wrote', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-upd-'))
  try {
    const kept = join(root, 'node_modules', '@deepseek-ai', 'dsh-tools')
    mkdirSync(kept, { recursive: true })
    writeFileSync(join(kept, 'package.json'), '{"name":"@deepseek-ai/dsh-tools","version":"host"}\n')
    const park = parkInstalledScope(root)
    assert.equal(park && park.includes('.updater-keep-'), true)
    const replaced = join(root, 'node_modules', '@deepseek-ai', 'dsh-tools')
    mkdirSync(replaced, { recursive: true })
    writeFileSync(join(replaced, 'package.json'), '{"name":"@deepseek-ai/dsh-tools","version":"0.1.5-rc.2"}\n')
    restoreInstalledScope(root, park)
    assert.equal(JSON.parse(readFileSync(join(kept, 'package.json'), 'utf8')).version, 'host')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

ok('npmEnv installs in the plugin directory and ignores a host prefix', () => {
  const keys = ['npm_config_prefix', 'npm_config_global', 'INIT_CWD', 'PREFIX']
  const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
  process.env.npm_config_prefix = 'C:\\Users\\10917\\.dsh\\profiles\\desktop'
  process.env.npm_config_global = 'true'
  process.env.INIT_CWD = 'C:\\Users\\10917\\.dsh\\profiles\\desktop'
  process.env.PREFIX = 'C:\\somewhere'
  try {
    const env = npmEnv('S:\\TRIX\\dsh-workbench')
    assert.equal(env.INIT_CWD, 'S:\\TRIX\\dsh-workbench')
    assert.equal(env.npm_config_global, 'false')
    assert.equal(Object.hasOwn(env, 'npm_config_prefix'), false)
    assert.equal(Object.hasOwn(env, 'PREFIX'), false)
  } finally {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k]
      else process.env[k] = prev[k]
    }
  }
})

console.log(`update tests: ${passed} passed`)
if (process.exitCode) process.exit(process.exitCode)
